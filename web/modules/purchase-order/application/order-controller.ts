import type { SessionUser } from '../../../shared/auth/firebase-session.js';
import type { Raw } from '../domain/order-print.js';
import { isRaw, money } from '../domain/order-print.js';
import type {
  BarterData,
  InstallmentRow,
  OrderData,
  OrderItem,
  OrderState,
  OrderTotals,
} from '../domain/order-form.js';
import {
  MAX_INSTALLMENTS,
  addInstallment,
  advanceUseMessage,
  cloudSourceProblem,
  dateBR,
  editFormSignature,
  editInstallment,
  emptyOrder,
  existingPurchaseForSources,
  fillTablePrices,
  financialData,
  freeSupplierAdvance,
  generateInstallments,
  installmentKey,
  newItem,
  oldestFirstMessage,
  olderOpenLines,
  openPurchasePayables,
  orderTotals,
  parseBR,
  parsePaymentCondition,
  purchaseLaterPayments,
  sameValue,
  selectedCredits,
  stableSnapshot,
  stateForExistingTicket,
  stateForSourceTicket,
  stateForSupplier,
  stateForSupplierWeighings,
  supplierAdvancePlan,
  supplierByName,
  syncInstallments,
  tablePrice,
  toCents,
  todayLocal,
  useBarter as applyBarter,
  validItems,
  validateInstallments,
  validatePurchaseCredits,
  validateSourceTickets,
  buildCreatedTicket,
  buildEditedTicket,
} from '../domain/order-form.js';
import { createPurchase, detachAdvance, editPurchase, operationId } from './purchase-api.js';

export interface OrderSnapshot {
  tickets: Record<string, unknown>;
  payables: unknown[];
  advances: Record<string, unknown>;
  cheques: Record<string, unknown>;
  supplierBalances: Record<string, unknown>;
  activeSuppliers: unknown[];
  materials: unknown[];
  prices: Record<string, unknown>;
}

export interface CloudOptions {
  expected: { totalGeral: number; saldoPagar: number };
  expectedSnapshot: string;
  base: Raw | null;
  info: { merged: boolean };
}

export interface PaymentOutcome {
  kind?: string;
  message?: string;
}

export interface OrderBridge {
  snapshot(): OrderSnapshot;
  nextNumber(): string;
  reserveNumber(): Promise<string>;
  cloudTicket(key: string): Promise<unknown>;
  confirmCloud(key: string, ticket: Raw, options: CloudOptions): Promise<Raw>;
  begin(): void;
  hold(key: string): void;
  release(key: string): void;
  end(committed: boolean): void;
  applyCreated(key: string, result: Raw, supplierCode: string, sources: string[]): void;
  applyEdited(key: string, result: Raw, supplierCode: string): void;
  applyDetached(ticketNo: string, result: Raw): void;
  syncPrices(code: string, items: OrderItem[], purchaseDate: string): void;
  registerMaterials(ticket: Raw): void;
  log(action: string, detail: string, snapshot: Raw | null, extra: Raw): void;
  render(names: string[]): void;
  showTab(tab: string): void;
  barter: ((name: string, ticket: string) => Promise<BarterData>) | null;
  compensate: ((id: string, amount: number) => Promise<PaymentOutcome | null>) | null;
  reverse: ((id: string, index: number) => Promise<string | null | undefined>) | null;
  user(): SessionUser | null;
}

export interface OrderUi {
  toast(message: string, kind: string, ms?: number): void;
  confirm(message: string): boolean;
  scrollToForm(): void;
  wait(ms: number): Promise<void>;
  later(fn: () => void, ms: number): void;
}

export type OrderViewKind = 'idle' | 'saved' | 'form';

export interface OrderView {
  kind: OrderViewKind;
  state: OrderState;
  manual: boolean;
  saving: boolean;
  generation: number;
  description: number | null;
  barter: BarterData | null;
}

export type ItemField = 'mat' | 'quantidade' | 'preco';
export type InstallmentField = 'days' | 'date' | 'value' | 'form' | 'obs';

const round2 = (value: number): number => Math.round(value * 100) / 100;
const asRecord = (value: unknown): Record<string, unknown> => (isRaw(value) ? value : {});
const rawRows = (value: unknown): Raw[] => (Array.isArray(value) ? value.filter(isRaw) : []);
const rawMap = (value: Record<string, unknown>): Record<string, Raw> => {
  const out: Record<string, Raw> = {};
  for (const [key, row] of Object.entries(value)) if (isRaw(row)) out[key] = row;
  return out;
};
const errorText = (error: unknown): string => (error instanceof Error ? error.message : '');
const errorCode = (error: unknown): string => String((error as { code?: unknown } | null)?.code ?? '');
const errorStatus = (error: unknown): number =>
  Number((error as { status?: unknown } | null)?.status ?? 0) || 0;

export function orderData(snapshot: OrderSnapshot): OrderData {
  return {
    tickets: rawMap(snapshot.tickets),
    payables: rawRows(snapshot.payables),
    advances: asRecord(snapshot.advances),
    cheques: asRecord(snapshot.cheques),
    supplierBalances: asRecord(snapshot.supplierBalances),
    suppliers: rawRows(snapshot.activeSuppliers),
    materials: (Array.isArray(snapshot.materials) ? snapshot.materials : []).map(String),
    prices: asRecord(snapshot.prices),
  };
}

export function settle(state: OrderState): OrderState {
  return syncInstallments(state, orderTotals(state).balance);
}

export function createPresentation(error: unknown): string {
  const message = errorText(error).trim();
  const code = errorCode(error);
  const known = /^[A-Z_]+$/.test(code) && errorStatus(error) > 0;
  if (/número de pedido já existe/i.test(message) || code === 'TICKET_EXISTS')
    return 'Outro pedido já utiliza este número. Seus dados permanecem na tela. Atualize o histórico antes de tentar novamente.';
  if (known && message) return message + ' Os dados continuam na tela.';
  return 'Não foi possível confirmar este pedido. Os dados continuam na tela. Confira o histórico antes de repetir a operação.';
}

const STALE_CODES = [
  'PURCHASE_CHANGED',
  'TICKET_CHANGED',
  'PAYABLE_CHANGED',
  'ADVANCE_CHANGED',
  'CREDIT_CHANGED',
];

export interface OrderController {
  view(): OrderView;
  subscribe(listener: () => void): () => void;
  data(): OrderData;
  totals(): OrderTotals;
  refresh(): void;
  openBlank(manual: boolean): void;
  openSupplier(name: string): void;
  openSource(key: string): void;
  edit(ref: string): Promise<void>;
  tabShown(): void;
  isOpen(): boolean;
  setItem(index: number, field: ItemField, value: string): void;
  addItem(): void;
  removeItem(index: number): void;
  openDescription(index: number): void;
  closeDescription(): void;
  saveDescription(index: number, value: string): void;
  setText(field: 'purchaseOrder' | 'purchaseDate' | 'notes', value: string): void;
  setMoney(field: 'discount' | 'freight', value: string): void;
  toggleAdvance(index: number, checked: boolean): void;
  toggleCheque(index: number, checked: boolean): void;
  toggleCredit(checked: boolean): void;
  setCondition(value: string): void;
  generateInstallments(text: string): void;
  editInstallment(index: number, field: InstallmentField, value: string): void;
  addInstallment(): void;
  removeInstallment(index: number): void;
  useBarter(): void;
  supplierChanged(typed: string): boolean;
  save(options?: { skipAdvanceOffer?: boolean }): Promise<boolean>;
  cancel(): void;
  useAdvance(): Promise<void>;
  useAdvanceOldestFirst(): Promise<void>;
  undoPayment(payableId: string, index: number): Promise<void>;
  detachFromOrder(adtCod: string): Promise<void>;
  detach(ticketNo: string, adtCod: string, expected?: Raw): Promise<Raw>;
  compensateOldestFirst(code: string, name: string): Promise<boolean>;
}

export function createOrderController(bridge: OrderBridge, ui: OrderUi): OrderController {
  let current: OrderView = {
    kind: 'idle',
    state: emptyOrder(),
    manual: false,
    saving: false,
    generation: 0,
    description: null,
    barter: null,
  };
  let reservedNumber = '';
  let createOperation = '';
  let barterKey = '';
  const listeners = new Set<() => void>();

  const data = (): OrderData => orderData(bridge.snapshot());
  const emit = (): void => listeners.forEach((listener) => listener());
  const nextNumber = (): string => {
    try {
      return String(bridge.nextNumber() || '');
    } catch {
      return '';
    }
  };

  function checkBarter(state: OrderState): void {
    const name = state.supplierName.trim();
    const balance = orderTotals(state).balance;
    if (!name || state.installmentsLocked || toCents(balance) <= 0 || !bridge.barter) return;
    const ticket = state.editKey ? String(state.orderNumber || state.editKey) : '';
    const key = name + '|' + ticket;
    if (barterKey === key) return;
    barterKey = key;
    current = { ...current, barter: null };
    bridge
      .barter(name, ticket)
      .then((result) => {
        if (barterKey !== key) return;
        current = { ...current, barter: result };
        emit();
      })
      .catch(() => undefined);
  }

  function set(next: Partial<OrderView>): void {
    current = { ...current, ...next };
    if (current.kind === 'form') {
      current = { ...current, state: settle(current.state) };
      checkBarter(current.state);
    }
    emit();
  }

  function update(change: (state: OrderState) => OrderState, structural = false): void {
    if (current.kind !== 'form') return;
    set({ state: change(current.state), generation: current.generation + (structural ? 1 : 0) });
  }

  function open(state: OrderState, manual: boolean): void {
    reservedNumber = '';
    createOperation = '';
    barterKey = '';
    set({ kind: 'form', state, manual, generation: current.generation + 1, description: null, barter: null });
  }

  function closeForm(kind: OrderViewKind): void {
    reservedNumber = '';
    createOperation = '';
    set({ kind, state: emptyOrder(), manual: false, description: null, generation: current.generation + 1 });
  }

  function openBlank(manual: boolean): void {
    open({ ...emptyOrder(), orderNumber: nextNumber() }, manual);
  }

  function openSupplier(name: string): void {
    const base =
      current.kind === 'form' && !current.state.editKey
        ? current.state
        : { ...emptyOrder(), orderNumber: nextNumber() };
    const keep = base.sourceTicketKeys.length ? { ...base, items: [newItem()] } : base;
    open(stateForSupplierWeighings(data(), name, nextNumber(), keep), false);
  }

  function openSource(key: string): void {
    const snapshot = data();
    const ticket = snapshot.tickets[key];
    if (!ticket) {
      ui.toast('Pesagem não encontrada.', 'error');
      return;
    }
    const duplicate = existingPurchaseForSources(snapshot, [key]);
    if (duplicate) {
      ui.toast(
        'Esta pesagem já virou o pedido ' + String(duplicate[1].ticket || duplicate[0]) + '.',
        'info',
        6000,
      );
      bridge.showTab('historico');
      return;
    }
    if (ticket.tipo === 'venda') {
      ui.toast(
        'Esta é uma pesagem de venda. Ela fecha na tela Vendas, em "Pesagens a fechar".',
        'info',
        8000,
      );
      return;
    }
    if (
      ticket.status !== 'Aguard. Preço' ||
      !ticket._balFinalizado ||
      ticket._balSessao ||
      ticket._rodEntrada
    ) {
      ui.toast('Esta pesagem não está aguardando fechamento.', 'error', 6000);
      return;
    }
    const state = stateForSourceTicket(snapshot, key, nextNumber());
    if (!state) {
      ui.toast('Fornecedor da pesagem não foi encontrado no cadastro.', 'error', 6000);
      return;
    }
    open(state, false);
    bridge.showTab('lancamento');
  }

  async function edit(ref: string): Promise<void> {
    const wanted = String(ref || '').trim();
    const snapshot = data();
    const entry = snapshot.tickets[wanted]
      ? ([wanted, snapshot.tickets[wanted]] as [string, Raw])
      : Object.entries(snapshot.tickets).find(([, ticket]) => String(ticket.ticket || '') === wanted);
    if (!entry) {
      ui.toast('Pedido não encontrado.', 'error');
      return;
    }
    const [key, local] = entry;
    if (local.status === 'Aguard. Preço' || local._balSessao || local._rodEntrada) {
      ui.toast('Finalize primeiro a pesagem antes de editar o pedido.', 'error');
      return;
    }
    let state: OrderState;
    try {
      const differs = (value: unknown): boolean =>
        !isRaw(value) ||
        ['totalGeral', 'saldoPagar', 'status'].some((field) => !sameValue(value[field], local[field]));
      let remote = await bridge.cloudTicket(key);
      for (let attempt = 0; attempt < 4 && differs(remote); attempt++) {
        await ui.wait(350);
        remote = await bridge.cloudTicket(key);
      }
      if (!isRaw(remote)) throw new Error('Pedido não encontrado na nuvem. Nenhuma edição foi iniciada.');
      if (remote.status === 'Aguard. Preço' || remote._balSessao || remote._rodEntrada)
        throw new Error('Finalize a pesagem antes de editar este pedido.');
      state = stateForExistingTicket(data(), key, remote, stableSnapshot);
      state.originalInstallmentKey = installmentKey(state.installments);
    } catch (error) {
      ui.toast(errorText(error) || 'Não foi possível consultar o pedido no Firebase.', 'error', 7500);
      return;
    }
    const shown = settle(state);
    open({ ...shown, openSignature: editFormSignature(shown) }, false);
    bridge.showTab('lancamento');
    ui.scrollToForm();
  }

  function tabShown(): void {
    if (current.kind !== 'form') {
      openBlank(false);
      return;
    }
    const state = current.state;
    if (state.editKey || !state.supplierCode) return;
    const fresh = financialData(
      data(),
      state.supplierCode,
      state.sourceTicketKeys,
      reservedNumber || nextNumber(),
    );
    const signature = (items: Raw[]): string =>
      JSON.stringify(items.map((item) => [item.cod || item.id || item.num, item.valor, item.status]));
    if (
      signature(fresh.adts) !== signature(state.adts) ||
      signature(fresh.cheques) !== signature(state.cheques) ||
      Math.abs(fresh.balance - Number(state.previousCredit || 0)) > 0.005 ||
      JSON.stringify(fresh.issues) !== JSON.stringify(state.creditIssues)
    ) {
      update(
        (old) => ({
          ...old,
          adts: fresh.adts,
          cheques: fresh.cheques,
          selectedAdts: fresh.adts.map(() => false),
          selectedCheques: fresh.cheques.map(() => false),
          useCredit: false,
          previousCredit: fresh.balance,
          creditSource: fresh.creditSource,
          creditIssues: fresh.issues,
        }),
        true,
      );
    }
  }

  function setItem(index: number, field: ItemField, value: string): void {
    update((state) => {
      const item = state.items[index];
      if (!item) return state;
      const next: OrderItem = { ...item };
      if (field === 'quantidade' || field === 'preco') next[field] = Math.max(0, parseBR(value));
      else next.mat = String(value || '');
      if (field === 'preco') next.tablePrice = false;
      if (field === 'mat' && (!(Number(next.preco || 0) > 0) || next.tablePrice)) {
        const price = tablePrice(data().prices, state.supplierCode, next.mat);
        if (price > 0 || next.tablePrice) {
          next.preco = price;
          next.tablePrice = price > 0;
        }
      }
      return { ...state, items: state.items.map((old, i) => (i === index ? next : old)) };
    });
  }

  function addItem(): void {
    update((state) => ({ ...state, items: [...state.items, newItem()] }), true);
  }

  function removeItem(index: number): void {
    update((state) => {
      if (state.items[index]?.source && !state.editKey) return state;
      const items = state.items.filter((_, i) => i !== index);
      return { ...state, items: items.length ? items : [newItem()] };
    }, true);
  }

  function saveDescription(index: number, value: string): void {
    if (current.kind !== 'form' || !current.state.items[index]) return;
    const items = current.state.items.map((item, i) =>
      i === index ? { ...item, descricao: value.trim() } : item,
    );
    set({ state: { ...current.state, items }, description: null, generation: current.generation + 1 });
  }

  function generate(text: string): void {
    if (current.kind !== 'form') return;
    const state = current.state;
    const totals = orderTotals(state);
    if (state.installmentsLocked) return;
    if (toCents(totals.balance) <= 0) {
      ui.toast('Não há saldo a pagar para dividir em parcelas.', 'info');
      return;
    }
    const plan = parsePaymentCondition(text);
    if (!plan) {
      ui.toast(
        'Condição inválida. Informe a quantidade de parcelas (ex.: 3x, todas no mesmo dia) ou os dias separados por espaço (ex.: 0 30 60).',
        'error',
        7000,
      );
      return;
    }
    if (toCents(totals.balance) < (plan.count || plan.days?.length || 0)) {
      ui.toast('O saldo é pequeno demais para essa quantidade de parcelas.', 'error');
      return;
    }
    const today = todayLocal();
    const baseDate = state.installments[0]?.date || state.dueDate || state.purchaseDate || today;
    update(
      (old) => ({
        ...old,
        paymentCondition: String(text || '')
          .trim()
          .slice(0, 80),
        installments: generateInstallments(
          plan,
          totals.balance,
          old.purchaseDate || today,
          old.installments,
          baseDate,
        ),
      }),
      true,
    );
  }

  function addInstallmentRow(): void {
    if (current.kind !== 'form' || current.state.installmentsLocked) return;
    if (current.state.installments.length >= MAX_INSTALLMENTS) {
      ui.toast('Máximo de ' + MAX_INSTALLMENTS + ' parcelas.', 'error');
      return;
    }
    update((state) => addInstallment(state), true);
  }

  function useBarter(): void {
    if (current.kind !== 'form') return;
    const state = current.state;
    const barter = current.barter;
    if (state.installmentsLocked || !barter) return;
    update((old) => applyBarter(old, orderTotals(old).balance, barter), true);
  }

  function supplierChanged(typed: string): boolean {
    if (current.kind !== 'form') return false;
    const name = String(typed || '').trim();
    const snapshot = data();
    const supplier = supplierByName(snapshot.suppliers, name);
    const state = current.state;
    if (!supplier) {
      if (name) ui.toast('Selecione um fornecedor cadastrado na lista.', 'error');
      return false;
    }
    const code = String(supplier.cod || '');
    if (state.editKey) {
      if (code === state.supplierCode) return true;
      if (state.supplierLocked) {
        ui.toast(
          'Esta compra já usou adiantamento, cheque ou pagamento do fornecedor atual. Para trocar o fornecedor, exclua o pedido (o valor volta para o adiantamento) e lance de novo no fornecedor certo.',
          'error',
          9000,
        );
        set({ generation: current.generation + 1 });
        return false;
      }
      update(
        (old) => ({
          ...old,
          supplierName: String(supplier.nome || ''),
          supplierCode: code,
          items: fillTablePrices(old.items, snapshot.prices, code),
        }),
        true,
      );
      ui.toast(
        'Fornecedor trocado para ' +
          String(supplier.nome) +
          '. Clique em Salvar para confirmar; o número do pedido continua o mesmo.',
        'info',
        7000,
      );
      return true;
    }
    if (code === state.supplierCode && state.supplierName === supplier.nome) return true;
    if (!current.manual) {
      openSupplier(String(supplier.nome || ''));
      return true;
    }
    update(
      (old) =>
        stateForSupplier(
          snapshot,
          { ...old, sourceTicketKeys: [] },
          supplier,
          reservedNumber || nextNumber(),
          false,
        ),
      true,
    );
    return true;
  }

  async function saveEdit(options?: { skipAdvanceOffer?: boolean }): Promise<boolean> {
    const state = current.state;
    const key = String(state.editKey);
    set({ saving: true });
    bridge.begin();
    let committed = false;
    try {
      const totals = orderTotals(state);
      const totalChanged = Math.abs(Number(totals.total || 0) - Number(state.originalTotal || 0)) > 0.005;
      const supplierSwitched =
        Boolean(state.originalSupplierCode) && state.originalSupplierCode !== state.supplierCode;
      const plan = state.installmentsLocked ? null : validateInstallments(state.installments, totals.balance);
      const planChanged =
        plan !== null &&
        (toCents(totals.balance) > 0 ? installmentKey(state.installments) : '[]') !==
          state.originalInstallmentKey;
      const installmentPlan: InstallmentRow[] | null = planChanged || totalChanged ? plan : null;
      const ticket = buildEditedTicket(state, totals, data(), installmentPlan);
      const info = { merged: false };
      let confirmed: Raw;
      bridge.hold(key);
      try {
        if (totalChanged || planChanged || supplierSwitched) {
          const sent: Raw = JSON.parse(JSON.stringify(ticket)) as Raw;
          if (!Array.isArray(installmentPlan)) delete sent.parcelas;
          const result = await editPurchase(bridge.user(), {
            operationId: operationId(),
            ticketNo: key,
            expectedTicket: JSON.parse(state.ticketSnapshot) as unknown,
            ticket: sent,
          });
          bridge.applyEdited(key, result, state.supplierCode);
          const refund = isRaw(result.advanceRefund) ? result.advanceRefund : null;
          if (refund && Number(refund.valor) > 0) {
            const codes = rawRows(refund.adiantamentos)
              .map((row) => row.cod)
              .join(', ');
            ui.toast(
              'R$ ' + money(refund.valor) + ' voltou como saldo do adiantamento ' + codes + '.',
              'success',
              8000,
            );
          }
          confirmed = result.ticket as Raw;
        } else {
          confirmed = await bridge.confirmCloud(key, ticket, {
            expected: { totalGeral: state.originalTotal, saldoPagar: state.originalBalance },
            expectedSnapshot: state.cloudSnapshot,
            base: state.ticketSnapshot ? (JSON.parse(state.ticketSnapshot) as Raw) : null,
            info,
          });
        }
      } finally {
        bridge.release(key);
      }
      bridge.registerMaterials(confirmed);
      bridge.syncPrices(state.supplierCode, validItems(state.items), state.purchaseDate);
      bridge.log('Pedido editado', String(confirmed.ticket || key), confirmed, {
        ticket: confirmed.ticket || key,
      });
      bridge.render([
        'renderTickets',
        'renderContasPagar',
        'renderEstoque',
        'renderDashboard',
        'renderFluxo',
      ]);
      committed = true;
      if (Number(state.reapplyAdvance || 0) > 0.005 && !options?.skipAdvanceOffer) {
        const offer = {
          supplierCode: state.supplierCode,
          supplierName: state.supplierName,
          orderNumber: String(ticket.ticket || state.orderNumber || key),
        };
        ui.later(() => {
          offerAdvanceAgain(key, offer).catch(() => undefined);
        }, 600);
      }
      closeForm('saved');
      bridge.showTab('historico');
      ui.toast(
        'Pedido ' +
          String(ticket.ticket || key) +
          ' atualizado e confirmado.' +
          (info.merged
            ? ' Ele tinha um pagamento ou compensação registrado depois que você abriu: o saldo atual foi mantido.'
            : ''),
        'success',
        info.merged ? 9000 : 4000,
      );
    } catch (error) {
      if (STALE_CODES.includes(errorCode(error))) {
        await reopenKeepingEdits(state);
        ui.toast(
          'Este pedido mudou depois que você abriu a edição (um pagamento ou uma compensação de adiantamento foi registrado). Abri o pedido de novo com os valores atuais e mantive o que você digitou: confira e clique em Salvar de novo.',
          'info',
          12000,
        );
      } else {
        ui.toast(
          errorText(error) ||
            'Não foi possível atualizar o pedido. Nenhuma alteração financeira foi confirmada.',
          'error',
          7000,
        );
      }
    } finally {
      bridge.end(committed);
      set({ saving: false });
    }
    return committed;
  }

  async function saveCreate(): Promise<boolean> {
    const state = current.state;
    const snapshot = data();
    let supplier: Raw | null;
    try {
      validateSourceTickets(snapshot, state);
      validatePurchaseCredits(snapshot, state, reservedNumber || nextNumber());
      supplier = supplierByName(snapshot.suppliers, state.supplierName);
      if (!supplier) throw new Error('Selecione um fornecedor cadastrado.');
      if (!validItems(state.items).length)
        throw new Error('Adicione pelo menos um item com material e quantidade.');
    } catch (error) {
      ui.toast(errorText(error), 'error', 6000);
      return false;
    }
    const prepared: OrderState = {
      ...state,
      items: validItems(state.items),
      supplierName: String(supplier.nome || ''),
      supplierCode: String(supplier.cod || ''),
    };
    const totals = orderTotals(prepared);
    let plan: InstallmentRow[];
    try {
      plan = validateInstallments(prepared.installments, totals.balance);
    } catch (error) {
      ui.toast(errorText(error), 'error', 6500);
      return false;
    }
    set({ saving: true });
    bridge.begin();
    let committed = false;
    try {
      const number = reservedNumber || (await bridge.reserveNumber());
      reservedNumber = number;
      if (current.kind === 'form') current = { ...current, state: { ...current.state, orderNumber: number } };
      emit();
      if (!createOperation) createOperation = operationId();
      for (const id of [...new Set(prepared.sourceTicketKeys.map(String).filter(Boolean))]) {
        const problem = cloudSourceProblem(id, await bridge.cloudTicket(id));
        if (problem) throw new Error(problem);
      }
      const ticket = buildCreatedTicket(prepared, supplier, totals, plan, number, createOperation);
      const credits = selectedCredits(prepared);
      bridge.hold(number);
      let result: Raw;
      try {
        result = await createPurchase(
          bridge.user(),
          {
            operationId: createOperation,
            ticketNo: number,
            fornecedorCod: prepared.supplierCode,
            ticket,
            ...credits,
            sourceTicketKeys: prepared.sourceTicketKeys,
          },
          (attempt, ms) =>
            ui.toast(
              'Conexão instável: confirmando o pedido novamente com segurança (' + (attempt + 1) + '/3)...',
              'info',
              ms + 1500,
            ),
        );
      } finally {
        bridge.release(number);
      }
      bridge.applyCreated(number, result, prepared.supplierCode, prepared.sourceTicketKeys);
      committed = true;
      const saved = result.ticket as Raw;
      bridge.syncPrices(prepared.supplierCode, prepared.items, prepared.purchaseDate);
      closeForm('saved');
      bridge.registerMaterials(saved);
      bridge.log(
        'Pedido lançado',
        String(saved.ticket || number) +
          ' — ' +
          String(saved.fornecedor || saved.fornecedorNome || '') +
          ' — R$ ' +
          money(totals.total),
        null,
        { ticket: String(saved.ticket || number) },
      );
      bridge.render(['csRenderPesagens', 'renderTickets']);
      bridge.showTab('historico');
      ui.toast(
        'Pedido ' +
          String(saved.numeroPedido || saved.ticket || number) +
          ' salvo e fechado. Total R$ ' +
          money(totals.total) +
          '.',
        'success',
        6000,
      );
      return true;
    } catch (error) {
      if (['TICKET_EXISTS', 'OPERATION_REUSED'].includes(errorCode(error))) {
        reservedNumber = '';
        createOperation = '';
      }
      ui.toast(createPresentation(error), 'error', 9000);
      return false;
    } finally {
      bridge.end(committed);
      set({ saving: false });
    }
  }

  async function save(options?: { skipAdvanceOffer?: boolean }): Promise<boolean> {
    if (current.saving || current.kind !== 'form') return false;
    return current.state.editKey ? saveEdit(options) : saveCreate();
  }

  function cancel(): void {
    closeForm('idle');
    bridge.showTab('pesagens');
  }

  function dirty(): boolean {
    const state = current.state;
    if (current.kind !== 'form' || !state.editKey || !state.openSignature) return false;
    return editFormSignature(state) !== state.openSignature;
  }

  async function saveBeforeFinanceAction(action: string): Promise<{ saved: boolean; ok: boolean }> {
    if (!dirty()) return { saved: false, ok: true };
    if (
      !ui.confirm(
        'Você mudou esta notinha e ainda não salvou.\n\nPara ' +
          action +
          ', o sistema primeiro salva as suas mudanças e depois continua.\n\nSalvar agora e continuar?',
      )
    )
      return { saved: false, ok: false };
    const saved = await save({ skipAdvanceOffer: true });
    return { saved, ok: saved };
  }

  async function compensatePurchase(payables: Raw[], amount: number): Promise<boolean> {
    let remaining = round2(amount);
    for (const cp of payables) {
      if (remaining <= 0.005) break;
      const portion = round2(Math.min(remaining, Number(cp.valor || 0)));
      const outcome = bridge.compensate ? await bridge.compensate(String(cp.id || ''), portion) : null;
      if (!outcome || outcome.kind !== 'done') {
        ui.toast(outcome?.message || 'Não foi possível usar o adiantamento.', 'error', 9000);
        return false;
      }
      remaining = round2(remaining - portion);
    }
    return true;
  }

  async function compensateOldestFirst(code: string, name: string): Promise<boolean> {
    if (!bridge.compensate) {
      ui.toast('Abra Contas a Pagar uma vez e tente de novo.', 'error');
      return false;
    }
    const plan = supplierAdvancePlan(data(), code);
    const steps = plan.lines.filter((line) => line.use > 0.005);
    if (!steps.length) {
      ui.toast('Não há adiantamento livre de ' + name + ' para usar nas compras em aberto.', 'info', 6000);
      return false;
    }
    if (!ui.confirm(oldestFirstMessage(name, plan))) return false;
    const done: string[] = [];
    for (const step of steps) {
      const outcome = await bridge.compensate(step.id, step.use);
      if (!outcome || outcome.kind !== 'done') {
        ui.toast(
          (outcome?.message || 'Não foi possível usar o adiantamento.') +
            ' Parou em ' +
            step.label +
            '.' +
            (done.length ? ' Já feito: ' + done.join(', ') + '.' : ''),
          'error',
          12000,
        );
        return false;
      }
      done.push(step.label);
      bridge.log('Adiantamento usado (mais antiga primeiro)', step.label + ' — R$ ' + money(step.use), null, {
        ticket: step.ticket,
      });
    }
    ui.toast(
      'Adiantamento usado: ' + steps.map((step) => step.label + ' R$ ' + money(step.use)).join(' · ') + '.',
      'success',
      9000,
    );
    return true;
  }

  async function offerAdvanceAgain(
    key: string,
    info: { supplierCode: string; supplierName: string; orderNumber: string },
  ): Promise<void> {
    if (!bridge.compensate) return;
    const snapshot = data();
    if (olderOpenLines(supplierAdvancePlan(snapshot, info.supplierCode), info.orderNumber).length) {
      await compensateOldestFirst(info.supplierCode, info.supplierName);
      return;
    }
    const payables = openPurchasePayables(snapshot, key);
    const open = payables.reduce((sum, cp) => sum + Number(cp.valor || 0), 0);
    const free = freeSupplierAdvance(snapshot, info.supplierCode, key);
    const amount = round2(Math.min(open, free));
    if (amount <= 0.005) return;
    if (
      !ui.confirm(
        advanceUseMessage(
          info.supplierName,
          info.orderNumber,
          open,
          free,
          amount,
          'Usar de novo o adiantamento de ' +
            info.supplierName +
            ' no pedido ' +
            info.orderNumber +
            '? (R$ ' +
            money(amount) +
            ')',
        ),
      )
    )
      return;
    if (!(await compensatePurchase(payables, amount))) return;
    ui.toast('Adiantamento usado de novo no pedido ' + info.orderNumber + '.', 'success', 8000);
    bridge.log('Adiantamento usado após o fechamento', info.orderNumber, null, { ticket: info.orderNumber });
  }

  type Kept = Pick<
    OrderState,
    'items' | 'discount' | 'freight' | 'notes' | 'purchaseOrder' | 'purchaseDate' | 'reapplyAdvance'
  >;

  const keptOf = (state: OrderState): Kept => ({
    items: JSON.parse(JSON.stringify(state.items)) as OrderItem[],
    discount: state.discount,
    freight: state.freight,
    notes: state.notes,
    purchaseOrder: state.purchaseOrder,
    purchaseDate: state.purchaseDate,
    reapplyAdvance: state.reapplyAdvance,
  });

  async function reopenWith(key: string, keep: Kept): Promise<void> {
    await edit(key);
    await ui.wait(30);
    if (current.kind === 'form' && current.state.editKey === key)
      update((state) => ({ ...state, ...keep }), true);
  }

  async function reopenKeepingEdits(state: OrderState): Promise<void> {
    if (!state.editKey) return;
    await reopenWith(state.editKey, keptOf(state));
  }

  async function useAdvance(): Promise<void> {
    if (current.kind !== 'form' || !current.state.editKey) return;
    if (!bridge.compensate) {
      ui.toast('Abra Contas a Pagar uma vez e tente de novo.', 'error');
      return;
    }
    const state = current.state;
    const key = state.editKey;
    const before = await saveBeforeFinanceAction('usar o adiantamento');
    if (!before.ok) return;
    const snapshot = data();
    const number = String(snapshot.tickets[key]?.ticket || state.orderNumber || key);
    const payables = openPurchasePayables(snapshot, key);
    const open = payables.reduce((sum, cp) => sum + Number(cp.valor || 0), 0);
    const free = freeSupplierAdvance(snapshot, state.supplierCode, key);
    const amount = round2(Math.min(open, free));
    if (amount <= 0) {
      if (before.saved) {
        ui.toast(
          'Mudanças salvas. Não sobrou saldo a pagar ou adiantamento livre para usar neste pedido.',
          'info',
          8000,
        );
        await edit(key);
      }
      return;
    }
    const question =
      'Usar R$ ' + money(amount) + ' do adiantamento de ' + state.supplierName + ' no pedido ' + number + '?';
    if (!ui.confirm(advanceUseMessage(state.supplierName, number, open, free, amount, question))) {
      if (before.saved) await edit(key);
      return;
    }
    if (!(await compensatePurchase(payables, amount))) {
      if (before.saved) await edit(key);
      return;
    }
    ui.toast(
      (before.saved ? 'Mudanças salvas e adiantamento usado' : 'Adiantamento usado') +
        ' no pedido ' +
        number +
        '. Saldo e adiantamento atualizados.',
      'success',
      8000,
    );
    bridge.log('Adiantamento usado após o fechamento', number, null, { ticket: number });
    await edit(key);
  }

  async function useAdvanceOldestFirst(): Promise<void> {
    if (current.kind !== 'form' || !current.state.editKey) return;
    const state = current.state;
    const before = await saveBeforeFinanceAction('usar o adiantamento');
    if (!before.ok) return;
    const done = await compensateOldestFirst(state.supplierCode, state.supplierName);
    if (done || before.saved) await edit(state.editKey);
  }

  async function undoPayment(payableId: string, index: number): Promise<void> {
    if (current.kind !== 'form' || !current.state.editKey) return;
    const state = current.state;
    if (!bridge.reverse) {
      ui.toast('Abra Contas a Pagar uma vez e tente de novo.', 'error');
      return;
    }
    const payment = purchaseLaterPayments(data(), state.editKey).find(
      (row) => row.payableId === String(payableId) && row.index === Number(index),
    );
    if (!payment) {
      ui.toast('Pagamento não encontrado. Reabra o pedido.', 'error');
      return;
    }
    const total = payment.cash + payment.advance;
    const onlyAdvance = payment.advance > 0.005 && payment.cash <= 0.005;
    const message =
      (onlyAdvance
        ? 'Desfazer a compensação de adiantamento de R$ ' +
          money(total) +
          ' no pedido ' +
          state.orderNumber +
          '?\n\n' +
          '• O valor volta para o adiantamento de ' +
          state.supplierName +
          '.\n' +
          '• O pedido volta a ter R$ ' +
          money(total) +
          ' a pagar.\n' +
          '• O banco não é mexido.\n\n' +
          'Depois de salvar a edição, o sistema oferece usar o adiantamento de novo.'
        : 'Desfazer o pagamento de R$ ' +
          money(total) +
          ' (' +
          (payment.date ? dateBR(payment.date) : 'sem data') +
          ') no pedido ' +
          state.orderNumber +
          '?\n\n' +
          '• O valor volta a ser devido.\n' +
          (payment.cash > 0.005
            ? payment.barter
              ? '• Os R$ ' + money(payment.cash) + ' foram em permuta: o banco não é mexido.\n'
              : '• A saída de R$ ' + money(payment.cash) + ' sai do extrato do banco.\n'
            : '') +
          (payment.advance > 0.005
            ? '• Os R$ ' + money(payment.advance) + ' de adiantamento voltam para o adiantamento.\n'
            : '') +
          '\nDepois de salvar a edição, pague de novo em Contas a Pagar.') +
      '\n\nAs mudanças nos itens que você já fez continuam na tela.';
    if (!ui.confirm(message)) return;
    const keep: Kept = {
      ...keptOf(state),
      reapplyAdvance: round2(Number(state.reapplyAdvance || 0) + (onlyAdvance ? payment.advance : 0)),
    };
    const failure = await bridge.reverse(payment.payableId, payment.index);
    if (failure) {
      ui.toast(failure, 'error', 9000);
      return;
    }
    bridge.log(
      onlyAdvance ? 'Compensação de adiantamento desfeita na edição' : 'Pagamento desfeito na edição',
      state.orderNumber + ' — R$ ' + money(total),
      null,
      { ticket: state.orderNumber },
    );
    await reopenWith(state.editKey, keep);
    ui.toast(
      onlyAdvance
        ? 'Compensação desfeita: o valor voltou para o adiantamento. Agora salve a edição.'
        : 'Pagamento desfeito. Agora salve a edição.',
      'success',
      8000,
    );
  }

  async function detach(ticketNo: string, adtCod: string, expected?: Raw): Promise<Raw> {
    const result = await detachAdvance(bridge.user(), {
      operationId: operationId(),
      ticketNo,
      adtCod,
      ...(expected ? { expected } : {}),
    });
    bridge.applyDetached(ticketNo, result);
    const ticket = result.ticket as Raw;
    bridge.log(
      'Adiantamento retirado da compra',
      adtCod +
        ' — R$ ' +
        money(result.valor) +
        ' voltou para o adiantamento; saldo a pagar do pedido ' +
        ticketNo +
        ' agora R$ ' +
        money(ticket.saldoPagar),
      null,
      { ticket: ticketNo, adtCod },
    );
    bridge.render([
      'renderTickets',
      'renderAdiantamentos',
      'renderContasPagar',
      'renderDashboard',
      'renderFluxo',
    ]);
    return result;
  }

  async function detachFromOrder(adtCod: string): Promise<void> {
    if (current.kind !== 'form' || !current.state.editKey) return;
    const state = current.state;
    const row = state.appliedAdvances.find((advance) => advance.cod === adtCod);
    if (!row) return;
    const key = state.editKey;
    const before = await saveBeforeFinanceAction('tirar o adiantamento');
    if (!before.ok) return;
    const ticket: Raw = before.saved
      ? { ...(data().tickets[key] ?? {}) }
      : state.ticketSnapshot
        ? (JSON.parse(state.ticketSnapshot) as Raw)
        : {};
    const message =
      'Tirar o adiantamento ' +
      adtCod +
      ' do pedido ' +
      state.orderNumber +
      '?\n\n' +
      '• R$ ' +
      money(row.valor) +
      ' voltam a ficar disponíveis no adiantamento (ele pode ser usado em outra compra ou excluído).\n' +
      '• O saldo a pagar deste pedido aumenta R$ ' +
      money(row.valor) +
      ' e a conta em Contas a Pagar acompanha.';
    if (!ui.confirm(message)) {
      if (before.saved) await edit(key);
      return;
    }
    try {
      await detach(key, adtCod, {
        adiantamento: ticket.adiantamento,
        saldoPagar: ticket.saldoPagar,
        totalGeral: ticket.totalGeral,
      });
      ui.toast(
        'R$ ' +
          money(row.valor) +
          ' voltou para o adiantamento ' +
          adtCod +
          '. O saldo a pagar do pedido foi atualizado.',
        'success',
        8000,
      );
      await edit(key);
    } catch (error) {
      ui.toast(errorText(error) || 'Não foi possível tirar o adiantamento.', 'error', 9000);
      if (before.saved) await edit(key);
    }
  }

  return {
    view: () => current,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    data,
    totals: () => orderTotals(current.state),
    refresh: () => {
      current = { ...current };
      emit();
    },
    openBlank,
    openSupplier,
    openSource,
    edit,
    tabShown,
    isOpen: () => current.kind === 'form',
    setItem,
    addItem,
    removeItem,
    openDescription: (index) => {
      if (current.kind === 'form' && current.state.items[index]) set({ description: index });
    },
    closeDescription: () => set({ description: null }),
    saveDescription,
    setText: (field, value) =>
      update((state) => ({
        ...state,
        [field]: field === 'purchaseDate' ? value || state.purchaseDate : value,
      })),
    setMoney: (field, value) => update((state) => ({ ...state, [field]: Math.max(0, parseBR(value)) })),
    toggleAdvance: (index, checked) =>
      update((state) => ({
        ...state,
        selectedAdts: state.adts.map((_, i) => (i === index ? checked : Boolean(state.selectedAdts[i]))),
      })),
    toggleCheque: (index, checked) =>
      update((state) => ({
        ...state,
        selectedCheques: state.cheques.map((_, i) =>
          i === index ? checked : Boolean(state.selectedCheques[i]),
        ),
      })),
    toggleCredit: (checked) => update((state) => ({ ...state, useCredit: checked })),
    setCondition: (value) =>
      update((state) => ({ ...state, paymentCondition: String(value || '').slice(0, 80) })),
    generateInstallments: generate,
    editInstallment: (index, field, value) => update((state) => editInstallment(state, index, field, value)),
    addInstallment: addInstallmentRow,
    removeInstallment: (index) =>
      update((state) => {
        if (state.installmentsLocked || state.installments.length <= 1) return state;
        return { ...state, installments: state.installments.filter((_, i) => i !== index) };
      }, true),
    useBarter,
    supplierChanged,
    save,
    cancel,
    useAdvance,
    useAdvanceOldestFirst,
    undoPayment,
    detachFromOrder,
    detach,
    compensateOldestFirst,
  };
}
