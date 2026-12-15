import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { stockIssues } from '../../../../server/modules/sales/domain/sale-order.js';
import { toFieldText } from '../../../shared/domain/decimal.js';
import { messageOf } from '../../../shared/domain/errors.js';
import { formatAmount, formatQuantity } from '../../../shared/domain/money.js';
import { nameKey } from '../../../shared/domain/text.js';
import { Dialog } from '../../../shared/ui/Dialog.js';
import {
  RECEIPT_METHODS,
  blankLine,
  blankQuickSale,
  lineAmount,
  quickSaleProblem,
  quickTotal,
  readyOrder,
} from '../domain/quick-sale.js';
import type { QuickLine, QuickSaleForm } from '../domain/quick-sale.js';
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
  port: LedgerPort;
  onClose(): void;
}

export function QuickSaleDialog({ client, port, onClose }: Props) {
  const [form, setForm] = useState<QuickSaleForm>(() => blankQuickSale(client, port.today()));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const total = quickTotal(form);

  useEffect(() => {
    if (!port.banksReady) port.loadBanks();
  }, [port]);

  const change = (patch: Partial<QuickSaleForm>) => {
    setForm((current) => ({ ...current, ...patch }));
    setError('');
  };
  const changeLine = (key: string, patch: Partial<QuickLine>) =>
    change({ lines: form.lines.map((line) => (line.key === key ? { ...line, ...patch } : line)) });

  const pickMaterial = (line: QuickLine, value: string) => {
    const known = port.materials.find((name) => nameKey(name) === nameKey(value));
    const patch: Partial<QuickLine> = { material: value };
    if (known && !line.price.trim()) {
      const price = port.priceOf(client, known);
      if (price > 0) patch.price = toFieldText(price);
    }
    changeLine(line.key, patch);
  };

  const save = async () => {
    const problem = quickSaleProblem(form, port.materials, port.today());
    if (problem) return setError(problem);
    const order = readyOrder(form, port.materials);
    const short = stockIssues(order, (material) => port.stockOf(material));
    if (
      short.length &&
      !port.confirm(
        'Estoque insuficiente para: ' +
          short
            .map(
              (item) =>
                `${item.material} (pede ${formatQuantity(item.requested)} kg, tem ${formatQuantity(item.available)} kg)`,
            )
            .join(', ') +
          '.\n\nLançar a venda mesmo assim? O estoque desse material ficará negativo.',
      )
    )
      return;
    setBusy(true);
    setError('');
    try {
      const saved = await port.saveSale(order);
      port.notify(
        `Venda ${saved.number} lançada para ${client}: ${money(saved.total)}. Saiu do estoque e entrou em Vendas e em Contas a Receber` +
          (form.received ? ' já recebida' + (form.bank ? ', com entrada no banco.' : '.') : '.'),
        'success',
      );
      onClose();
    } catch (failure) {
      setError(messageOf(failure, 'Não foi possível lançar a venda.'));
      setBusy(false);
    }
  };

  return (
    <Dialog
      title={'⚡ Venda rápida — ' + client}
      onClose={busy ? () => undefined : onClose}
      className="erp-cl-dialog"
    >
      <p className="erp-cl-hint">
        Grava igual à tela Vendas, com número V…: tira do estoque, entra no total de vendas do mês, em Contas
        a Receber e aparece nesta ficha. Não lance a mesma carga em outro lugar.
      </p>
      {error ? (
        <p className="erp-cl-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="erp-cl-grid">
        <Field label="Data da venda *">
          <input
            id="erp-cl-date"
            type="date"
            value={form.date}
            disabled={busy}
            onChange={(event) => change({ date: event.target.value })}
          />
        </Field>
      </div>
      <datalist id="erp-cl-materials">
        {port.materials.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      <table className="erp-cl-lines">
        <thead>
          <tr>
            <th>Material *</th>
            <th className="n">Peso (kg) *</th>
            <th className="n">Preço/kg (R$) *</th>
            <th className="n">Total</th>
            <th aria-label="Tirar" />
          </tr>
        </thead>
        <tbody>
          {form.lines.map((line, index) => (
            <tr key={line.key}>
              <td>
                <input
                  aria-label={'Material da linha ' + (index + 1)}
                  className="erp-cl-material"
                  list="erp-cl-materials"
                  autoComplete="off"
                  placeholder="Escolha da lista"
                  value={line.material}
                  disabled={busy}
                  onChange={(event) => pickMaterial(line, event.target.value)}
                />
              </td>
              <td>
                <input
                  aria-label={'Peso da linha ' + (index + 1)}
                  className="erp-cl-qty n"
                  inputMode="decimal"
                  placeholder="0"
                  value={line.quantity}
                  disabled={busy}
                  onChange={(event) => changeLine(line.key, { quantity: event.target.value })}
                />
              </td>
              <td>
                <input
                  aria-label={'Preço por kg da linha ' + (index + 1)}
                  className="erp-cl-price n"
                  inputMode="decimal"
                  placeholder="0,00"
                  value={line.price}
                  disabled={busy}
                  onChange={(event) => changeLine(line.key, { price: event.target.value })}
                />
              </td>
              <td className="n erp-cl-line-total">{money(lineAmount(line))}</td>
              <td>
                {form.lines.length > 1 ? (
                  <button
                    type="button"
                    className="erp-cl-remove"
                    aria-label={'Tirar linha ' + (index + 1)}
                    disabled={busy}
                    onClick={() => change({ lines: form.lines.filter((item) => item.key !== line.key) })}
                  >
                    ✕
                  </button>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="erp-cl-row">
        <button
          type="button"
          className="erp-cl-link"
          disabled={busy}
          onClick={() => change({ lines: [...form.lines, blankLine()] })}
        >
          ＋ Adicionar material
        </button>
        <strong className="erp-cl-total">Total da carga: {money(total)}</strong>
      </div>
      <fieldset className="erp-cl-receipt">
        <legend>Recebimento</legend>
        <label className="erp-cl-choice">
          <input
            type="radio"
            name="erp-cl-received"
            checked={!form.received}
            disabled={busy}
            onChange={() => change({ received: false })}
          />
          A receber
        </label>
        <label className="erp-cl-choice">
          <input
            type="radio"
            name="erp-cl-received"
            checked={form.received}
            disabled={busy}
            onChange={() => change({ received: true })}
          />
          Já recebido
        </label>
        {form.received ? (
          <div className="erp-cl-grid">
            <Field label="Data em que o dinheiro entrou *">
              <input
                id="erp-cl-receipt-date"
                type="date"
                value={form.receiptDate}
                disabled={busy}
                onChange={(event) => change({ receiptDate: event.target.value })}
              />
            </Field>
            <Field label="Forma *">
              <select
                id="erp-cl-method"
                value={form.method}
                disabled={busy}
                onChange={(event) => change({ method: event.target.value })}
              >
                {RECEIPT_METHODS.map((method) => (
                  <option key={method} value={method}>
                    {method}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={form.method === 'Dinheiro' ? 'Banco (se depositou)' : 'Banco *'} wide>
              <select
                id="erp-cl-bank"
                value={form.bank}
                disabled={busy}
                onChange={(event) => change({ bank: event.target.value })}
              >
                <option value="">
                  {port.banksReady
                    ? form.method === 'Dinheiro'
                      ? 'Dinheiro no caixa (sem banco)'
                      : '— Escolha o banco —'
                    : 'Carregando bancos...'}
                </option>
                {port.banks.map((bank) => (
                  <option key={bank.cod} value={bank.cod}>
                    {bank.label}
                  </option>
                ))}
              </select>
            </Field>
          </div>
        ) : (
          <div className="erp-cl-grid">
            <Field label="Vencimento *">
              <input
                id="erp-cl-due"
                type="date"
                value={form.due}
                disabled={busy}
                onChange={(event) => change({ due: event.target.value })}
              />
            </Field>
            <p className="erp-cl-hint wide">
              Quando o cliente pagar, use <b>✔ Recebido</b> na linha da venda ou <b>💵 Receber pagamento</b>{' '}
              na ficha.
            </p>
          </div>
        )}
      </fieldset>
      <div className="erp-cl-grid">
        <Field label="Observação" wide>
          <input
            id="erp-cl-notes"
            value={form.notes}
            maxLength={500}
            disabled={busy}
            onChange={(event) => change({ notes: event.target.value })}
          />
        </Field>
      </div>
      <footer>
        <button type="button" className="erp-cl-outline" disabled={busy} onClick={onClose}>
          Cancelar
        </button>
        <button type="button" className="erp-cl-primary" disabled={busy} onClick={() => void save()}>
          {busy ? 'Lançando...' : 'Lançar venda'}
        </button>
      </footer>
    </Dialog>
  );
}
