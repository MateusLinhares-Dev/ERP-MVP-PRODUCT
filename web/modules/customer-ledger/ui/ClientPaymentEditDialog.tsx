import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { toBRDate } from '../../../shared/domain/dates.js';
import { messageOf } from '../../../shared/domain/errors.js';
import { formatAmount } from '../../../shared/domain/money.js';
import { Dialog } from '../../../shared/ui/Dialog.js';
import { CHEQUE, PAYMENT_METHODS, needsBank, paymentEditRequest } from '../domain/client-payment.js';
import type { ChequeDraft, PaymentEditForm } from '../domain/client-payment.js';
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
  original: PaymentEditForm;
  port: LedgerPort;
  onClose(): void;
}

export function ClientPaymentEditDialog({ original, port, onClose }: Props) {
  const [form, setForm] = useState<PaymentEditForm>(original);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const byCheque = original.method === CHEQUE;
  const methods = PAYMENT_METHODS.filter((method) => (byCheque ? method === CHEQUE : method !== CHEQUE));

  useEffect(() => {
    if (!port.banksReady) port.loadBanks();
  }, [port]);

  const change = (patch: Partial<PaymentEditForm>) => {
    setForm((current) => ({ ...current, ...patch }));
    setError('');
  };

  const changeCheque = (key: number, patch: Partial<ChequeDraft>) =>
    change({
      cheques: form.cheques.map((cheque) => (cheque.key === key ? { ...cheque, ...patch } : cheque)),
    });

  const save = async () => {
    const request = paymentEditRequest(form, original, port.today());
    if (!request.ok) return setError(request.message);
    setBusy(true);
    setError('');
    try {
      await port.request(request.payload);
      const bankLabel = port.banks.find((bank) => bank.cod === form.bank)?.label || form.bank;
      port.notify(
        `Pagamento de ${money(form.amount)} corrigido: ${form.method}` +
          (byCheque ? '' : form.bank ? ' · ' + bankLabel : ' · dinheiro no caixa') +
          ` · ${toBRDate(form.date)}.` +
          (byCheque
            ? ' Os cheques foram atualizados em Cheques de clientes.'
            : ' O extrato do banco já mostra a correção.'),
        'success',
      );
      onClose();
    } catch (failure) {
      setError(messageOf(failure, 'Não foi possível corrigir o pagamento.'));
      setBusy(false);
    }
  };

  return (
    <Dialog
      title={'✏️ Corrigir pagamento — ' + (form.client || 'cliente')}
      onClose={busy ? () => undefined : onClose}
      className="erp-cl-dialog"
    >
      <p className="erp-cl-hint">
        Corrige a data, a forma, o banco{byCheque ? ' e os dados dos cheques' : ''} sem estornar. O valor e as
        vendas quitadas não mudam: para mudar o valor, use &quot;Estornar&quot; e lance de novo.
      </p>
      <ul className="erp-cl-summary">
        <li>
          Valor: <b>{money(form.amount)}</b>
          {form.sales.length ? ' · vendas ' + form.sales.join(', ') : ''}
          {form.credit > 0 ? ` · crédito ${money(form.credit)}` : ''}
        </li>
      </ul>
      {error ? (
        <p className="erp-cl-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="erp-cl-grid">
        <Field label={byCheque ? 'Data em que recebeu o cheque *' : 'Data em que o dinheiro entrou *'}>
          <input
            id="erp-cl-edit-date"
            type="date"
            value={form.date}
            disabled={busy}
            onChange={(event) => change({ date: event.target.value })}
          />
        </Field>
        <Field label="Forma *">
          <select
            id="erp-cl-edit-method"
            value={form.method}
            disabled={busy || byCheque}
            onChange={(event) => change({ method: event.target.value })}
          >
            {form.method ? null : <option value="">— Escolha —</option>}
            {methods.map((method) => (
              <option key={method} value={method}>
                {method}
              </option>
            ))}
          </select>
        </Field>
        {byCheque ? null : (
          <Field label={needsBank(form.method) ? 'Banco *' : 'Banco (se depositou)'} wide>
            <select
              id="erp-cl-edit-bank"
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
        <section className="erp-cl-cheques" aria-label="Cheques do pagamento">
          <header>
            <b>Cheques do pagamento</b>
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
              <input aria-label={'Valor do cheque ' + (index + 1)} value={cheque.valor} readOnly disabled />
              <input
                aria-label={'Bom para do cheque ' + (index + 1)}
                type="date"
                title="Bom para"
                value={cheque.bomPara}
                disabled={busy}
                onChange={(event) => changeCheque(cheque.key, { bomPara: event.target.value })}
              />
            </div>
          ))}
          <p className="erp-cl-hint">
            O valor de cada cheque não muda aqui. Para trocar valor ou quantidade de cheques, estorne e lance
            de novo.
          </p>
        </section>
      ) : (
        <p className="erp-cl-hint">
          {form.bank
            ? 'O lançamento no extrato passa para o banco e a data escolhidos.'
            : 'Sem banco, o lançamento sai do extrato (dinheiro no caixa).'}
        </p>
      )}
      <footer>
        <button type="button" className="erp-cl-outline" disabled={busy} onClick={onClose}>
          Cancelar
        </button>
        <button type="button" className="erp-cl-primary" disabled={busy} onClick={() => void save()}>
          {busy ? 'Salvando...' : 'Salvar correção'}
        </button>
      </footer>
    </Dialog>
  );
}
