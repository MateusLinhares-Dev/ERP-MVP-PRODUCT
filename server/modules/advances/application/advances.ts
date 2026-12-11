import { createHash, randomUUID } from 'node:crypto';
import type { Database, Reference } from 'firebase-admin/database';
import type { Identity } from '../../../shared/auth/identity.js';
import { AppError } from '../../../shared/errors/app-error.js';
import { supplierOptions, supplierTombstones } from '../../suppliers/domain/supplier-directory.js';
import {
  advanceChequeRows,
  customerChequeRows,
  serverChequeRows,
  supplierChequeRows,
  supplierNames,
  type ChequeReportRow,
} from '../domain/cheque-report.js';
import {
  advanceRecords,
  amount,
  assertLinkedBankMovement,
  bankEntries,
  chequeFingerprint,
  chequeIdentity,
  clean,
  expectedMatches,
  failure,
  isGenericChequeBank,
  isoDate,
  operationKeyOf,
  pathKey,
  requireFinance,
  supplierExists,
  supplierNamed,
  toDisplayDate,
  type AdvanceRecord,
  type ChequeRecord,
  type Row,
} from '../domain/advance-rules.js';
import {
  acquireAdvanceLock,
  commitAdvanceAndRelease,
  releaseAdvanceLocks,
} from '../infrastructure/advance-locks.js';

export { supplierOptions, supplierTombstones } from '../../suppliers/domain/supplier-directory.js';

export interface AdvanceDeps {
  db?: Database;
  now?: () => number;
  uuid?: () => string;
}

interface ChequeInput {
  b: string;
  n: string;
  v: number;
  d: string;
  venc: string;
  cli: string;
}

interface StoredOperation {
  advance?: AdvanceRecord;
  bankMovement?: Row | null;
  cheques?: ChequeRecord[];
  requestFingerprint?: string;
  fornCod?: string;
  action?: string;
  adtCod?: string;
  result?: ChangeReceipt;
  createdAt?: string;
}

interface ChangeReceipt {
  action: string;
  advance: AdvanceRecord | null;
  removedCode: string | null;
  bankMovement: Row | null;
  movementRemovedId: string;
  fornCod: string;
  newFornCod: string;
  restoredDeletion?: boolean;
  cheques?: ChequeRecord[];
  removedChequeIds?: string[];
}

const PAYMENT_FORMS = ['PIX', 'TED', 'Dinheiro', 'Cheque', 'Cheque de Terceiro'];
const EDIT_FORMS = ['PIX', 'TED', 'Dinheiro', 'Cheque', 'Cheque de Terceiro', 'Transferência', 'Crédito'];
const BANK_TRANSFER_FORMS = ['PIX', 'TED', 'Dinheiro', 'Transferência'];
const CHEQUE_FORMS = ['Cheque', 'Cheque de Terceiro'];
const GLOBAL_CHEQUES = '__global_cheques__';
const OPERATIONS_PATH = 'erp/financeAdvanceOperations/';

async function resolveDatabase(db?: Database): Promise<Database> {
  if (db) return db;
  const { getFirebaseAdmin } = await import('../../../shared/firebase/firebase-admin.js');
  return getFirebaseAdmin().db;
}

function inProgress(message: string, active: unknown, now: () => number): AppError {
  const seconds = Math.ceil((Number((active as { expiresAt?: unknown } | null)?.expiresAt) - now()) / 1000);
  return new AppError(
    409,
    'ADVANCE_IN_PROGRESS',
    message,
    Number.isFinite(seconds) && seconds > 0 ? { retryAfterSeconds: Math.min(seconds, 120) } : {},
  );
}

export async function listAdvanceBankOptions(identity: Identity, { db }: { db?: Database } = {}) {
  requireFinance(identity);
  const instance = await resolveDatabase(db);
  const paths = [
    'erp/bancos',
    'erp/fornecedores',
    'erp/fornDeleted',
    'erp/fornDeletedV2',
    'erp/fornecedoresDeleted',
    'erp/fornecedoresDeletedV2',
  ];
  const values = (await Promise.all(paths.map((path) => instance.ref(path).get()))).map((snap): unknown =>
    snap.val(),
  );
  const banks = bankEntries(values[0]).map(({ cod, banco }) => ({ cod, banco }));
  banks.sort((a, b) => a.banco.localeCompare(b.banco, 'pt-BR') || a.cod.localeCompare(b.cod, 'pt-BR'));
  const deletedCodes = new Set([...supplierTombstones(values[2]), ...supplierTombstones(values[3])]);
  const deletedIds = new Set([...supplierTombstones(values[4]), ...supplierTombstones(values[5])]);
  return { banks, suppliers: supplierOptions(values[1], deletedCodes, deletedIds) };
}

export async function listAdvanceCheques(identity: Identity, { db }: { db?: Database } = {}) {
  requireFinance(identity);
  const instance = await resolveDatabase(db);
  const paths = [
    'erp/chequesControle',
    'erp/chequesControle_del',
    'erp/cheques',
    'erp/chequesPorFornDeleted',
    'erp/adiantamentos',
    'erp/adtPorFornDeleted',
    'erp/fornecedores',
  ];
  const [
    control,
    controlDeleted,
    supplierCheques,
    supplierChequesDeleted,
    advances,
    advancesDeleted,
    suppliers,
  ] = (await Promise.all(paths.map((path) => instance.ref(path).get()))).map((snap): unknown => snap.val());
  const names = supplierNames(suppliers);
  const rows: ChequeReportRow[] = [
    ...serverChequeRows(control, controlDeleted),
    ...supplierChequeRows(supplierCheques, names, supplierChequesDeleted),
    ...advanceChequeRows(advances, names, advancesDeleted),
  ];
  if (identity.canFinance === true) {
    rows.push(...customerChequeRows((await instance.ref('erp/chequesCli').get()).val()));
  }
  return { cheques: rows };
}

export async function getAdvanceOperationStatus(
  identity: Identity,
  input: { operationId?: unknown; fornCod?: unknown } | null,
  { db, now = () => Date.now() }: { db?: Database; now?: () => number } = {},
) {
  requireFinance(identity);
  if (!input || typeof input !== 'object' || Array.isArray(input))
    failure(400, 'INVALID_INPUT', 'Dados inválidos.');
  const operationId = pathKey(input.operationId);
  if (!/^[a-f\d-]{36}$/i.test(operationId))
    failure(422, 'INVALID_OPERATION', 'Identificador da operação inválido.');
  const fornCod = pathKey(input.fornCod);
  const instance = await resolveDatabase(db);
  const record = (
    await instance.ref(OPERATIONS_PATH + operationKeyOf(identity, operationId)).get()
  ).val() as StoredOperation | null;
  if (record?.advance) {
    if (record.fornCod && record.fornCod !== fornCod) {
      failure(409, 'ADVANCE_SUPPLIER_MISMATCH', 'Operação não corresponde ao fornecedor selecionado.');
    }
    const entries = advanceRecords((await instance.ref('erp/adiantamentos/' + fornCod).get()).val());
    if (!entries.some((entry) => entry.cod === record.advance?.cod)) {
      failure(409, 'ADVANCE_SUPPLIER_MISMATCH', 'Operação não corresponde ao fornecedor selecionado.');
    }
    return {
      state: 'confirmed',
      advance: record.advance,
      bankMovement: record.bankMovement || null,
      cheques: record.cheques || [],
      entries,
      alreadyCommitted: true,
    };
  }
  const lock = (await instance.ref('erpFinanceAdvanceLocks/' + fornCod).get()).val() as {
    expiresAt?: unknown;
  } | null;
  const remaining = Number(lock?.expiresAt) - now();
  if (Number.isFinite(remaining) && remaining > 0) {
    return { state: 'processing', retryAfterSeconds: Math.max(1, Math.ceil(remaining / 1000)) };
  }
  return { state: 'not_found' };
}

function parseCheques(input: Row, forma: string, date: string, value: number): ChequeInput[] {
  const items = input.cheques;
  if (!Array.isArray(items) || items.length === 0 || items.length > 200)
    failure(422, 'INVALID_CHEQUES', 'Informe de 1 a 200 cheques.');
  const cheques = items.map((raw: unknown): ChequeInput => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw))
      failure(422, 'INVALID_CHEQUE', 'Cheque inválido.');
    const row = raw as Row;
    const bank = clean(row.b, 120);
    const number = clean(row.n, 40);
    if (!bank || !/^[a-zA-Z0-9_-]{1,40}$/.test(number))
      failure(422, 'INVALID_CHEQUE', 'Informe banco e número do cheque válidos.');
    return {
      b: bank,
      n: number,
      v: amount(row.v),
      d: row.d ? isoDate(row.d, `A emissão do cheque nº ${number}`) : date,
      venc: row.venc ? isoDate(row.venc, `O "bom para" do cheque nº ${number}`) : '',
      cli: clean(row.cli, 180),
    };
  });
  const totalCents = cheques.reduce((sum, cheque) => sum + Math.round(cheque.v * 100), 0);
  if (totalCents !== Math.round(value * 100)) {
    failure(422, 'CHEQUE_TOTAL_MISMATCH', 'A soma dos cheques deve ser igual ao valor do adiantamento.');
  }
  const seen = new Map<string, number>();
  cheques.forEach((cheque, index) => {
    if (forma === 'Cheque de Terceiro' && !cheque.cli) {
      failure(422, 'CHEQUE_DRAWER_REQUIRED', 'Informe o dono/emitente de cada cheque de terceiro.');
    }
    if (forma === 'Cheque' && isGenericChequeBank(cheque.b)) {
      failure(
        422,
        'THIRD_PARTY_BANK_ON_COMPANY_CHEQUE',
        `O cheque nº ${cheque.n} está no banco "${cheque.b}", que é de cheque de terceiro, mas o tipo está como cheque da empresa. ` +
          'Troque o tipo para "Cheque de Terceiro" e salve de novo.',
      );
    }
    const identity = chequeIdentity(cheque.b, cheque.n);
    if (!identity) return;
    const first = seen.get(identity);
    if (first !== undefined) {
      failure(
        409,
        'DUPLICATE_CHEQUE',
        `Cheque repetido na lista: ${cheque.b} nº ${cheque.n} (linhas ${first + 1} e ${index + 1}). ` +
          'O mesmo banco não pode ter dois cheques com o mesmo número.',
      );
    }
    seen.set(identity, index);
  });
  return cheques;
}

export async function createAdvance(
  identity: Identity,
  input: Row,
  { db, now = () => Date.now(), uuid = randomUUID }: AdvanceDeps = {},
) {
  requireFinance(identity);
  const instance = await resolveDatabase(db);
  if (!input || typeof input !== 'object' || Array.isArray(input))
    failure(400, 'INVALID_INPUT', 'Dados de adiantamento inválidos.');
  const operationId = pathKey(input.operationId);
  if (!/^[a-f\d-]{36}$/i.test(operationId))
    failure(422, 'INVALID_OPERATION', 'Identificador da operação inválido.');
  const fornCod = pathKey(input.fornCod);
  const date = isoDate(input.data);
  const value = amount(input.valor);
  const forma = clean(input.forma, 30);
  const isCheque = CHEQUE_FORMS.includes(forma);
  if (!PAYMENT_FORMS.includes(forma)) failure(422, 'INVALID_PAYMENT_METHOD', 'Forma de pagamento inválida.');
  const bankCode = isCheque ? '' : pathKey(input.bancoCod);
  const ticket = clean(input.ticket, 100);
  const empresa = clean(input.empresa, 120);
  const obs = clean(input.obs, 1000);
  const chequeSituation = clean(input.chequeSituation || 'A', 1);
  if (isCheque && !['A', 'C'].includes(chequeSituation))
    failure(422, 'INVALID_CHEQUE_STATUS', 'Situação do cheque inválida.');
  const cheques = isCheque ? parseCheques(input, forma, date, value) : [];
  const requestFingerprint = createHash('sha256')
    .update(
      JSON.stringify({
        fornCod,
        date,
        value,
        forma,
        bankCode,
        ticket,
        empresa,
        obs,
        chequeSituation: isCheque ? chequeSituation : '',
        cheques: isCheque ? cheques : [],
      }),
    )
    .digest('hex');
  const operationKey = operationKeyOf(identity, operationId);
  const opRef = instance.ref(OPERATIONS_PATH + operationKey);
  const replay = async (record: StoredOperation | null) => {
    if (!record?.advance) return null;
    if (record.requestFingerprint && record.requestFingerprint !== requestFingerprint) {
      failure(409, 'OPERATION_REUSED', 'A identificação já foi usada por outro adiantamento.');
    }
    return {
      advance: record.advance,
      bankMovement: record.bankMovement || null,
      cheques: record.cheques || [],
      entries: advanceRecords((await instance.ref('erp/adiantamentos/' + fornCod).get()).val()),
      alreadyCommitted: true,
    };
  };
  const existing = await replay((await opRef.get()).val() as StoredOperation | null);
  if (existing) return existing;
  const owner = uuid();
  const locks: Reference[] = [];
  const keys = (isCheque ? [fornCod, GLOBAL_CHEQUES] : [fornCod]).sort();
  let committedAndUnlocked = false;
  try {
    for (const key of keys) {
      const lockRef = instance.ref('erpFinanceAdvanceLocks/' + key);
      const acquired = await acquireAdvanceLock(lockRef, owner, now, {
        db: instance,
        operationKey,
        fornCod,
        kind: 'create',
        requestFingerprint,
      });
      if (!acquired) {
        const active: unknown = (await lockRef.get()).val();
        const wait = Math.max(
          1,
          Math.ceil((Number((active as { expiresAt?: unknown } | null)?.expiresAt) - now()) / 1000),
        );
        throw new AppError(
          409,
          'ADVANCE_IN_PROGRESS',
          'Outra operação financeira está em andamento. Aguarde a confirmação antes de tentar novamente.',
          Number.isFinite(wait) ? { retryAfterSeconds: Math.min(wait, 120) } : {},
        );
      }
      locks.push(lockRef);
    }
    const committed = await replay((await opRef.get()).val() as StoredOperation | null);
    if (committed) return committed;
    const [banksSnap, suppliersSnap, advancesSnap, chequesSnap, deletedChequesSnap] = await Promise.all([
      isCheque ? Promise.resolve(null) : instance.ref('erp/bancos').get(),
      instance.ref('erp/fornecedores').get(),
      instance.ref('erp/adiantamentos/' + fornCod).get(),
      isCheque ? instance.ref('erp/chequesControle').get() : Promise.resolve(null),
      isCheque ? instance.ref('erp/chequesControle_del').get() : Promise.resolve(null),
    ]);
    const suppliers: unknown = suppliersSnap.val();
    if (!supplierExists(suppliers, fornCod))
      failure(422, 'SUPPLIER_NOT_FOUND', 'Fornecedor não encontrado no Firebase.');
    const bank = isCheque ? null : bankEntries(banksSnap?.val()).find((option) => option.cod === bankCode);
    if (!isCheque && !bank)
      failure(422, 'BANK_NOT_FOUND', 'Conta bancária não encontrada ou removida. Atualize a lista.');
    const records = advanceRecords(advancesSnap.val());
    const id = 'ADT' + now().toString(36).toUpperCase() + uuid().replace(/-/g, '').slice(0, 8).toUpperCase();
    const dataFmt = toDisplayDate(date);
    const supplier = supplierNamed(suppliers, fornCod);
    const advance: AdvanceRecord = {
      cod: id,
      data: dataFmt,
      valor: value,
      status: 'Pendente',
      ticket,
      forma,
      bancoCod: bank?.cod || '',
      bancoNome: bank?.banco || 'Não informado',
      empresa,
      obs,
    };
    const updates: Row = {};
    let movement: Row | null = null;
    const createdCheques: ChequeRecord[] = [];
    if (isCheque) {
      const storedCheques = (chequesSnap?.val() ?? {}) as Record<string, unknown>;
      const deletedCheques = (deletedChequesSnap?.val() ?? {}) as Record<string, unknown>;
      const registered = new Map<string, ChequeRecord>();
      for (const [storedId, raw] of Object.entries(storedCheques)) {
        if (!raw || typeof raw !== 'object' || deletedCheques[storedId]) continue;
        const stored = raw as ChequeRecord;
        const identity = stored.s === 'X' ? null : chequeIdentity(stored.b, stored.n);
        if (identity && !registered.has(identity)) registered.set(identity, stored);
      }
      for (const [chequeIndex, cheque] of cheques.entries()) {
        const identity = chequeIdentity(cheque.b, cheque.n);
        const existing = identity ? registered.get(identity) : undefined;
        if (existing) {
          const where = [
            existing.advanceCode ? 'adiantamento ' + clean(existing.advanceCode, 60) : '',
            clean(existing.dest, 120),
          ]
            .filter(Boolean)
            .join(', ');
          failure(
            409,
            'CHEQUE_ALREADY_EXISTS',
            `Cheque ${cheque.b} nº ${cheque.n} já está cadastrado${where ? ' (' + where + ')' : ''}. ` +
              'O mesmo banco não pode ter dois cheques com o mesmo número.',
          );
        }
        const slug =
          cheque.b
            .replace(/[^a-zA-Z0-9]/g, '')
            .slice(0, 8)
            .toUpperCase() || 'XX';
        const chequeId =
          'CC' +
          slug +
          cheque.n +
          '-' +
          uuid().replace(/-/g, '').slice(0, 12) +
          '-' +
          chequeIndex.toString(36);
        if (
          chequeId.length > 100 ||
          createdCheques.some((item) => item.id === chequeId) ||
          storedCheques[chequeId]
        ) {
          failure(409, 'CHEQUE_ID_CONFLICT', 'Identificador de cheque já utilizado.');
        }
        const issued = toDisplayDate(cheque.d);
        const supplierName = clean(supplier?.nome, 240) || fornCod;
        const record: ChequeRecord = {
          id: chequeId,
          b: cheque.b,
          n: cheque.n,
          c: cheque.cli ? cheque.cli + ' → ' + supplierName : supplierName,
          emitente: cheque.cli,
          dest: supplierName,
          v: cheque.v,
          d: issued,
          venc: cheque.venc ? toDisplayDate(cheque.venc) : '',
          cd: chequeSituation === 'C' ? issued : '',
          s: chequeSituation,
          dc: true,
          advanceCode: id,
          fornCod,
          tipoCheque: forma,
        };
        if (empresa) record.origem = empresa;
        createdCheques.push(record);
        updates['chequesControle/' + chequeId] = record;
      }
      advance.chequeIds = createdCheques.map((cheque) => String(cheque.id));
      advance.chequeFingerprints = Object.fromEntries(
        createdCheques.map((cheque) => [String(cheque.id), chequeFingerprint(cheque)]),
      );
    } else if (bank) {
      const movementId = 'LB-' + now() + '-' + uuid().replace(/-/g, '').slice(0, 8);
      advance.movBancoId = movementId;
      movement = {
        id: movementId,
        bancoCod: bank.cod,
        data: dataFmt,
        descricao:
          'Adiantamento: ' + (clean(supplier?.nome) || fornCod) + (ticket ? ' Ticket ' + ticket : ''),
        tipo: 'Saida',
        valor: value,
        advanceCode: id,
        source: 'advance',
      };
      updates['lancBanco/' + movementId] = movement;
    }
    const entries = [...records, advance];
    updates['adiantamentos/' + fornCod] = entries;
    updates['financeAdvanceOperations/' + operationKey] = {
      advance,
      bankMovement: movement,
      cheques: createdCheques,
      requestFingerprint,
      fornCod,
      createdAt: new Date(now()).toISOString(),
      createdBy: clean(identity.erpUser || identity.uid),
    };
    updates._ts = now();
    await commitAdvanceAndRelease(instance, updates, keys, owner, now);
    committedAndUnlocked = true;
    return { advance, bankMovement: movement, cheques: createdCheques, entries, alreadyCommitted: false };
  } finally {
    if (!committedAndUnlocked) await releaseAdvanceLocks(locks, owner);
  }
}

interface RestoreContext {
  db: Database;
  now: () => number;
  uuid: () => string;
  fornCod: string;
  adtCod: string;
  previous: AdvanceRecord;
  operationKey: string;
}

const REFERENCED_PATHS = [
  'tickets',
  'contasPagar',
  'chequesControle',
  'chequesCli',
  'financePayableOperations',
  'purchaseCreateOperations',
  'purchaseEditOperations',
  'saldoDevedor',
  'saldos',
  'cheques',
];

async function restoreConfirmedDelete(identity: Identity, context: RestoreContext) {
  const { db, now, uuid, fornCod, adtCod, previous, operationKey } = context;
  const movementId = clean(previous.movBancoId || '');
  if (
    !movementId ||
    previous.status !== 'Pendente' ||
    previous.ticket ||
    previous.ticketOrigem ||
    previous.adiantamentoOrigem ||
    Number(previous.valorCompensado || 0) > 0 ||
    Number(previous.valorAplicado || 0) > 0 ||
    previous.origem ||
    previous.chequeIds?.length
  ) {
    return null;
  }
  const operations = ((await db.ref('erp/financeAdvanceOperations').get()).val() ?? {}) as Record<
    string,
    unknown
  >;
  const related = Object.values(operations).filter(
    (receipt): receipt is StoredOperation =>
      Boolean(receipt) &&
      typeof receipt === 'object' &&
      ((receipt as StoredOperation).adtCod === adtCod ||
        (receipt as StoredOperation).advance?.cod === adtCod ||
        (receipt as StoredOperation).result?.removedCode === adtCod),
  );
  const creates = related.filter((receipt) => {
    const advance = receipt.advance;
    if (
      advance?.cod !== adtCod ||
      receipt.action ||
      receipt.result ||
      String(advance.movBancoId || '') !== movementId ||
      Number(advance.valor) !== Number(previous.valor) ||
      String(advance.bancoCod || '') !== String(previous.bancoCod || '')
    ) {
      return false;
    }
    return (
      receipt.fornCod == null || String(receipt.fornCod).trim() === '' || String(receipt.fornCod) === fornCod
    );
  });
  const deletes = related.filter(
    (receipt) =>
      receipt.action === 'delete' &&
      receipt.result?.removedCode === adtCod &&
      receipt.result.fornCod === fornCod &&
      receipt.result.movementRemovedId === movementId,
  );
  const created = creates.length === 1 ? creates[0] : undefined;
  if (
    !created ||
    deletes.length === 0 ||
    related.some((receipt) => !creates.includes(receipt) && !deletes.includes(receipt))
  ) {
    return null;
  }
  const createdAt = Date.parse(created.createdAt || '');
  if (
    !Number.isFinite(createdAt) ||
    deletes.some(
      (receipt) =>
        !Number.isFinite(Date.parse(receipt.createdAt || '')) ||
        Date.parse(String(receipt.createdAt)) < createdAt,
    )
  ) {
    return null;
  }
  const deletion = deletes.reduce((latest, current) =>
    Date.parse(String(current.createdAt)) > Date.parse(String(latest.createdAt)) ? current : latest,
  );
  const lockRef = db.ref('erpFinanceAdvanceLocks/' + fornCod);
  const owner = uuid();
  const acquired = await acquireAdvanceLock(lockRef, owner, now, {
    db,
    operationKey,
    fornCod,
    kind: 'change',
  });
  if (!acquired) failure(409, 'ADVANCE_IN_PROGRESS', 'Aguarde a conclusão da operação anterior.');
  let committed = false;
  try {
    const source = advanceRecords((await db.ref('erp/adiantamentos/' + fornCod).get()).val());
    const matches = source.filter((row) => row.cod === adtCod);
    const match = matches.length === 1 ? matches[0] : undefined;
    if (!match || !expectedMatches(match, previous))
      failure(409, 'ADVANCE_CHANGED', 'O adiantamento foi alterado. Atualize a consulta.');
    if ((await db.ref('erp/lancBanco/' + pathKey(movementId)).get()).val()) {
      failure(409, 'BANK_LEDGER_CHANGED', 'O lançamento bancário reapareceu; é necessária conferência.');
    }
    const readings = await Promise.all(REFERENCED_PATHS.map((path) => db.ref('erp/' + path).get()));
    for (const reading of readings) {
      if (JSON.stringify(reading.val() ?? null).includes(JSON.stringify(adtCod))) {
        failure(
          409,
          'ADVANCE_USED',
          'Encontrada utilização financeira posterior; não é possível remover automaticamente.',
        );
      }
    }
    const fullLedger = ((await db.ref('erp/lancBanco').get()).val() ?? {}) as Record<string, unknown>;
    if (
      Object.values(fullLedger).some((item) => {
        const movement = item as Row | null;
        return (
          Boolean(movement) &&
          (String(movement?.advanceCode || '') === adtCod || String(movement?.id || '') === movementId)
        );
      })
    ) {
      failure(409, 'BANK_LEDGER_CHANGED', 'Outro movimento bancário pode estar vinculado ao adiantamento.');
    }
    const tombstone = {
      removedAt: now(),
      removedCode: adtCod,
      movementRemovedId: movementId,
      reason: 'confirmed_delete_receipt_reappeared',
      originalDeletedAt: deletion.createdAt || null,
    };
    const receipt: ChangeReceipt = {
      action: 'delete',
      advance: null,
      removedCode: adtCod,
      bankMovement: null,
      movementRemovedId: movementId,
      fornCod,
      newFornCod: fornCod,
      restoredDeletion: true,
    };
    const entries = source.filter((row) => row.cod !== adtCod);
    await commitAdvanceAndRelease(
      db,
      {
        ['adiantamentos/' + fornCod]: entries,
        ['financeAdvanceDeleted/' + fornCod + '/' + adtCod]: tombstone,
        ['financeAdvanceOperations/' + operationKey]: {
          action: 'delete',
          adtCod,
          result: receipt,
          createdAt: new Date(now()).toISOString(),
          createdBy: clean(identity.erpUser),
          recoveredFromReceipt: true,
        },
        _ts: now(),
      },
      [fornCod],
      owner,
      now,
    );
    committed = true;
    return { ...receipt, entries, targetEntries: null, alreadyCommitted: false };
  } finally {
    if (!committed) await releaseAdvanceLocks([lockRef], owner);
  }
}

export async function changeAdvance(identity: Identity, input: Row, deps: AdvanceDeps = {}) {
  if (input && typeof input === 'object' && !Array.isArray(input) && clean(input.action, 10) === 'cheques')
    return editAdvanceCheques(identity, input, deps);
  if (input && typeof input === 'object' && !Array.isArray(input) && clean(input.action, 10) === 'company')
    return editAdvanceCompany(identity, input, deps);
  if (
    input &&
    typeof input === 'object' &&
    !Array.isArray(input) &&
    /^refund(-undo)?$/.test(clean(input.action, 20))
  )
    return refundAdvance(identity, input, deps);
  const { db, now = () => Date.now(), uuid = randomUUID } = deps;
  requireFinance(identity);
  const instance = await resolveDatabase(db);
  if (!input || typeof input !== 'object' || Array.isArray(input))
    failure(400, 'INVALID_INPUT', 'Dados inválidos.');
  const action = clean(input.action, 10);
  if (action !== 'edit' && action !== 'delete') failure(422, 'INVALID_ACTION', 'Ação não permitida.');
  const fornCod = pathKey(input.fornCod);
  const adtCod = pathKey(input.adtCod);
  const newFornCod = action === 'edit' && input.newFornCod ? pathKey(input.newFornCod) : fornCod;
  const operationId = pathKey(input.operationId);
  if (!/^[a-f\d-]{36}$/i.test(operationId))
    failure(422, 'INVALID_OPERATION', 'Identificador da operação inválido.');
  const operationKey = operationKeyOf(identity, operationId);
  const opRef = instance.ref(OPERATIONS_PATH + operationKey);
  const replay = async (record: StoredOperation | null) => {
    if (record?.action !== action || record.adtCod !== adtCod || !record.result) return null;
    const receipt = record.result;
    const [source, target] = await Promise.all([
      instance.ref('erp/adiantamentos/' + receipt.fornCod).get(),
      receipt.newFornCod !== receipt.fornCod
        ? instance.ref('erp/adiantamentos/' + receipt.newFornCod).get()
        : Promise.resolve(null),
    ]);
    return {
      ...receipt,
      entries: advanceRecords(source.val()),
      targetEntries: target ? advanceRecords(target.val()) : null,
      alreadyCommitted: true,
    };
  };
  const existing = await replay((await opRef.get()).val() as StoredOperation | null);
  if (existing) return existing;
  const candidate = advanceRecords((await instance.ref('erp/adiantamentos/' + fornCod).get()).val()).find(
    (row) => String(row.cod) === adtCod,
  );
  if (
    action === 'delete' &&
    candidate &&
    expectedMatches(candidate, input.expected) &&
    candidate.movBancoId
  ) {
    const bankMovement: unknown = (
      await instance.ref('erp/lancBanco/' + pathKey(candidate.movBancoId)).get()
    ).val();
    if (!bankMovement) {
      const repaired = await restoreConfirmedDelete(identity, {
        db: instance,
        now,
        uuid,
        fornCod,
        adtCod,
        previous: candidate,
        operationKey,
      });
      if (repaired) return repaired;
    }
  }
  if (candidate && expectedMatches(candidate, input.expected)) {
    if (Number(candidate.valorDevolvido || 0) > 0 || candidate.origem === 'devolucao')
      failure(
        409,
        'ADVANCE_REFUNDED',
        'Este adiantamento tem devolução registrada. Desfaça a devolução na Ficha do fornecedor antes de alterar ou excluir.',
      );
    if (Number(candidate.valorCompensado || 0) > 0 || candidate.origem === 'compensacao_cp') {
      failure(
        409,
        'ADVANCE_ALREADY_COMPENSATED',
        'Adiantamento já compensado total ou parcialmente. Para alterar ou excluir, faça o estorno financeiro auditado.',
      );
    }
    if (candidate.movBancoId) {
      assertLinkedBankMovement(
        candidate,
        (await instance.ref('erp/lancBanco/' + pathKey(candidate.movBancoId)).get()).val(),
      );
    }
  }
  const touchesCheques = Boolean(
    candidate &&
      ((Array.isArray(candidate.chequeIds) && candidate.chequeIds.length > 0) ||
        CHEQUE_FORMS.includes(String(candidate.forma))),
  );
  const keys = [...new Set([fornCod, newFornCod, ...(touchesCheques ? [GLOBAL_CHEQUES] : [])])].sort();
  const owner = uuid();
  const locks: Reference[] = [];
  let committedAndUnlocked = false;
  try {
    for (const key of keys) {
      const lockRef = instance.ref('erpFinanceAdvanceLocks/' + key);
      const acquired = await acquireAdvanceLock(lockRef, owner, now, {
        db: instance,
        operationKey,
        fornCod: key,
        kind: 'change',
      });
      if (!acquired) {
        const active = (await lockRef.get()).val() as { kind?: unknown } | null;
        const error = inProgress(
          'Outra alteração financeira ainda está em processamento para este fornecedor.',
          active,
          now,
        );
        console.warn('finance.advance.change.lock_busy', {
          scope: key === GLOBAL_CHEQUES ? 'cheques' : 'fornecedor',
          kind: String(active?.kind || 'sem_metadados'),
          retryAfterSeconds: error.retryAfterSeconds || null,
        });
        throw error;
      }
      locks.push(lockRef);
    }
    const again = await replay((await opRef.get()).val() as StoredOperation | null);
    if (again) return again;
    const [sourceSnap, targetSnap, banksSnap, suppliersSnap] = await Promise.all([
      instance.ref('erp/adiantamentos/' + fornCod).get(),
      newFornCod === fornCod ? Promise.resolve(null) : instance.ref('erp/adiantamentos/' + newFornCod).get(),
      instance.ref('erp/bancos').get(),
      instance.ref('erp/fornecedores').get(),
    ]);
    const source = advanceRecords(sourceSnap.val());
    const matches = source.filter((advance) => String(advance.cod) === adtCod);
    const previous = matches.length === 1 ? matches[0] : undefined;
    if (!previous)
      failure(409, 'ADVANCE_CHANGED', 'Adiantamento não encontrado ou duplicado. Atualize os dados.');
    if (!expectedMatches(previous, input.expected)) {
      failure(
        409,
        'ADVANCE_CHANGED',
        'O adiantamento foi alterado por outra sessão. Atualize antes de salvar.',
      );
    }
    if (Number(previous.valorDevolvido || 0) > 0 || previous.origem === 'devolucao')
      failure(
        409,
        'ADVANCE_REFUNDED',
        'Este adiantamento tem devolução registrada. Desfaça a devolução na Ficha do fornecedor antes de alterar ou excluir.',
      );
    if (Number(previous.valorCompensado || 0) > 0 || previous.origem === 'compensacao_cp') {
      failure(
        409,
        'ADVANCE_ALREADY_COMPENSATED',
        'Adiantamento já compensado total ou parcialmente. Para alterar ou excluir, faça o estorno financeiro auditado.',
      );
    }
    const suppliers: unknown = suppliersSnap.val();
    if (newFornCod !== fornCod && !supplierExists(suppliers, newFornCod)) {
      failure(422, 'SUPPLIER_NOT_FOUND', 'Fornecedor de destino não encontrado.');
    }
    const oldMovementId = clean(previous.movBancoId || '');
    const originalMovement: unknown = oldMovementId
      ? (await instance.ref('erp/lancBanco/' + pathKey(oldMovementId)).get()).val()
      : null;
    assertLinkedBankMovement(previous, originalMovement);
    let changed: AdvanceRecord | null = null;
    let movement: Row | null = null;
    let movementRemovedId = '';
    const updates: Row = {};
    const linkedChequeIds = Array.isArray(previous.chequeIds) ? previous.chequeIds.map(pathKey) : [];
    if (CHEQUE_FORMS.includes(String(previous.forma)) && !linkedChequeIds.length) {
      failure(
        409,
        'LEGACY_CHEQUE_RESTRICTED',
        'Adiantamento legado com cheque exige conferência manual antes da alteração.',
      );
    }
    if (linkedChequeIds.length) {
      for (const chequeId of linkedChequeIds) {
        const cheque = (
          await instance.ref('erp/chequesControle/' + chequeId).get()
        ).val() as ChequeRecord | null;
        if (cheque && cheque.advanceCode === adtCod && cheque.s === 'C') {
          failure(
            409,
            'CHEQUE_ALREADY_CLEARED',
            'O cheque nº ' +
              clean(cheque.n, 40) +
              ' deste adiantamento já foi compensado. Para alterar ou excluir o adiantamento, primeiro reabra o cheque em "Cheques a compensar".',
          );
        }
        if (
          !cheque ||
          cheque.advanceCode !== adtCod ||
          cheque.fornCod !== fornCod ||
          !previous.chequeFingerprints ||
          chequeFingerprint(cheque) !== previous.chequeFingerprints[chequeId]
        ) {
          failure(
            409,
            'CHEQUE_LEDGER_CHANGED',
            'Cheque vinculado foi alterado. A operação foi bloqueada para evitar divergências.',
          );
        }
      }
      if (action === 'edit') {
        failure(
          409,
          'CHEQUE_EDIT_RESTRICTED',
          'Para alterar um adiantamento com cheques vinculados, exclua o lançamento e cadastre os cheques novamente.',
        );
      }
      for (const chequeId of linkedChequeIds) updates['chequesControle/' + chequeId] = null;
    }
    const nextSource = source.filter((advance) => String(advance.cod) !== adtCod);
    if (action === 'edit') {
      const date = isoDate(input.data);
      const value = amount(input.valor);
      const forma = clean(input.forma, 30);
      if (!EDIT_FORMS.includes(forma)) failure(422, 'INVALID_PAYMENT_METHOD', 'Forma de pagamento inválida.');
      const isBankTransfer = BANK_TRANSFER_FORMS.includes(forma);
      if (CHEQUE_FORMS.includes(forma)) {
        failure(
          422,
          'CHEQUE_EDIT_RESTRICTED',
          'Não é possível transformar um adiantamento em cheque pela edição. Cadastre os cheques pela operação específica.',
        );
      }
      const bankCode = isBankTransfer ? pathKey(input.bancoCod) : '';
      const bank = isBankTransfer
        ? bankEntries(banksSnap.val()).find((option) => option.cod === bankCode)
        : null;
      if (isBankTransfer && !bank) failure(422, 'BANK_NOT_FOUND', 'Conta bancária não encontrada.');
      if (isBankTransfer && !oldMovementId && previous.bancoNome && previous.bancoNome !== 'Não informado') {
        failure(
          409,
          'LEGACY_LEDGER_NOT_LINKED',
          'Adiantamento antigo sem movimento bancário vinculado. Solicite conciliação antes de alterar.',
        );
      }
      const status = clean(input.status, 20);
      if (!['Pendente', 'Quitado'].includes(status)) failure(422, 'INVALID_STATUS', 'Status inválido.');
      const dataFmt = toDisplayDate(date);
      changed = {
        ...previous,
        data: dataFmt,
        valor: value,
        forma,
        status,
        bancoCod: bank?.cod || '',
        bancoNome: bank?.banco || 'Não informado',
        empresa: clean(input.empresa, 120),
        ticket: clean(input.ticket, 100),
        obs: clean(input.obs, 1000),
      };
      if (isBankTransfer && bank) {
        const movementId = oldMovementId || 'LB-' + now() + '-' + uuid().replace(/-/g, '').slice(0, 8);
        changed.movBancoId = movementId;
        const supplier = supplierNamed(suppliers, newFornCod);
        movement = {
          id: movementId,
          bancoCod: bank.cod,
          data: dataFmt,
          descricao:
            'Adiantamento: ' +
            (clean(supplier?.nome) || newFornCod) +
            (changed.ticket ? ' Ticket ' + changed.ticket : ''),
          tipo: 'Saida',
          valor: value,
          advanceCode: adtCod,
          source: 'advance',
        };
        updates['lancBanco/' + movementId] = movement;
      } else {
        delete changed.movBancoId;
        if (oldMovementId) {
          movementRemovedId = oldMovementId;
          updates['lancBanco/' + oldMovementId] = null;
        }
      }
    } else if (oldMovementId) {
      movementRemovedId = oldMovementId;
      updates['lancBanco/' + oldMovementId] = null;
    }
    const target = targetSnap ? advanceRecords(targetSnap.val()) : [];
    if (changed) {
      if (newFornCod !== fornCod && target.some((advance) => String(advance.cod) === adtCod)) {
        failure(409, 'ADVANCE_EXISTS', 'Já existe um adiantamento com esse código no fornecedor de destino.');
      }
      (newFornCod === fornCod ? nextSource : target).push(changed);
    }
    updates['adiantamentos/' + fornCod] = nextSource;
    if (action === 'delete') {
      updates['financeAdvanceDeleted/' + fornCod + '/' + adtCod] = {
        removedAt: now(),
        removedCode: adtCod,
        movementRemovedId: oldMovementId || '',
        reason: 'confirmed_financial_delete',
      };
    }
    if (newFornCod !== fornCod) updates['adiantamentos/' + newFornCod] = target;
    const receipt: ChangeReceipt = {
      action,
      advance: changed,
      removedCode: action === 'delete' ? adtCod : null,
      bankMovement: movement,
      movementRemovedId,
      fornCod,
      newFornCod,
    };
    updates['financeAdvanceOperations/' + operationKey] = {
      action,
      adtCod,
      result: receipt,
      createdAt: new Date(now()).toISOString(),
      createdBy: clean(identity.erpUser),
    };
    updates._ts = now();
    await commitAdvanceAndRelease(instance, updates, keys, owner, now);
    committedAndUnlocked = true;
    return {
      ...receipt,
      entries: nextSource,
      targetEntries: newFornCod !== fornCod ? target : null,
      alreadyCommitted: false,
    };
  } finally {
    if (!committedAndUnlocked) await releaseAdvanceLocks(locks, owner);
  }
}

const sameCheque = (cheque: ChequeRecord, fingerprint: string | undefined): boolean =>
  Boolean(fingerprint) &&
  (chequeFingerprint(cheque) === fingerprint ||
    chequeFingerprint({ ...cheque, s: 'A', cd: '' }) === fingerprint ||
    chequeFingerprint({ ...cheque, s: 'C', cd: cheque.d || '' }) === fingerprint);

const REFUND_FIELDS = [
  'valorDevolvido',
  'dataDevolucao',
  'bancoDevolucao',
  'bancoDevolucaoNome',
  'movDevolucaoId',
];
const centsOf = (value: unknown): number => Math.round(Number(value || 0) * 100);

async function refundAdvance(
  identity: Identity,
  input: Row,
  { db, now = () => Date.now(), uuid = randomUUID }: AdvanceDeps,
) {
  requireFinance(identity);
  const instance = await resolveDatabase(db);
  const undo = clean(input.action, 20) === 'refund-undo';
  const fornCod = pathKey(input.fornCod);
  const adtCod = pathKey(input.adtCod);
  const operationId = pathKey(input.operationId);
  if (!/^[a-f\d-]{36}$/i.test(operationId))
    failure(422, 'INVALID_OPERATION', 'Identificador da operação inválido.');
  const operationKey = operationKeyOf(identity, operationId);
  const stored = (await instance.ref(OPERATIONS_PATH + operationKey).get()).val() as StoredOperation | null;
  if (stored?.result)
    return {
      ...stored.result,
      entries: advanceRecords((await instance.ref('erp/adiantamentos/' + fornCod).get()).val()),
      alreadyCommitted: true,
    };
  const owner = uuid();
  const lockRef = instance.ref('erpFinanceAdvanceLocks/' + fornCod);
  if (
    !(await acquireAdvanceLock(lockRef, owner, now, { db: instance, operationKey, fornCod, kind: 'change' }))
  )
    throw inProgress(
      'Outra alteração financeira ainda está em processamento. Aguarde alguns segundos.',
      (await lockRef.get()).val(),
      now,
    );
  let committed = false;
  try {
    const [advancesSnap, banksSnap, suppliersSnap] = await Promise.all([
      instance.ref('erp/adiantamentos/' + fornCod).get(),
      instance.ref('erp/bancos').get(),
      instance.ref('erp/fornecedores').get(),
    ]);
    const entries = advanceRecords(advancesSnap.val());
    const matches = entries.filter((advance) => String(advance.cod) === adtCod);
    if (matches.length !== 1)
      failure(409, 'ADVANCE_CHANGED', 'Adiantamento não encontrado ou duplicado. Atualize os dados.');
    const advance = matches[0] as AdvanceRecord;
    const updates: Row = {};
    let next: AdvanceRecord[];
    let movement: Row | null = null;
    let removedMovementId = '';
    if (!undo) {
      if (String(advance.status) !== 'Pendente')
        failure(409, 'ADVANCE_NOT_FREE', 'Este adiantamento já foi usado ou devolvido. Atualize a ficha.');
      const free = centsOf(advance.valor);
      const value = Math.round(amount(input.valor) * 100);
      if (value > free)
        failure(
          422,
          'INVALID_AMOUNT',
          'A devolução passa do que sobrou do adiantamento (R$ ' +
            (free / 100).toFixed(2).replace('.', ',') +
            ').',
        );
      const dataFmt = toDisplayDate(isoDate(input.data));
      const bankCode = clean(input.bancoCod, 130);
      const bank = bankCode ? bankEntries(banksSnap.val()).find((option) => option.cod === bankCode) : null;
      if (bankCode && !bank)
        failure(422, 'BANK_NOT_FOUND', 'Conta bancária não encontrada ou removida. Atualize a lista.');
      const movementId = bank ? 'LB-DEV-' + now() + '-' + uuid().replace(/-/g, '').slice(0, 8) : '';
      const info: Row = {
        valorDevolvido: value / 100,
        dataDevolucao: dataFmt,
        bancoDevolucao: bank?.cod || '',
        bancoDevolucaoNome: bank?.banco || 'Dinheiro',
        ...(movementId ? { movDevolucaoId: movementId } : {}),
      };
      if (value === free) {
        next = entries.map((row) =>
          row === advance ? ({ ...row, status: 'Quitado', ...info } as AdvanceRecord) : row,
        );
      } else {
        const rest = (free - value) / 100;
        next = entries.map((row) =>
          row === advance
            ? ({
                ...row,
                valor: rest,
                ...(row.valorDisponivel != null ? { valorDisponivel: rest } : {}),
              } as AdvanceRecord)
            : row,
        );
        next.push({
          cod: 'ADT' + now().toString(36).toUpperCase() + uuid().replace(/-/g, '').slice(0, 8).toUpperCase(),
          data: dataFmt,
          valor: value / 100,
          status: 'Quitado',
          ticket: '',
          forma: advance.forma || '',
          bancoCod: advance.bancoCod || '',
          bancoNome: advance.bancoNome || '',
          empresa: advance.empresa || '',
          origem: 'devolucao',
          adiantamentoOrigem: advance.cod,
          obs: 'Devolução parcial – ' + dataFmt,
          ...info,
        } as AdvanceRecord);
      }
      if (bank) {
        const supplier = supplierNamed(suppliersSnap.val(), fornCod);
        movement = {
          id: movementId,
          bancoCod: bank.cod,
          data: dataFmt,
          descricao: 'Devolução de adiantamento: ' + (clean(supplier?.nome) || fornCod) + ' (' + adtCod + ')',
          tipo: 'Entrada',
          valor: value / 100,
          advanceCode: adtCod,
          source: 'advance-refund',
        };
        updates['lancBanco/' + movementId] = movement;
      }
    } else {
      if (!(centsOf(advance.valorDevolvido) > 0))
        failure(409, 'NOT_REFUNDED', 'Este adiantamento não tem devolução registrada.');
      removedMovementId = clean(advance.movDevolucaoId, 120);
      if (advance.origem === 'devolucao' && advance.adiantamentoOrigem) {
        const origin = entries.find(
          (row) => String(row.cod) === String(advance.adiantamentoOrigem) && row !== advance,
        );
        if (!origin || String(origin.status) !== 'Pendente')
          failure(
            409,
            'ADVANCE_CHANGED',
            'O resto deste adiantamento já foi usado. Desfaça primeiro esse uso e depois a devolução.',
          );
        const back = (centsOf(origin.valor) + centsOf(advance.valor)) / 100;
        next = entries
          .filter((row) => row !== advance)
          .map((row) =>
            row === origin
              ? ({
                  ...row,
                  valor: back,
                  ...(row.valorDisponivel != null ? { valorDisponivel: back } : {}),
                } as AdvanceRecord)
              : row,
          );
      } else {
        next = entries.map((row) => {
          if (row !== advance) return row;
          const copy: Row = { ...row, status: 'Pendente' };
          return Object.fromEntries(
            Object.entries(copy).filter(([field]) => !REFUND_FIELDS.includes(field)),
          ) as AdvanceRecord;
        });
      }
      if (removedMovementId) {
        updates['lancBanco/' + pathKey(removedMovementId)] = null;
        updates['lancBancoDeletedV2/' + pathKey(removedMovementId)] = true;
      }
    }
    const receipt = {
      action: undo ? 'refund-undo' : 'refund',
      fornCod,
      newFornCod: fornCod,
      adtCod,
      bankMovement: movement,
      movementRemovedId: removedMovementId,
    };
    updates['adiantamentos/' + fornCod] = next;
    updates['financeAdvanceOperations/' + operationKey] = {
      action: receipt.action,
      adtCod,
      result: receipt,
      createdAt: new Date(now()).toISOString(),
      createdBy: clean(identity.erpUser),
    };
    updates._ts = now();
    await commitAdvanceAndRelease(instance, updates, [fornCod], owner, now);
    committed = true;
    return { ...receipt, entries: next, targetEntries: null };
  } finally {
    if (!committed) await releaseAdvanceLocks([lockRef], owner);
  }
}

async function editAdvanceCompany(
  identity: Identity,
  input: Row,
  { db, now = () => Date.now(), uuid = randomUUID }: AdvanceDeps,
) {
  requireFinance(identity);
  const instance = await resolveDatabase(db);
  const fornCod = pathKey(input.fornCod);
  const adtCod = pathKey(input.adtCod);
  const empresa = clean(input.empresa, 120);
  const owner = uuid();
  const lockRef = instance.ref('erpFinanceAdvanceLocks/' + fornCod);
  const operationKey = /^[a-f\d-]{36}$/i.test(clean(input.operationId, 40))
    ? operationKeyOf(identity, pathKey(input.operationId))
    : 'company-' + owner;
  if (
    !(await acquireAdvanceLock(lockRef, owner, now, { db: instance, operationKey, fornCod, kind: 'change' }))
  )
    throw inProgress(
      'Outra alteração financeira ainda está em processamento. Aguarde alguns segundos.',
      (await lockRef.get()).val(),
      now,
    );
  let committed = false;
  try {
    const entries = advanceRecords((await instance.ref('erp/adiantamentos/' + fornCod).get()).val());
    if (entries.filter((advance) => String(advance.cod) === adtCod).length !== 1)
      failure(409, 'ADVANCE_CHANGED', 'Adiantamento não encontrado ou duplicado. Atualize os dados.');
    const next = entries.map((advance) => {
      if (String(advance.cod) !== adtCod) return advance;
      const copy: Row = { ...advance, empresa };
      delete copy._empresaAuto;
      return copy as AdvanceRecord;
    });
    await commitAdvanceAndRelease(
      instance,
      { ['adiantamentos/' + fornCod]: next, _ts: now() },
      [fornCod],
      owner,
      now,
    );
    committed = true;
    return {
      action: 'company',
      fornCod,
      newFornCod: fornCod,
      adtCod,
      empresa,
      entries: next,
      targetEntries: null,
    };
  } finally {
    if (!committed) await releaseAdvanceLocks([lockRef], owner);
  }
}

async function editAdvanceCheques(
  identity: Identity,
  input: Row,
  { db, now = () => Date.now(), uuid = randomUUID }: AdvanceDeps,
) {
  requireFinance(identity);
  const instance = await resolveDatabase(db);
  const fornCod = pathKey(input.fornCod);
  const adtCod = pathKey(input.adtCod);
  const operationId = pathKey(input.operationId);
  if (!/^[a-f\d-]{36}$/i.test(operationId))
    failure(422, 'INVALID_OPERATION', 'Identificador da operação inválido.');
  const rows = Array.isArray(input.cheques) ? (input.cheques as unknown[]) : [];
  const operationKey = operationKeyOf(identity, operationId);
  const opRef = instance.ref(OPERATIONS_PATH + operationKey);
  const replay = async () => {
    const record = (await opRef.get()).val() as StoredOperation | null;
    if (record?.action !== 'cheques' || record.adtCod !== adtCod || !record.result) return null;
    return {
      ...record.result,
      entries: advanceRecords((await instance.ref('erp/adiantamentos/' + fornCod).get()).val()),
      targetEntries: null,
      alreadyCommitted: true,
    };
  };
  const existing = await replay();
  if (existing) return existing;
  const keys = [fornCod, GLOBAL_CHEQUES].sort();
  const owner = uuid();
  const locks: Reference[] = [];
  let committedAndUnlocked = false;
  try {
    for (const key of keys) {
      const lockRef = instance.ref('erpFinanceAdvanceLocks/' + key);
      if (
        !(await acquireAdvanceLock(lockRef, owner, now, {
          db: instance,
          operationKey,
          fornCod: key,
          kind: 'change',
        }))
      )
        throw inProgress(
          'Outra alteração financeira ainda está em processamento. Aguarde alguns segundos.',
          (await lockRef.get()).val(),
          now,
        );
      locks.push(lockRef);
    }
    const again = await replay();
    if (again) return again;
    const [sourceSnap, chequesSnap, deletedSnap] = await Promise.all([
      instance.ref('erp/adiantamentos/' + fornCod).get(),
      instance.ref('erp/chequesControle').get(),
      instance.ref('erp/chequesControle_del').get(),
    ]);
    const source = advanceRecords(sourceSnap.val());
    const matches = source.filter((advance) => String(advance.cod) === adtCod);
    const previous = matches.length === 1 ? matches[0] : undefined;
    if (!previous)
      failure(409, 'ADVANCE_CHANGED', 'Adiantamento não encontrado ou duplicado. Atualize os dados.');
    if (!expectedMatches(previous, input.expected))
      failure(
        409,
        'ADVANCE_CHANGED',
        'O adiantamento foi alterado por outra sessão. Atualize antes de salvar.',
      );
    const previousForm = String(previous.forma || '');
    const linked = Array.isArray(previous.chequeIds) ? previous.chequeIds.map(pathKey) : [];
    if (!CHEQUE_FORMS.includes(previousForm) || !linked.length)
      failure(409, 'NOT_CHEQUE_ADVANCE', 'Este adiantamento não tem cheques cadastrados pelo sistema.');
    const requestedForm = clean(input.forma, 30);
    if (requestedForm && !CHEQUE_FORMS.includes(requestedForm))
      failure(422, 'INVALID_PAYMENT_METHOD', 'Escolha Cheque ou Cheque de Terceiro.');
    const forma = requestedForm || previousForm;
    const formChanged = forma !== previousForm;
    const stored = (chequesSnap.val() ?? {}) as Record<string, ChequeRecord | null>;
    const deleted = (deletedSnap.val() ?? {}) as Record<string, unknown>;
    const current = new Map<string, ChequeRecord>();
    for (const chequeId of linked) {
      const cheque = stored[chequeId];
      if (
        !cheque ||
        cheque.advanceCode !== adtCod ||
        cheque.fornCod !== fornCod ||
        !sameCheque(cheque, previous.chequeFingerprints?.[chequeId])
      ) {
        failure(
          409,
          'CHEQUE_LEDGER_CHANGED',
          'Cheque vinculado foi alterado. A operação foi bloqueada para evitar divergências.',
        );
      }
      current.set(chequeId, cheque);
    }
    const ids = rows.map((row) =>
      row && typeof row === 'object' && (row as Row).id ? pathKey((row as Row).id) : '',
    );
    ids.forEach((chequeId, index) => {
      if (chequeId && (!current.has(chequeId) || ids.indexOf(chequeId) !== index))
        failure(422, 'INVALID_CHEQUE', 'Cheque da lista não pertence a este adiantamento.');
    });
    const totalCents = rows.reduce<number>(
      (sum, row) => sum + Math.round(Number((row as Row | null)?.v) * 100 || 0),
      0,
    );
    const date = isoDate(
      String(previous.data || '')
        .split('/')
        .reverse()
        .join('-'),
    );
    const parsed = parseCheques({ cheques: rows }, forma, date, amount(totalCents / 100));
    const used =
      Number(previous.valorCompensado || 0) > 0 ||
      String(previous.status || 'Pendente') !== 'Pendente' ||
      source.some((advance) => String(advance.adiantamentoOrigem || '') === adtCod);
    const removedChequeIds = linked.filter((chequeId) => !ids.includes(chequeId));
    if (used) {
      const unchangedValues =
        !removedChequeIds.length &&
        ids.every((chequeId, index) => {
          const cheque = chequeId ? current.get(chequeId) : undefined;
          return (
            cheque !== undefined &&
            Math.round(Number(cheque.v) * 100) === Math.round(Number(parsed[index]?.v) * 100)
          );
        });
      if (!unchangedValues)
        failure(
          409,
          'ADVANCE_ALREADY_COMPENSATED',
          'Este adiantamento já foi usado em compra. Dá para corrigir banco, número, datas e emitente, mas não valores nem incluir ou remover cheques.',
        );
    }
    const cleared = (cheque: ChequeRecord) => cheque.s === 'C';
    if (formChanged) {
      const clearedCheque = [...current.values()].find(cleared);
      if (clearedCheque)
        failure(
          409,
          'CHEQUE_ALREADY_CLEARED',
          'O cheque nº ' +
            clean(clearedCheque.n, 40) +
            ' já foi compensado. Reabra o cheque em "Cheques a compensar" antes de trocar o tipo.',
        );
    }
    for (const chequeId of removedChequeIds) {
      const cheque = current.get(chequeId);
      if (cheque && cleared(cheque))
        failure(
          409,
          'CHEQUE_ALREADY_CLEARED',
          'O cheque nº ' +
            clean(cheque.n, 40) +
            ' já foi compensado. Reabra o cheque em "Cheques a compensar" antes de removê-lo.',
        );
    }
    const registered = new Map<string, ChequeRecord>();
    for (const [storedId, raw] of Object.entries(stored)) {
      if (!raw || typeof raw !== 'object' || deleted[storedId] || current.has(storedId) || raw.s === 'X')
        continue;
      const identityKey = chequeIdentity(raw.b, raw.n);
      if (identityKey && !registered.has(identityKey)) registered.set(identityKey, raw);
    }
    const updates: Row = {};
    const nextCheques: ChequeRecord[] = parsed.map((cheque, index) => {
      const identityKey = chequeIdentity(cheque.b, cheque.n);
      const other = identityKey ? registered.get(identityKey) : undefined;
      if (other) {
        const where = [
          other.advanceCode ? 'adiantamento ' + clean(other.advanceCode, 60) : '',
          clean(other.dest, 120),
        ]
          .filter(Boolean)
          .join(', ');
        failure(
          409,
          'CHEQUE_ALREADY_EXISTS',
          `Cheque ${cheque.b} nº ${cheque.n} já está cadastrado${where ? ' (' + where + ')' : ''}. ` +
            'O mesmo banco não pode ter dois cheques com o mesmo número.',
        );
      }
      const chequeId = ids[index];
      const base = chequeId ? current.get(chequeId) : undefined;
      const supplierName =
        clean(base?.dest, 240) || clean(current.values().next().value?.dest, 240) || fornCod;
      const fields = {
        b: cheque.b,
        n: cheque.n,
        v: cheque.v,
        d: toDisplayDate(cheque.d),
        venc: cheque.venc ? toDisplayDate(cheque.venc) : '',
        emitente: cheque.cli,
        c: cheque.cli ? cheque.cli + ' → ' + supplierName : supplierName,
      };
      if (base) {
        const next: ChequeRecord = { ...base, ...fields };
        if (formChanged) next.tipoCheque = forma;
        if (
          cleared(base) &&
          ['b', 'n', 'v', 'd', 'venc', 'emitente'].some(
            (field) =>
              String(base[field as keyof ChequeRecord] ?? '') !==
              String(next[field as keyof ChequeRecord] ?? ''),
          )
        ) {
          failure(
            409,
            'CHEQUE_ALREADY_CLEARED',
            'O cheque nº ' +
              clean(base.n, 40) +
              ' já foi compensado. Reabra o cheque em "Cheques a compensar" antes de corrigi-lo.',
          );
        }
        return next;
      }
      const slug =
        cheque.b
          .replace(/[^a-zA-Z0-9]/g, '')
          .slice(0, 8)
          .toUpperCase() || 'XX';
      const record: ChequeRecord = {
        id: 'CC' + slug + cheque.n + '-' + uuid().replace(/-/g, '').slice(0, 12) + '-' + index.toString(36),
        ...fields,
        dest: supplierName,
        cd: '',
        s: 'A',
        dc: true,
        advanceCode: adtCod,
        fornCod,
        tipoCheque: forma,
      };
      if (previous.empresa) record.origem = clean(previous.empresa, 120);
      if (String(record.id).length > 100 || stored[String(record.id)])
        failure(409, 'CHEQUE_ID_CONFLICT', 'Identificador de cheque já utilizado.');
      return record;
    });
    for (const cheque of nextCheques) updates['chequesControle/' + cheque.id] = cheque;
    for (const chequeId of removedChequeIds) updates['chequesControle/' + chequeId] = null;
    const changed: AdvanceRecord = {
      ...previous,
      forma,
      chequeIds: nextCheques.map((cheque) => String(cheque.id)),
      chequeFingerprints: Object.fromEntries(
        nextCheques.map((cheque) => [String(cheque.id), chequeFingerprint(cheque)]),
      ),
    };
    if (!used) {
      changed.valor = amount(totalCents / 100);
      if (changed.valorDisponivel != null) changed.valorDisponivel = changed.valor;
    }
    const entries = source.map((advance) => (String(advance.cod) === adtCod ? changed : advance));
    updates['adiantamentos/' + fornCod] = entries;
    const receipt: ChangeReceipt = {
      action: 'cheques',
      advance: changed,
      removedCode: null,
      bankMovement: null,
      movementRemovedId: '',
      fornCod,
      newFornCod: fornCod,
      cheques: nextCheques,
      removedChequeIds,
    };
    updates['financeAdvanceOperations/' + operationKey] = {
      action: 'cheques',
      adtCod,
      result: receipt,
      createdAt: new Date(now()).toISOString(),
      createdBy: clean(identity.erpUser),
    };
    updates._ts = now();
    await commitAdvanceAndRelease(instance, updates, keys, owner, now);
    committedAndUnlocked = true;
    return { ...receipt, entries, targetEntries: null, alreadyCommitted: false };
  } finally {
    if (!committedAndUnlocked) await releaseAdvanceLocks(locks, owner);
  }
}
