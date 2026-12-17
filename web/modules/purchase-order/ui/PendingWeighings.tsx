import type { PendingWeighing } from '../domain/pending-weighings.js';
import { qty } from '../domain/order-print.js';

export interface PendingWeighingsPort {
  impurity(key: string): void;
  open(key: string): void;
}

export function PendingWeighings({ rows, port }: { rows: PendingWeighing[]; port: PendingWeighingsPort }) {
  if (!rows.length)
    return (
      <div className="phase4-pending-empty">
        <b>✅ Nenhuma pesagem aguardando fechamento.</b>
        <span>
          Quando uma pesagem for concluída na Balança Rodoviária/Balanceiro, ela aparecerá aqui até virar um
          pedido de compra.
        </span>
      </div>
    );
  return (
    <>
      <div className="phase4-pending-intro">
        <b>Pesagens a fechar</b>
        <span>Cada linha é uma pesagem concluída que ainda precisa de preço e fechamento financeiro.</span>
      </div>
      <div className="phase4-pending-grid">
        {rows.map((row) => (
          <article className="phase4-pending-card" key={row.key} data-key={row.key}>
            <div className="phase4-pending-ticket">
              <b>{row.ticket}</b>
              <span>{row.date}</span>
            </div>
            <div className="phase4-pending-main">
              <strong>{row.supplier}</strong>
              <span>{row.materials}</span>
            </div>
            <div className="phase4-pending-weight">
              <b>{qty(row.kg)} kg</b>
              <span>líquido</span>
            </div>
            <div className="phase4-pending-actions">
              <button type="button" className="phase4-po-outline" onClick={() => port.impurity(row.key)}>
                ✏️ Impureza
              </button>
              <button type="button" className="phase4-po-save" onClick={() => port.open(row.key)}>
                Abrir pedido →
              </button>
            </div>
          </article>
        ))}
      </div>
    </>
  );
}
