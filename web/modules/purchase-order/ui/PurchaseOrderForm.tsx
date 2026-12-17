import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { InputHTMLAttributes, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { money, qty } from '../domain/order-print.js';
import type { LaterPayment, OrderData, OrderState, OrderTotals } from '../domain/order-form.js';
import {
  INSTALLMENT_FORMS,
  advanceUseNotes,
  balanceLabel,
  barterUsable,
  dateBR,
  daysBetween,
  duplicateMaterials,
  duplicateWarning,
  freeSupplierAdvance,
  installmentSummary,
  itemNet,
  laterPaymentKind,
  olderOpenLines,
  openPurchasePayables,
  orderTotals,
  purchaseLaterPayments,
  rowsOf,
  supplierAdvancePlan,
  toCents,
  todayLocal,
} from '../domain/order-form.js';
import type { OrderController, OrderView } from '../application/order-controller.js';

type SyncedProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'defaultValue' | 'onChange'> & {
  value: string;
  onText?: (text: string) => void;
  onCommit?: (text: string) => void;
  reformatOnBlur?: boolean;
};

function SyncedInput({ value, onText, onCommit, reformatOnBlur, onBlur, ...rest }: SyncedProps) {
  const ref = useRef<HTMLInputElement>(null);
  const locked = Boolean(rest.readOnly);
  useEffect(() => {
    const input = ref.current;
    if (input && (locked || document.activeElement !== input) && input.value !== value) input.value = value;
  }, [value, locked]);
  useEffect(() => {
    const input = ref.current;
    if (!input || !onCommit) return undefined;
    const handler = (): void => onCommit(input.value);
    input.addEventListener('change', handler);
    return () => input.removeEventListener('change', handler);
  }, [onCommit]);
  return (
    <input
      ref={ref}
      defaultValue={value}
      onChange={onText ? (event) => onText(event.target.value) : undefined}
      onBlur={(event) => {
        if (reformatOnBlur) event.currentTarget.value = value;
        onBlur?.(event);
      }}
      {...rest}
    />
  );
}

const sortedNames = (values: string[]): string[] =>
  values.slice().sort((a, b) => String(a || '').localeCompare(String(b || ''), 'pt-BR'));

function SourceTickets({ state, data }: { state: OrderState; data: OrderData }) {
  if (!state.sourceTicketKeys.length) return null;
  return (
    <div className="phase4-po-source">
      <span>Pesagens vinculadas</span>
      {state.sourceTicketKeys.map((key) => {
        const ticket = data.tickets[key] ?? {};
        const items = rowsOf(ticket.itens);
        const total =
          items.reduce((sum, item) => sum + itemNet(item), 0) ||
          rowsOf(ticket.bags).reduce((sum, bag) => sum + Number(bag.lq || bag.br || 0), 0) ||
          Number(ticket.totalKg || 0);
        return <b key={key}>{String(ticket.ticket || key) + ' · ' + qty(total) + ' kg'}</b>;
      })}
    </div>
  );
}

function ItemsTable({
  view,
  controller,
  data,
}: {
  view: OrderView;
  controller: OrderController;
  data: OrderData;
}) {
  const state = view.state;
  const repeated = new Set(duplicateMaterials(state.items).flatMap(([, rows]) => rows));
  const warning = duplicateWarning(state.items);
  const add = (): void => {
    controller.addItem();
    setTimeout(
      () => document.querySelector<HTMLInputElement>('#phase4-po-items tr:last-child input')?.focus(),
      0,
    );
  };
  return (
    <section className="phase4-po-card">
      <h3>Itens do pedido de compra</h3>
      <div className="phase4-po-table-wrap">
        <table className="phase4-po-table">
          <thead>
            <tr>
              <th>#</th>
              <th>Item / Material</th>
              <th>Observação</th>
              <th>Un.</th>
              <th>Quantidade</th>
              <th>Preço unitário</th>
              <th>Preço total</th>
              <th></th>
            </tr>
          </thead>
          <tbody id="phase4-po-items">
            {state.items.map((item, index) => {
              const filled = Boolean(String(item.descricao || '').trim());
              const fromWeighing = item.source && !state.editKey;
              const duplicate = repeated.has(index + 1);
              return (
                <tr
                  key={item.id + ':' + view.generation}
                  data-row={item.id}
                  className={duplicate ? 'phase4-po-duplicate-item' : undefined}
                >
                  <td className="idx">{index + 1}</td>
                  <td>
                    <SyncedInput
                      list="phase4-po-materials"
                      value={item.mat}
                      placeholder="Material"
                      aria-invalid={duplicate ? 'true' : 'false'}
                      onText={(text) => controller.setItem(index, 'mat', text)}
                    />
                  </td>
                  <td className="description">
                    <button
                      type="button"
                      className={'phase4-po-detail-button ' + (filled ? 'active' : '')}
                      title={filled ? 'Descrição detalhada preenchida' : 'Adicionar descrição detalhada'}
                      onClick={() => controller.openDescription(index)}
                    >
                      <span className="phase4-po-detail-icon">📄</span>
                      <span className="phase4-po-detail-label">{filled ? 'Preenchida' : 'Adicionar'}</span>
                    </button>
                  </td>
                  <td>
                    <span className="phase4-po-unit">{item.unidade || 'kg'}</span>
                  </td>
                  <td>
                    <SyncedInput
                      inputMode="decimal"
                      value={item.quantidade ? String(item.quantidade).replace('.', ',') : ''}
                      placeholder="0"
                      readOnly={fromWeighing}
                      title={fromWeighing ? 'Quantidade originada da pesagem' : undefined}
                      onText={
                        fromWeighing ? undefined : (text) => controller.setItem(index, 'quantidade', text)
                      }
                    />
                  </td>
                  <td>
                    <SyncedInput
                      inputMode="decimal"
                      data-field="preco"
                      value={item.preco ? money(item.preco) : ''}
                      placeholder="0,00"
                      onText={(text) => controller.setItem(index, 'preco', text)}
                    />
                  </td>
                  <td className="total">
                    <input
                      className="phase4-po-row-total"
                      id={'phase4-po-row-total-' + index}
                      type="text"
                      readOnly
                      tabIndex={-1}
                      aria-label={'Preço total do item ' + (index + 1)}
                      value={'R$ ' + money(Number(item.quantidade || 0) * Number(item.preco || 0))}
                    />
                  </td>
                  <td className="action">
                    {fromWeighing ? (
                      <span className="phase4-po-locked" title="Item vindo da pesagem">
                        🔒
                      </span>
                    ) : (
                      <button type="button" title="Remover item" onClick={() => controller.removeItem(index)}>
                        ✕
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <datalist id="phase4-po-materials">
        {sortedNames(data.materials).map((name) => (
          <option key={name} value={name}></option>
        ))}
      </datalist>
      <div
        id="phase4-po-duplicate-warnings"
        className="phase4-po-duplicate-warnings"
        role="status"
        aria-live="polite"
        hidden={!warning}
      >
        {warning}
      </div>
      <button
        type="button"
        className="phase4-po-add-item"
        onClick={add}
        title="Adicionar material (Alt+Z)"
        aria-keyshortcuts="Alt+Z"
      >
        ＋ Adicionar outro item
      </button>
    </section>
  );
}

function FreeAdvance({
  state,
  data,
  controller,
}: {
  state: OrderState;
  data: OrderData;
  controller: OrderController;
}) {
  if (!state.editKey || !data.tickets[state.editKey]?._purchaseOperationId) return null;
  const open = openPurchasePayables(data, state.editKey).reduce((sum, cp) => sum + Number(cp.valor || 0), 0);
  const free = freeSupplierAdvance(data, state.supplierCode, state.editKey);
  if (open <= 0.005 || free <= 0.005) return null;
  const use = Math.min(open, free);
  const plan = supplierAdvancePlan(data, state.supplierCode);
  const older = olderOpenLines(plan, state.orderNumber);
  if (older.length) {
    const here = plan.lines
      .filter((line) => line.ticket === String(state.orderNumber))
      .reduce((sum, line) => sum + line.use, 0);
    const left = Math.round((open - here) * 100) / 100;
    const one = older.length === 1;
    return (
      <div className="phase4-po-free-advance phase4-po-free-advance--older">
        <span>
          Adiantamento livre deste fornecedor: <b>R$ {money(free)}</b>.{' '}
          {one
            ? 'Outra compra dele está em aberto e é mais antiga: '
            : 'Outras compras dele estão em aberto e são mais antigas: '}
          {older.map((line, index) => (
            <span key={line.id + ':' + index}>
              {index ? ', ' : ''}
              <b>{line.label}</b> ({dateBR(line.date)}, R$ {money(line.open)})
            </span>
          ))}
          {'. Usando da mais antiga para a mais nova, ' +
            (one ? 'ela' : 'elas') +
            ' abate' +
            (one ? '' : 'm') +
            ' primeiro e este pedido ' +
            (here > 0.005
              ? 'abate R$ ' +
                money(here) +
                (left > 0.005 ? ' e fica com R$ ' + money(left) + ' a pagar.' : ' e fica quitado.')
              : 'continua com R$ ' + money(open) + ' a pagar.')}
        </span>
        <span className="phase4-po-free-advance-actions">
          <button type="button" className="btn-save" onClick={() => void controller.useAdvanceOldestFirst()}>
            Usar da mais antiga para a mais nova
          </button>
          <button type="button" className="btn-edit" onClick={() => void controller.useAdvance()}>
            Usar só nesta compra
          </button>
        </span>
      </div>
    );
  }
  return (
    <div className="phase4-po-free-advance">
      <span>
        Adiantamento livre deste fornecedor: <b>R$ {money(free)}</b>.{' '}
        {'Usar R$ ' +
          money(use) +
          ' quita ' +
          (use >= open - 0.005 ? 'o saldo desta compra' : 'parte do saldo desta compra') +
          ' e sobra R$ ' +
          money(free - use) +
          ' de adiantamento.'}
      </span>
      <button type="button" className="btn-save" onClick={() => void controller.useAdvance()}>
        Usar adiantamento nesta compra
      </button>
    </div>
  );
}

function LaterPaymentUses({ payment, data, code }: { payment: LaterPayment; data: OrderData; code: string }) {
  if (!payment.uses.length) return null;
  const advances = code ? rowsOf(data.advances[code]) : [];
  return (
    <ul className="phase4-po-later-payment-uses">
      {payment.uses.map((use, index) => {
        const advance = advances.find((row) => use.cod && String(row.cod || '') === use.cod);
        const label = advance
          ? 'Adiantamento de ' +
            dateBR(advance.data) +
            (advance.forma ? ' (' + String(advance.forma) + ')' : '')
          : 'Adiantamento ' + (use.cod || 'sem código');
        return <li key={use.cod + ':' + index}>{label + ': R$ ' + money(use.value)}</li>;
      })}
    </ul>
  );
}

function LaterPayments({
  state,
  data,
  controller,
}: {
  state: OrderState;
  data: OrderData;
  controller: OrderController;
}) {
  if (!data.tickets[state.editKey]?._purchaseOperationId) return null;
  const rows = purchaseLaterPayments(data, state.editKey);
  if (!rows.length) return null;
  return (
    <div className="phase4-po-later-payments">
      <b>Pagamentos e compensações feitos depois do fechamento</b>
      <small>
        Para baixar o total da compra abaixo do que já foi pago, desfaça aqui antes de salvar. As mudanças nos
        itens continuam na tela.
      </small>
      {rows.map((payment) => (
        <div className="phase4-po-later-payment" key={payment.payableId + ':' + payment.index}>
          <span>
            {(payment.date ? dateBR(payment.date) : '—') +
              ' · ' +
              laterPaymentKind(payment) +
              (payment.cash > 0.005 && payment.bank && !payment.barter ? ' · ' + payment.bank : '')}
          </span>
          <strong>R$ {money(payment.cash + payment.advance)}</strong>
          <button
            type="button"
            className="btn-edit"
            onClick={() => void controller.undoPayment(payment.payableId, payment.index)}
          >
            Desfazer
          </button>
          <LaterPaymentUses payment={payment} data={data} code={state.supplierCode} />
        </div>
      ))}
    </div>
  );
}

function EditPayment({
  state,
  data,
  controller,
}: {
  state: OrderState;
  data: OrderData;
  controller: OrderController;
}) {
  const advances = Math.max(0, Number(state.appliedAdvance || 0));
  const total = Number(state.originalTotal || 0);
  const balance = Number(state.originalBalance || 0);
  const previouslySettled = Math.max(0, Math.round((total - balance - advances) * 100) / 100);
  const settled = Math.max(0, Math.round((total - balance) * 100) / 100);
  return (
    <>
      <div className="phase4-po-empty-pay" role="status">
        <b>Esta notinha já está lançada.</b>{' '}
        {(settled > 0.005
          ? 'Já descontado ou pago: R$ ' +
            money(settled) +
            (advances > 0.005 && previouslySettled > 0.005
              ? ' (R$ ' + money(advances) + ' no fechamento e R$ ' + money(previouslySettled) + ' depois)'
              : previouslySettled > 0.005
                ? ' (depois do fechamento)'
                : ' (no fechamento)') +
            '. '
          : '') +
          (balance < -0.005
            ? 'Pago a mais: R$ ' + money(Math.abs(balance)) + '. '
            : 'Falta pagar: R$ ' + money(Math.max(0, balance)) + '. ') +
          'Se você mudar os itens, só a diferença do total vai para Contas a Pagar: nada é pago ou descontado de novo sozinho.'}
      </div>
      <FreeAdvance state={state} data={data} controller={controller} />
      <LaterPayments state={state} data={data} controller={controller} />
      {state.appliedAdvances.length ? (
        <div className="phase4-po-applied-advances">
          <b>Adiantamentos abatidos nesta compra</b>
          {state.appliedAdvances.map((advance, index) => (
            <div className="phase4-po-applied-advance" key={advance.cod + ':' + index}>
              <span>
                {advance.cod +
                  (advance.data ? ' · ' + advance.data : '') +
                  (advance.forma ? ' · ' + advance.forma : '')}
              </span>
              <strong>R$ {money(advance.valor)}</strong>
              <button
                type="button"
                className="btn-edit"
                onClick={() => void controller.detachFromOrder(advance.cod)}
                title="O valor volta para o adiantamento e o saldo a pagar desta compra aumenta"
              >
                Tirar desta compra
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </>
  );
}

function NewPayment({
  state,
  totals,
  controller,
}: {
  state: OrderState;
  totals: OrderTotals;
  controller: OrderController;
}) {
  const notes = advanceUseNotes(state, totals.total);
  const rows: ReactNode[] = [];
  if (state.creditIssues.length)
    rows.push(
      <div className="phase4-po-empty-pay" role="alert" key="issues">
        {'Conciliação financeira necessária: ' + state.creditIssues.join(' ')}
      </div>,
    );
  state.adts.forEach((adt, index) => {
    const note = notes[index] ?? '';
    rows.push(
      <label className="phase4-po-pay-row" key={'adt-' + index}>
        <input
          type="checkbox"
          id={'csadt-' + index}
          value={Number(adt.valor || 0)}
          checked={Boolean(state.selectedAdts[index])}
          onChange={(event) => controller.toggleAdvance(index, event.target.checked)}
        />
        <span>
          <b>{String(adt.cod || 'Adiantamento')}</b>
          <small>{String(adt.data || '') + ' · ' + String(adt.forma || adt.bancoNome || '')}</small>
          <em
            className={'phase4-po-adt-use' + (note.startsWith('Não entra') ? ' unused' : '')}
            id={'csadt-use-' + index}
          >
            {note}
          </em>
        </span>
        <strong>R$ {money(adt.valor)}</strong>
      </label>,
    );
  });
  if (state.adts.length > 1)
    rows.push(
      <small className="phase4-po-adt-order" key="order">
        Os marcados são usados de cima para baixo, até pagar o pedido.
      </small>,
    );
  state.cheques.forEach((cheque, index) => {
    rows.push(
      <label className="phase4-po-pay-row" key={'cheque-' + index}>
        <input
          type="checkbox"
          id={'cscheq-' + index}
          value={Number(cheque.valor || 0)}
          checked={Boolean(state.selectedCheques[index])}
          onChange={(event) => controller.toggleCheque(index, event.target.checked)}
        />
        <span>
          <b>{'Cheque ' + String(cheque.num || cheque.cod || '')}</b>
          <small>
            {String(cheque.bomPara || cheque.data || '') +
              ' · ' +
              String(cheque.banco || cheque.bancoNome || cheque.forma || '')}
          </small>
        </span>
        <strong>R$ {money(cheque.valor)}</strong>
      </label>,
    );
  });
  if (state.previousCredit > 0)
    rows.push(
      <label className="phase4-po-pay-row credit" key="credit">
        <input
          type="checkbox"
          id="cssdv"
          value={Number(state.previousCredit || 0)}
          checked={state.useCredit}
          onChange={(event) => controller.toggleCredit(event.target.checked)}
        />
        <span>
          <b>Crédito restante do fornecedor</b>
          <small>Saldo disponível após compensações anteriores</small>
        </span>
        <strong>R$ {money(state.previousCredit)}</strong>
      </label>,
    );
  if (!rows.length)
    return (
      <div className="phase4-po-empty-pay">
        Nenhum adiantamento, cheque ou crédito pendente para este fornecedor.
      </div>
    );
  return <>{rows}</>;
}

function Installments({
  view,
  controller,
  totals,
}: {
  view: OrderView;
  controller: OrderController;
  totals: OrderTotals;
}) {
  const state = view.state;
  const rows = state.installments;
  const locked = state.installmentsLocked;
  const hasBalance = toCents(totals.balance) > 0;
  const purchaseDate = state.purchaseDate || todayLocal();
  const name = state.supplierName.trim();
  const barter = view.barter;
  const usable =
    name && !locked && hasBalance && barter
      ? barterUsable(state, totals.balance, barter)
      : { left: 0, usable: 0 };
  const summary = installmentSummary(rows);
  const sales = barter?.sales ?? [];
  let body: ReactNode;
  if (!hasBalance && !locked) {
    body = (
      <div className="phase4-po-empty-pay">
        Sem saldo a pagar: não há parcelas para lançar em Contas a Pagar.
      </div>
    );
  } else {
    body = (
      <>
        {locked ? (
          <div className="phase4-po-empty-pay" role="status">
            {Number(state.originalBalance || 0) > 0.005
              ? 'Já existe pagamento registrado nesta compra. As parcelas não mudam aqui. Se o valor da compra mudar, a diferença vai para a última parcela em aberto em Contas a Pagar.'
              : 'Compra já quitada. Se o total aumentar, a diferença vira uma conta única em Contas a Pagar.'}
          </div>
        ) : null}
        {rows.length ? (
          <div className="phase4-po-table-wrap">
            <table className="phase4-po-table phase4-po-installments-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Dias</th>
                  <th>Data</th>
                  <th>Valor</th>
                  <th>Forma</th>
                  <th>Observação</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) => {
                  const auto = index === rows.length - 1 && !locked;
                  return (
                    <tr data-installment={index} key={index + ':' + view.generation}>
                      <td className="idx">{index + 1}</td>
                      <td className="days">
                        <SyncedInput
                          type="number"
                          min={0}
                          max={9999}
                          inputMode="numeric"
                          data-field="days"
                          value={String(daysBetween(purchaseDate, row.date))}
                          readOnly={locked}
                          onText={
                            locked ? undefined : (text) => controller.editInstallment(index, 'days', text)
                          }
                        />
                      </td>
                      <td className="date">
                        <SyncedInput
                          type="date"
                          data-field="date"
                          value={row.date || ''}
                          readOnly={locked}
                          onCommit={
                            locked ? undefined : (text) => controller.editInstallment(index, 'date', text)
                          }
                        />
                      </td>
                      <td className="value">
                        <SyncedInput
                          inputMode="decimal"
                          data-field="value"
                          value={money(row.value)}
                          readOnly={locked || auto}
                          reformatOnBlur={!(locked || auto)}
                          title={
                            auto && rows.length > 1
                              ? 'Calculada automaticamente: saldo a pagar menos as outras parcelas'
                              : undefined
                          }
                          onText={
                            locked || auto
                              ? undefined
                              : (text) => controller.editInstallment(index, 'value', text)
                          }
                        />
                      </td>
                      <td className="form">
                        <select
                          data-field="form"
                          disabled={locked}
                          value={INSTALLMENT_FORMS.includes(row.form) ? row.form : ''}
                          onChange={(event) => controller.editInstallment(index, 'form', event.target.value)}
                        >
                          <option value="">—</option>
                          {INSTALLMENT_FORMS.map((form) => (
                            <option key={form} value={form}>
                              {form}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="obs">
                        <input
                          maxLength={200}
                          data-field="obs"
                          placeholder="Ex.: NF 1234"
                          value={row.obs || ''}
                          readOnly={locked}
                          onChange={(event) => controller.editInstallment(index, 'obs', event.target.value)}
                        />
                      </td>
                      <td className="action">
                        {!locked && rows.length > 1 ? (
                          <button
                            type="button"
                            title="Remover parcela"
                            onClick={() => controller.removeInstallment(index)}
                          >
                            ×
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : null}
        {locked ? null : (
          <div className="phase4-po-installments-foot">
            <button type="button" className="phase4-po-add-item" onClick={() => controller.addInstallment()}>
              ＋ Adicionar outra parcela
            </button>
            <span
              id="phase4-po-installments-summary"
              className={summary.alert ? 'phase4-po-installments-alert' : undefined}
              role={summary.alert ? 'alert' : 'status'}
            >
              {summary.text}
            </span>
          </div>
        )}
      </>
    );
  }
  return (
    <div className="phase4-po-installments" id="phase4-po-installments">
      <div className="phase4-po-installments-head">
        <h4>Parcelas</h4>
        <div
          className="phase4-po-installments-tools"
          id="phase4-po-installments-tools"
          hidden={locked || !hasBalance}
        >
          <label className="phase4-po-field">
            <span>Condição de pagamento</span>
            <input
              id="phase4-po-condition"
              autoComplete="off"
              placeholder="Ex.: 3x (mesmo dia) ou 0 30 60"
              value={state.paymentCondition}
              onChange={(event) => controller.setCondition(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  controller.generateInstallments(event.currentTarget.value);
                }
              }}
            />
          </label>
          <button
            type="button"
            className="phase4-po-outline"
            onClick={() => controller.generateInstallments(state.paymentCondition)}
          >
            Gerar parcelas
          </button>
        </div>
      </div>
      <div id="phase4-po-barter" className="erp-permuta-aviso" hidden={!usable.usable}>
        {usable.usable ? (
          <>
            <span>
              <b>{name}</b> deve <b>R$ {money(usable.left / 100)}</b> em permuta
              {sales.length ? ' (venda ' + sales.join(', ') + ')' : ''}: material que ficou de trazer.
            </span>{' '}
            <button type="button" className="phase4-po-outline" onClick={() => controller.useBarter()}>
              Usar R$ {money(usable.usable / 100)} em permuta
            </button>
          </>
        ) : null}
      </div>
      <div id="phase4-po-installments-body">{body}</div>
      <input id="cs-lanc-venc" type="hidden" value={state.dueDate || todayLocal()} readOnly />
    </div>
  );
}

function DescriptionDialog({ view, controller }: { view: OrderView; controller: OrderController }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const index = view.description;
  const item = index == null ? undefined : view.state.items[index];
  useEffect(() => {
    if (item) ref.current?.focus();
  }, [item]);
  if (index == null || !item) return null;
  return createPortal(
    <div id="phase4-po-description-overlay" className="phase4-po-description-overlay">
      <div className="phase4-po-description-modal">
        <header>
          <div>
            <h3>Descrição detalhada</h3>
            <small>{item.mat || 'Item ' + (index + 1)}</small>
          </div>
          <button type="button" onClick={() => controller.closeDescription()} aria-label="Fechar">
            ✕
          </button>
        </header>
        <textarea
          ref={ref}
          id="phase4-po-description-text"
          rows={8}
          placeholder="Detalhes do material, observações de qualidade, classificação ou instruções para o pedido..."
          defaultValue={item.descricao || ''}
        ></textarea>
        <footer>
          <button type="button" className="phase4-po-outline" onClick={() => controller.closeDescription()}>
            Cancelar
          </button>
          <button
            type="button"
            className="phase4-po-save"
            onClick={() => controller.saveDescription(index, ref.current?.value ?? '')}
          >
            Salvar descrição
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}

function SaveButton({ saving, label, onClick }: { saving: boolean; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      className={'phase4-po-save' + (saving ? ' saving' : '')}
      disabled={saving}
      onClick={onClick}
    >
      {saving ? 'Salvando...' : label}
    </button>
  );
}

function PurchaseOrderForm({ view, controller }: { view: OrderView; controller: OrderController }) {
  const data = controller.data();
  const state = view.state;
  const totals = orderTotals(state);
  const editing = Boolean(state.editKey);
  const supplierLocked = editing && state.supplierLocked;
  const save = (): void => void controller.save();
  const cancel = (): void => controller.cancel();
  const balanceClass = totals.balance < 0 && !totals.requiresReconciliation ? 'credit' : undefined;
  const balanceTitle = totals.refundsAdvance
    ? 'Ao salvar, a diferença volta como saldo disponível do adiantamento usado nesta compra.'
    : totals.requiresReconciliation
      ? 'O total ficou abaixo do que já foi pago. Desfaça o pagamento ou a compensação no quadro Pagamento antes de salvar.'
      : '';
  const filledItems = state.items.filter((item) => item.mat || Number(item.quantidade) > 0).length;
  const quantity = state.items.reduce((sum, item) => sum + Number(item.quantidade || 0), 0);
  const suppliers = sortedNames(data.suppliers.map((supplier) => String(supplier.nome || '')));
  return (
    <div className="phase4-po">
      <div className="phase4-po-title">
        <div>
          <h2>{editing ? 'Editar pedido de compra' : 'Pedido de compra'}</h2>
          <p>Compra de sucata</p>
        </div>
        <div className="phase4-po-title-actions">
          <button type="button" className="phase4-po-outline" onClick={cancel}>
            Cancelar
          </button>
          <SaveButton saving={view.saving} label="Salvar" onClick={save} />
        </div>
      </div>
      <section className="phase4-po-card">
        <h3>Fornecedor</h3>
        <label className="phase4-po-field full">
          <span>Fornecedor *</span>
          <SyncedInput
            key={'supplier:' + view.generation}
            id="phase4-po-supplier"
            list="phase4-po-suppliers"
            autoComplete="off"
            value={state.supplierName}
            placeholder="Digite ou selecione o fornecedor"
            readOnly={supplierLocked}
            title={
              supplierLocked
                ? 'Compra com adiantamento, cheque ou pagamento: o fornecedor não pode ser trocado'
                : undefined
            }
            onCommit={(text) => {
              controller.supplierChanged(text);
            }}
          />
          <datalist id="phase4-po-suppliers">
            {suppliers.map((name, index) => (
              <option key={name + ':' + index} value={name}></option>
            ))}
          </datalist>
        </label>
        <SourceTickets state={state} data={data} />
      </section>
      <ItemsTable view={view} controller={controller} data={data} />
      <section className="phase4-po-card phase4-po-notes-card" aria-labelledby="phase4-po-notes-title">
        <h3 id="phase4-po-notes-title">Observações</h3>
        <label className="phase4-po-field phase4-po-order-notes" htmlFor="phase4-po-notes">
          <span>Observações do pedido</span>
          <textarea
            id="phase4-po-notes"
            name="observacoesPedido"
            rows={4}
            placeholder="Digite as observações"
            value={state.notes}
            onChange={(event) => controller.setText('notes', event.target.value)}
          ></textarea>
        </label>
      </section>
      <div className="phase4-po-columns">
        <section className="phase4-po-card">
          <h3>Totais da compra</h3>
          <div className="phase4-po-summary">
            <div>
              <span>Nº de itens</span>
              <b id="phase4-po-item-count">{filledItems}</b>
            </div>
            <div>
              <span>Soma das quantidades</span>
              <b id="phase4-po-qty-total">{qty(quantity) + ' kg'}</b>
            </div>
            <div>
              <span>Total dos produtos</span>
              <b id="phase4-po-products-total">{'R$ ' + money(totals.productTotal)}</b>
            </div>
            <div className="grand">
              <span>Total do pedido</span>
              <b id="phase4-po-grand-total">{'R$ ' + money(totals.total)}</b>
            </div>
          </div>
          <div className="phase4-po-form-grid two">
            <label className="phase4-po-field">
              <span>Desconto R$</span>
              <SyncedInput
                key={'discount:' + view.generation}
                id="phase4-po-discount"
                inputMode="decimal"
                value={state.discount ? money(state.discount) : '0,00'}
                onText={(text) => controller.setMoney('discount', text)}
              />
            </label>
            <label className="phase4-po-field">
              <span>Frete R$</span>
              <SyncedInput
                key={'freight:' + view.generation}
                id="phase4-po-freight"
                inputMode="decimal"
                value={state.freight ? money(state.freight) : '0,00'}
                onText={(text) => controller.setMoney('freight', text)}
              />
            </label>
          </div>
        </section>
        <section className="phase4-po-card">
          <h3>Detalhes da compra</h3>
          <div className="phase4-po-form-grid">
            <label className="phase4-po-field">
              <span>Número do pedido</span>
              <input
                id="phase4-po-number"
                value={state.orderNumber || ''}
                readOnly
                title="Número atribuído automaticamente pelo cadastro de compras"
              />
            </label>
            <label className="phase4-po-field">
              <span>Ordem de compra</span>
              <input
                id="phase4-po-order"
                value={state.purchaseOrder}
                onChange={(event) => controller.setText('purchaseOrder', event.target.value)}
              />
            </label>
            <label className="phase4-po-field">
              <span>Data da compra</span>
              <SyncedInput
                key={'date:' + view.generation}
                id="phase4-po-date"
                type="date"
                value={state.purchaseDate || todayLocal()}
                onCommit={(text) => controller.setText('purchaseDate', text)}
              />
            </label>
          </div>
        </section>
      </div>
      <section className="phase4-po-card">
        <h3>Pagamento</h3>
        <div className="phase4-po-payment-head">
          <div className="phase4-po-payment-total">
            <span>{editing ? 'Já descontado ou pago' : 'Adiantamentos / abatimentos'}</span>
            <b id="phase4-po-advance-total">{'R$ ' + money(totals.shownAdvance)}</b>
          </div>
          <div className="phase4-po-payment-total main">
            <span>Saldo a pagar</span>
            <b id="phase4-po-balance" className={balanceClass} title={balanceTitle}>
              {balanceLabel(totals)}
            </b>
          </div>
        </div>
        <div className="phase4-po-pay-list">
          {editing ? (
            <EditPayment state={state} data={data} controller={controller} />
          ) : (
            <NewPayment state={state} totals={totals} controller={controller} />
          )}
        </div>
        <Installments view={view} controller={controller} totals={totals} />
      </section>
      <div className="phase4-po-footer">
        <button type="button" className="phase4-po-outline" onClick={cancel}>
          Cancelar
        </button>
        <SaveButton saving={view.saving} label="Salvar pedido de compra" onClick={save} />
      </div>
      <DescriptionDialog view={view} controller={controller} />
    </div>
  );
}

export function PurchaseOrderPanel({ controller }: { controller: OrderController }) {
  const view = useSyncExternalStore(controller.subscribe, controller.view, controller.view);
  if (view.kind === 'saved')
    return (
      <div className="phase4-po-saved-empty">
        Pedido concluído. Selecione uma nova pesagem em <b>Pesagens a fechar</b> ou use <b>+ Nova Entrada</b>.
      </div>
    );
  if (view.kind !== 'form') return null;
  return <PurchaseOrderForm view={view} controller={controller} />;
}
