import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { toBRDate } from '../../../shared/domain/dates.js';
import { messageOf } from '../../../shared/domain/errors.js';
import { formatAmount } from '../../../shared/domain/money.js';
import { Dialog } from '../../../shared/ui/Dialog.js';
import {
  CHEQUE,
  PAYMENT_METHODS,
  blankCheque,
  blankPayment,
  chequesTotal,
  needsBank,
  paymentPreview,
  paymentRequest,
} from '../domain/client-payment.js';
import type { ChequeDraft, PaymentForm, PaymentPreview } from '../domain/client-payment.js';
import type { LedgerPort } from './ports.js';

const money = (value: number): string => 'R$ ' + formatAmount(value);

function Field({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <label className={'erp-cl-field' + (wide ? ' wide' : '')}>
      <span>{label}</span>
      {children}
    </label>
  );
}

interface Props {
  client: string;
  saleId: string;
  port: LedgerPort;
  onClose(): void;
}

export function ClientPaymentDialog({ client, saleId, port, onClose }: Props) {
  const [form, setForm] = useState<PaymentForm>(() => blankPayment(client, saleId, port.today()));
  const [preview, setPreview] = useState<PaymentPreview | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const sale = saleId ? port.sale(saleId) : null;
  const byCheque = form.method === CHEQUE;

  useEffect(() => {
    if (!port.banksReady) port.loadBanks();
  }, [port]);

  const change = (patch: Partial<PaymentForm>) => {
    setForm((current) => ({ ...current, ...patch }));
    setPreview(null);
    setError('');
  };

  const changeMethod = (method: string) =>
    change(
      method === CHEQUE && !form.cheques.length ? { method, cheques: [blankCheque(Date.now())] } : { method },
    );

  const changeCheque = (key: number, patch: Partial<ChequeDraft>) =>
    change({
      cheques: form.cheques.map((cheque) => (cheque.key === key ? { ...cheque, ...patch } : cheque)),
    });

  const check = async () => {
    const request = paymentRequest(form, port.today());
    if (!request.ok) return setError(request.message);
    setBusy(true);
    setError('');
    try {
      setPreview(paymentPreview(await port.request({ action: 'payment-preview', ...request.payload })));
    } catch (failure) {
      setError(messageOf(failure, 'Não foi possível conferir o pagamento.'));
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    const request = paymentRequest(form, port.today());
    if (!request.ok || !preview) return setError(request.ok ? 'Confira a prévia antes.' : request.message);
    setBusy(true);
    setError('');
    try {
      await port.request({ action: 'payment-receive', ...request.payload, expected: preview.key });
      const sales = [...new Set(preview.allocations.map((row) => row.number).filter(Boolean))];
      port.notify(
        `Pagamento de ${money(preview.amount)} recebido de ${preview.client}.` +
          (sales.length ? ' Vendas: ' + sales.join(', ') + '.' : '') +
          (preview.leftover > 0 ? ` Sobra de ${money(preview.leftover)} ficou de crédito do cliente.` : '') +
          (byCheque
            ? ' Os cheques ficaram em Cheques de clientes como Pendente.'
            : form.bank
              ? ' Lançado no banco em ' + toBRDate(form.date) + '.'
              : ''),
        'success',
      );
      onClose();
    } catch (failure) {
      setError(messageOf(failure, 'Não foi possível lançar o pagamento.'));
      setPreview(null);
      setBusy(false);
    }
  };

  const title = saleId
    ? `✔ Recebido — venda ${sale?.number || ''} (${client})`
    : '💵 Receber pagamento — ' + client;

  return (
    <Dialog title={title} onClose={busy ? () => undefined : onClose} className="erp-cl-dialog">
      <p className="erp-cl-hint">
        {saleId
          ? `Dá baixa no que falta receber desta venda${sale ? ' (' + money(sale.open) + ')' : ''}, ${byCheque ? 'guarda os cheques em Cheques de clientes' : 'lança no banco na data escolhida'} e entra no Fluxo de Caixa.`
          : 'O valor quita as vendas em aberto da mais antiga para a mais nova. Parcela paga em parte fica com o resto em aberto. O que sobrar vira crédito do cliente para abater na próxima venda.'}
      </p>
      {error ? (
        <p className="erp-cl-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="erp-cl-grid">
        {saleId || byCheque ? null : (
          <Field label="Valor recebido (R$) *">
            <input
              id="erp-cl-amount"
              inputMode="decimal"
              placeholder="0,00"
              value={form.amount}
              disabled={busy}
              onChange={(event) => change({ amount: event.target.value })}
            />
          </Field>
        )}
        <Field label={byCheque ? 'Data em que recebeu o cheque *' : 'Data em que o dinheiro entrou *'}>
          <input
            id="erp-cl-pay-date"
            type="date"
            value={form.date}
            disabled={busy}
            onChange={(event) => change({ date: event.target.value })}
          />
        </Field>
        <Field label="Forma *">
          <select
            id="erp-cl-pay-method"
            value={form.method}
            disabled={busy}
            onChange={(event) => changeMethod(event.target.value)}
          >
            {PAYMENT_METHODS.map((method) => (
              <option key={method} value={method}>
                {method}
              </option>
            ))}
          </select>
        </Field>
        {byCheque ? null : (
          <Field label={needsBank(form.method) ? 'Banco *' : 'Banco (se depositou)'} wide={!saleId}>
            <select
              id="erp-cl-pay-bank"
              value={form.bank}
              disabled={busy}
              onChange={(event) => change({ bank: event.target.value })}
            >
              <option value="">
                {port.banksReady
                  ? needsBank(form.method)
                    ? '— Escolha o banco —'
                    : 'Dinheiro no caixa (sem banco)'
                  : 'Carregando bancos...'}
              </option>
              {port.banks.map((bank) => (
                <option key={bank.cod} value={bank.cod}>
                  {bank.label}
                </option>
              ))}
            </select>
          </Field>
        )}
      </div>
      {byCheque ? (
        <section className="erp-cl-cheques" aria-label="Cheques recebidos">
          <header>
            <b>Cheques recebidos — total {money(chequesTotal(form.cheques))}</b>
            <button
              type="button"
              className="erp-cl-link"
              disabled={busy}
              onClick={() =>
                change({ cheques: [...form.cheques, blankCheque(Date.now() + form.cheques.length)] })
              }
            >
              ＋ Adicionar cheque
            </button>
          </header>
          {form.cheques.map((cheque, index) => (
            <div key={cheque.key} className="erp-cl-cheque-row">
              <input
                aria-label={'Número do cheque ' + (index + 1)}
                placeholder="Nº do cheque"
                value={cheque.num}
                disabled={busy}
                onChange={(event) => changeCheque(cheque.key, { num: event.target.value })}
              />
              <input
                aria-label={'Banco do cheque ' + (index + 1)}
                placeholder="Banco do cheque"
                value={cheque.banco}
                disabled={busy}
                onChange={(event) => changeCheque(cheque.key, { banco: event.target.value })}
              />
              <input
                aria-label={'Valor do cheque ' + (index + 1)}
                inputMode="decimal"
                placeholder="Valor"
                value={cheque.valor}
                disabled={busy}
                onChange={(event) => changeCheque(cheque.key, { valor: event.target.value })}
              />
              <input
                aria-label={'Bom para do cheque ' + (index + 1)}
                type="date"
                title="Bom para"
                value={cheque.bomPara}
                disabled={busy}
                onChange={(event) => changeCheque(cheque.key, { bomPara: event.target.value })}
              />
              <button
                type="button"
                aria-label={'Tirar o cheque ' + (index + 1)}
                disabled={busy || form.cheques.length < 2}
                onClick={() => change({ cheques: form.cheques.filter((item) => item.key !== cheque.key) })}
              >
                ×
              </button>
            </div>
          ))}
          <p className="erp-cl-hint">
            O cheque não entra no extrato agora. Ele fica em Cheques de clientes como Pendente; o banco recebe
            quando o cheque for depositado.
          </p>
        </section>
      ) : null}
      {preview ? (
        <section className="erp-cl-preview" aria-label="Prévia do pagamento">
          <h4>Confira antes de confirmar</h4>
          {preview.allocations.length ? (
            <table>
              <thead>
                <tr>
                  <th>Venda</th>
                  <th>Data</th>
                  <th>Vencimento</th>
                  <th className="n">Em aberto</th>
                  <th className="n">Este pagamento</th>
                  <th className="n">Fica em aberto</th>
                </tr>
              </thead>
              <tbody>
                {preview.allocations.map((row) => (
                  <tr key={row.receivableId}>
                    <td>{row.number || '—'}</td>
                    <td>{toBRDate(row.saleDate) || '—'}</td>
                    <td>{toBRDate(row.due) || '—'}</td>
                    <td className="n">{money(row.open)}</td>
                    <td className="n erp-cl-paid">{money(row.applied)}</td>
                    <td className="n">
                      {row.rest > 0 ? money(row.rest) : <span className="erp-cl-ok">quitada</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="erp-cl-hint">Este cliente não tem venda em aberto. O valor todo fica de crédito.</p>
          )}
          <ul className="erp-cl-summary">
            <li>
              {byCheque ? (
                <>
                  Recebido: <b>{money(preview.amount)}</b> em {form.cheques.length} cheque(s), em{' '}
                  {toBRDate(form.date)}. Não entra no extrato agora.
                </>
              ) : (
                <>
                  Recebido: <b>{money(preview.amount)}</b> — um lançamento só no banco, em{' '}
                  {toBRDate(form.date)}
                  {form.bank ? '' : ' (dinheiro no caixa: não entra no extrato)'}.
                </>
              )}
            </li>
            <li>
              Abate nas vendas: <b>{money(preview.applied)}</b>
              {preview.open > preview.applied
                ? ` · continua em aberto: ${money(Math.round((preview.open - preview.applied) * 100) / 100)}`
                : ''}
            </li>
            {preview.leftover > 0 ? (
              <li>
                Sobra: <b>{money(preview.leftover)}</b> vira crédito do cliente (use em Vendas, na próxima
                venda).
              </li>
            ) : null}
          </ul>
        </section>
      ) : null}
      <footer>
        <button type="button" className="erp-cl-outline" disabled={busy} onClick={onClose}>
          Cancelar
        </button>
        {preview ? (
          <button type="button" className="erp-cl-primary" disabled={busy} onClick={() => void confirm()}>
            {busy ? 'Lançando...' : 'Confirmar recebimento'}
          </button>
        ) : (
          <button type="button" className="erp-cl-primary" disabled={busy} onClick={() => void check()}>
            {busy ? 'Conferindo...' : 'Ver o que vai quitar'}
          </button>
        )}
      </footer>
    </Dialog>
  );
}
