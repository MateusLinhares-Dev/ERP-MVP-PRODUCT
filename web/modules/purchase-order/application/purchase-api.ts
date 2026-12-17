import type { SessionUser } from '../../../shared/auth/firebase-session.js';
import type { Raw } from '../domain/order-print.js';
import { isRaw } from '../domain/order-print.js';

export class PurchaseError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(message: string, code = '', status = 0) {
    super(message);
    this.name = 'PurchaseError';
    this.code = code;
    this.status = status;
  }
}

interface Reply {
  response: Response | null;
  result: Raw;
  networkError: boolean;
}

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

async function post(
  user: SessionUser,
  path: string,
  payload: string,
  transient: (reply: Reply) => boolean,
  pause: (reply: Reply, attempt: number) => number,
  onRetry?: (attempt: number, ms: number) => void,
): Promise<Reply> {
  let reply: Reply = { response: null, result: {}, networkError: false };
  for (let attempt = 1; attempt <= 3; attempt++) {
    reply = { response: null, result: {}, networkError: false };
    try {
      const token = await user.getIdToken();
      const response = await fetch(path, {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: payload,
      });
      const body: unknown = await response.json().catch(() => ({}));
      reply = { response, result: isRaw(body) ? body : {}, networkError: false };
    } catch {
      reply = { response: null, result: {}, networkError: true };
    }
    if (!transient(reply) || attempt === 3) break;
    const ms = pause(reply, attempt);
    onRetry?.(attempt, ms);
    await wait(ms);
  }
  return reply;
}

const retryAfter = (reply: Reply, attempt: number): number =>
  Math.min(6, Math.max(1, Number(reply.result.retryAfterSeconds) || attempt * 1.5)) * 1000;

export interface CreatePurchaseInput {
  operationId: string;
  ticketNo: string;
  fornecedorCod: string;
  ticket: Raw;
  advanceCodes: string[];
  chequeIds: string[];
  useLegacyCredit: boolean;
  sourceTicketKeys: string[];
}

export async function createPurchase(
  user: SessionUser | null,
  input: CreatePurchaseInput,
  onRetry: (attempt: number, ms: number) => void,
): Promise<Raw> {
  if (!user) throw new PurchaseError('Sessão Firebase inválida. Nenhuma compra foi registrada.');
  if (input.useLegacyCredit && (input.advanceCodes.length || input.chequeIds.length))
    throw new PurchaseError(
      'Selecione somente o crédito residual OU outros adiantamentos/cheques nesta compra.',
    );
  const reply = await post(
    user,
    '/api/finance/purchase-order-create',
    JSON.stringify(input),
    ({ response, result, networkError }) =>
      networkError ||
      Boolean(
        response &&
          ([502, 503, 504].includes(response.status) ||
            (response.status === 409 && result.code === 'PURCHASE_IN_PROGRESS')),
      ),
    retryAfter,
    onRetry,
  );
  if (reply.networkError || !reply.response)
    throw new PurchaseError(
      'Sem resposta do servidor. O pedido pode ter sido gravado: confira o Histórico antes de repetir.',
      'NETWORK_ERROR',
    );
  const { response, result } = reply;
  if (!response.ok || !isRaw(result.ticket))
    throw new PurchaseError(
      String(
        result.message ||
          'Não foi possível confirmar a compra e seus créditos no servidor. Verifique o histórico antes de repetir.',
      ),
      String(result.code || ''),
      response.status,
    );
  if (result.ticket.ticket !== input.ticketNo)
    throw new PurchaseError('A confirmação do pedido retornou identificador divergente.');
  return result;
}

const EDIT_MESSAGES: Record<string, string> = {
  TICKET_CHANGED:
    'Este pedido foi atualizado em outra sessão. Abra novamente pelo Histórico para conferir os valores.',
  ADVANCE_RECONCILIATION_REQUIRED:
    'O vínculo do adiantamento antigo está incompleto. A compra não foi alterada; solicite a conferência do lançamento financeiro.',
  ADVANCE_CHANGED:
    'O adiantamento foi utilizado ou atualizado. Reabra o pedido para consultar o saldo disponível.',
  CREDIT_CHANGED: 'O crédito deste fornecedor foi movimentado. Atualize o histórico antes de editar.',
  PAID_AND_ADVANCE_RECONCILIATION_REQUIRED:
    'Este pedido possui PIX e adiantamento já utilizados. A correção precisa ser conciliada pelo financeiro.',
  PAYABLE_CHANGED: 'O pagamento ou saldo desta compra mudou. Reabra o histórico antes de tentar novamente.',
  FINANCE_RECONCILIATION_REQUIRED:
    'Esta correção exigiria reclassificar um saldo já liquidado. Solicite a conciliação financeira.',
  CHEQUE_RECONCILIATION_REQUIRED:
    'Este pedido possui cheques já utilizados. Solicite a conciliação financeira antes de alterar o total.',
  EDIT_IN_PROGRESS:
    'Há outra alteração financeira em andamento para este pedido. Aguarde alguns segundos e tente novamente.',
  DATABASE_UNAVAILABLE:
    'A conexão com o banco de dados oscilou e a edição não foi confirmada. Tente novamente em alguns segundos.',
  SESSION_EXPIRED: 'Sua sessão expirou. Entre novamente no sistema.',
  TOTAL_MISMATCH: 'O total do pedido não confere com os itens. Revise quantidades, preços, desconto e frete.',
  CREDIT_RECONCILIATION_REQUIRED:
    'Esta compra usou crédito residual do fornecedor. A redução precisa de conciliação no financeiro.',
};

export function editError(result: Raw, status: number): PurchaseError {
  const code = String(result.code || '');
  const message =
    code === 'PAID_REFUND_REQUIRED'
      ? String(
          result.message ||
            'A redução passa do valor pago com adiantamento. A diferença foi paga pelo banco: faça o estorno no financeiro.',
        )
      : code === 'ADVANCE_RECEIPT_MISMATCH'
        ? String(
            result.message || 'O recibo de adiantamento desta compra não confere. A compra não foi alterada.',
          )
        : (EDIT_MESSAGES[code] ??
          (status === 409
            ? 'Não foi possível conciliar este pedido. Reabra o histórico para consultar o registro atualizado.'
            : String(result.message || 'Não foi possível confirmar a edição.')));
  return new PurchaseError(message, code, status);
}

export async function editPurchase(
  user: SessionUser | null,
  input: { operationId: string; ticketNo: string; expectedTicket: unknown; ticket: Raw },
): Promise<Raw> {
  if (!user) throw new PurchaseError('Sessão Firebase expirada. Entre novamente.');
  const reply = await post(
    user,
    '/api/finance/purchase-order-edit',
    JSON.stringify(input),
    ({ response, result, networkError }) =>
      networkError ||
      Boolean(
        response &&
          ([502, 503, 504].includes(response.status) ||
            (response.status === 409 && result.code === 'EDIT_IN_PROGRESS')),
      ),
    retryAfter,
  );
  if (reply.networkError || !reply.response)
    throw new PurchaseError(
      'Sem resposta do servidor. A edição pode ter sido gravada: reabra o Histórico para conferir.',
    );
  if (!reply.response.ok) throw editError(reply.result, reply.response.status);
  const ticket = reply.result.ticket;
  if (!isRaw(ticket) || String(ticket.ticket || '') !== input.ticketNo)
    throw new PurchaseError('A resposta de conciliação do servidor não confirmou o pedido.');
  return reply.result;
}

export async function detachAdvance(
  user: SessionUser | null,
  input: { operationId: string; ticketNo: string; adtCod: string; expected?: Raw },
): Promise<Raw> {
  if (!user) throw new PurchaseError('Sessão expirada. Entre novamente.');
  const reply = await post(
    user,
    '/api/finance/purchase-advance-detach',
    JSON.stringify(input),
    ({ response, result, networkError }) =>
      networkError ||
      Boolean(
        response &&
          ([502, 503, 504].includes(response.status) ||
            (response.status === 409 && result.code === 'EDIT_IN_PROGRESS')),
      ),
    (_reply, attempt) => attempt * 1500,
  );
  if (reply.networkError || !reply.response)
    throw new PurchaseError('Sem resposta do servidor. Confira o pedido no Histórico antes de repetir.');
  if (!reply.response.ok)
    throw new PurchaseError(
      String(reply.result.message || 'O servidor não confirmou a retirada do adiantamento.'),
      String(reply.result.code || ''),
      reply.response.status,
    );
  const ticket = reply.result.ticket;
  if (!isRaw(ticket) || String(ticket.ticket || input.ticketNo) !== input.ticketNo)
    throw new PurchaseError('A resposta do servidor não confirmou o pedido.');
  return reply.result;
}

export function operationId(): string {
  return (
    globalThis.crypto?.randomUUID?.() ??
    '00000000-0000-4000-8000-' + String(Date.now()).padStart(12, '0').slice(-12)
  );
}
