import { formatAmount } from '../../../shared/domain/money.js';
import type { HistoryKpis } from '../domain/history.js';

const money = (value: number): string => 'R$ ' + formatAmount(value);

export function PurchaseKpis({ kpis }: { kpis: HistoryKpis }) {
  return (
    <div className="kpi-grid erp-purchase-kpis">
      <div className="kpi g">
        <div className="kpi-lbl">Tickets (mês)</div>
        <div className="kpi-val" id="kpi-tickets-mes">
          {kpis.monthCount}
        </div>
        <div className="kpi-sub">Entradas registradas</div>
      </div>
      <div className="kpi g">
        <div className="kpi-lbl">Total Comprado (mês)</div>
        <div className="kpi-val" id="kpi-total-compras">
          {money(kpis.monthTotal)}
        </div>
        <div className="kpi-sub">Valor bruto</div>
      </div>
      <div className="kpi r">
        <div className="kpi-lbl">Total Adiantado</div>
        <div className="kpi-val" id="kpi-total-adt">
          {money(kpis.advance)}
        </div>
        <div className="kpi-sub">Já pago</div>
      </div>
      <div className="kpi o">
        <div className="kpi-lbl">Saldo a Pagar</div>
        <div className="kpi-val" id="kpi-saldo-pagar">
          {money(kpis.balance)}
        </div>
        <div className="kpi-sub">Pendente</div>
      </div>
    </div>
  );
}
