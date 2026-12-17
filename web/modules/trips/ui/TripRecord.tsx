import { useEffect, useRef } from 'react';
import {
  advanceOf,
  costParts,
  currency,
  financialDetail,
  settlementOf,
  settlementRecord,
  settlementStatus,
  tripDate,
} from '../domain/trips.js';
import type { Raw } from '../domain/trips.js';
import type { TripListPort } from './TripList.js';

const text = (value: unknown): string => (value == null ? '' : String(value));

function CostRow({ label, value }: { label: string; value: number }) {
  return (
    <div className="phase2-trip-cost-row">
      <span>{label}</span>
      <strong>{currency(value)}</strong>
    </div>
  );
}

function Group({ title, rows }: { title: string; rows: [string, string][] }) {
  return (
    <section className="phase2-trip-financial-group">
      <h5>{title}</h5>
      <dl>
        {rows.map(([name, value]) => (
          <div className="phase2-trip-financial-row" key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function SettlementBox({ trip, port }: { trip: Raw; port: TripListPort }) {
  const id = text(trip.id);
  const status = settlementStatus(trip);
  const record = settlementRecord(trip);
  const settlement = settlementOf(trip);
  const who = settlement < 0 ? 'a empresa reembolsar' : 'o motorista devolver';
  return (
    <section className={`phase2-trip-record-section erp-trip-baixa is-${status}`} data-trip-baixa={status}>
      <h4>Baixa do acerto</h4>
      {record ? (
        <>
          <p className="erp-trip-baixa-done">
            ✅ Baixa de {currency(Math.abs(record.amount))} em {record.date || '—'}
            {record.by ? ` por ${record.by}` : ''}.
          </p>
          {record.changed ? (
            <p className="erp-trip-baixa-warn" role="alert">
              ⚠ O acerto mudou depois da baixa: a baixa foi de {currency(Math.abs(record.amount))} e agora o
              acerto é {currency(Math.abs(settlement))}. Se o motorista já acertou a diferença, desfaça a
              baixa e dê de novo.
            </p>
          ) : null}
          {id ? (
            <button type="button" className="erp-trip-undo" onClick={() => port.undoSettle(id)}>
              ↩ Desfazer baixa
            </button>
          ) : null}
        </>
      ) : status === 'pending' ? (
        <>
          <p>
            Quando {who} o valor, clique em "Dar baixa". A viagem fica marcada como acertada, com a data e
            quem deu baixa.
          </p>
          {id ? (
            <button type="button" className="erp-trip-settle" onClick={() => port.settle(id)}>
              ✔ Dar baixa
            </button>
          ) : null}
        </>
      ) : (
        <p>Esta viagem não tem acerto a fazer.</p>
      )}
    </section>
  );
}

export function TripRecord({
  trip,
  mealLimit,
  port,
  onBack,
}: {
  trip: Raw;
  mealLimit: unknown;
  port: TripListPort;
  onBack(): void;
}) {
  const ref = useRef<HTMLElement>(null);
  const id = text(trip.id);
  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
  }, [id]);
  const totals = costParts(trip);
  const advance = advanceOf(trip);
  const settlement = settlementOf(trip, totals);
  const tone = settlement < 0 ? 'is-negative' : 'is-positive';
  const detail = financialDetail(trip, totals, advance, settlement, mealLimit);
  const obs = text(trip.obs);
  return (
    <section
      ref={ref}
      id="phase2-trip-record"
      className="phase2-trip-record"
      tabIndex={-1}
      aria-label="Consulta da viagem"
    >
      <div className="phase2-trip-record-header">
        <div className="phase2-trip-record-title">
          <button type="button" className="phase2-trip-back" onClick={onBack}>
            ← Voltar às viagens
          </button>
          <small>Detalhes da viagem</small>
          <h3>{text(trip.motorista) || 'Motorista não informado'}</h3>
          <p>
            {tripDate(trip.data)} até {tripDate(trip.volta)}
            {trip.destino ? ' · ' + text(trip.destino) : ''}
          </p>
        </div>
        <div className="erp-trip-record-actions">
          <button type="button" className="phase2-trip-record-edit" onClick={() => id && port.edit(id)}>
            Editar viagem
          </button>
          <button type="button" id="ops-print-trip" className="ops-primary" onClick={() => port.print(trip)}>
            Imprimir ficha
          </button>
        </div>
      </div>
      <div className="phase2-trip-record-summary">
        <div>
          <small>Despesas registradas</small>
          <strong>{currency(totals.total)}</strong>
        </div>
        <div>
          <small>Adiantamento ao motorista</small>
          <strong>{currency(advance)}</strong>
        </div>
        <div className={tone}>
          <small>{settlement < 0 ? 'A reembolsar' : 'A devolver'}</small>
          <strong>{currency(Math.abs(settlement))}</strong>
        </div>
      </div>
      <div className="phase2-trip-record-columns">
        <section className="phase2-trip-record-section">
          <h4>Dados da viagem</h4>
          <dl>
            <div>
              <dt>Motorista</dt>
              <dd>{text(trip.motorista) || '—'}</dd>
            </div>
            <div>
              <dt>Saída</dt>
              <dd>{tripDate(trip.data)}</dd>
            </div>
            <div>
              <dt>Volta</dt>
              <dd>{tripDate(trip.volta)}</dd>
            </div>
            <div>
              <dt>Destino</dt>
              <dd>{text(trip.destino) || 'Não informado'}</dd>
            </div>
            <div>
              <dt>Duração</dt>
              <dd>{Number(trip.numDiarias) || 1} dia(s)</dd>
            </div>
          </dl>
        </section>
        <section className="phase2-trip-record-section">
          <h4>Despesas da viagem</h4>
          <CostRow label="Alimentação" value={totals.alimentacao} />
          <CostRow label="Combustível" value={totals.combustivel} />
          <CostRow label="Despesas extras" value={totals.extras} />
          {totals.diarias ? <CostRow label="Diárias registradas" value={totals.diarias} /> : null}
          <div className="phase2-trip-cost-total">
            <span>Total de despesas</span>
            <strong>{currency(totals.total)}</strong>
          </div>
        </section>
      </div>
      <section className="phase2-trip-record-section phase2-trip-settlement">
        <h4>Acerto do motorista</h4>
        <CostRow label="Adiantamento entregue" value={advance} />
        <CostRow
          label="Alimentação e extras considerados no acerto"
          value={totals.alimentacao + totals.extras}
        />
        <div className={`phase2-trip-cost-total ${tone}`}>
          <span>{settlement < 0 ? 'Empresa reembolsa' : 'Motorista devolve'}</span>
          <strong>{currency(Math.abs(settlement))}</strong>
        </div>
      </section>
      <SettlementBox trip={trip} port={port} />
      <section className="phase2-trip-record-section phase2-trip-full-financial">
        <h4>Informações detalhadas da viagem</h4>
        <div className="phase2-trip-financial-grid">
          <Group title="Diárias e pernoite registrados" rows={detail.rates} />
          <Group title="Alimentação" rows={detail.meals} />
          <Group title="Despesas e acerto" rows={detail.reconciliation} />
        </div>
        {detail.daily.length ? (
          <div className="phase2-trip-financial-daily">
            <h5>Refeições registradas por dia</h5>
            <div className="phase2-trip-financial-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Data</th>
                    <th>Café manhã</th>
                    <th>Almoço</th>
                    <th>Café tarde</th>
                    <th>Janta</th>
                    <th>Total</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.daily.map((row, index) => (
                    <tr key={index}>
                      <td>{row.date}</td>
                      {row.values.map((value, column) => (
                        <td key={column}>{currency(value)}</td>
                      ))}
                      <td>
                        <strong>{currency(row.total)}</strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}
      </section>
      {obs ? (
        <section className="phase2-trip-record-section phase2-trip-record-obs">
          <h4>Observações</h4>
          <p>{obs}</p>
        </section>
      ) : null}
    </section>
  );
}
