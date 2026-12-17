import { useState } from 'react';
import {
  costParts,
  currency,
  driverOptions,
  filterTrips,
  pendingCount,
  resolveTrip,
  settlementOf,
  settlementRecord,
  settlementStatus,
  tripDate,
} from '../domain/trips.js';
import type { Raw, StatusFilter, TripEntry } from '../domain/trips.js';
import { TripRecord } from './TripRecord.js';

export interface TripListPort {
  open(ref: string): void;
  back(): void;
  newTrip(): void;
  edit(id: string): void;
  remove(id: string): void;
  settle(id: string): void;
  undoSettle(id: string): void;
  print(trip: Raw): void;
}

const text = (value: unknown): string => (value == null ? '' : String(value));

function SettlementCell({ trip }: { trip: Raw }) {
  const settlement = settlementOf(trip);
  const status = settlementStatus(trip);
  const record = settlementRecord(trip);
  return (
    <div className={`phase2-trip-list-settlement ${settlement < 0 ? 'is-negative' : 'is-positive'}`}>
      <small>{settlement < 0 ? 'Reembolsar' : 'Devolver'}</small>
      <strong>{currency(Math.abs(settlement))}</strong>
      {status === 'settled' ? (
        <span className={`erp-trip-tag is-settled${record?.changed ? ' is-changed' : ''}`}>
          ✅ Baixa {record?.date || ''}
          {record?.changed ? ' · valor mudou' : ''}
        </span>
      ) : status === 'pending' ? (
        <span className="erp-trip-tag is-pending">⏳ Pendente</span>
      ) : (
        <span className="erp-trip-tag is-none">Nada a acertar</span>
      )}
    </div>
  );
}

function TripRow({ entry, port }: { entry: TripEntry; port: TripListPort }) {
  const { trip, index, ref } = entry;
  const id = text(trip.id);
  const driver = text(trip.motorista) || 'motorista';
  const status = settlementStatus(trip);
  return (
    <article className="phase2-trip-list-row" data-trip-id={id} data-trip-index={index}>
      <div className="phase2-trip-list-person">
        <strong>{text(trip.motorista) || 'Motorista não informado'}</strong>
        <small>{id || `Registro ${index + 1}`}</small>
      </div>
      <div className="phase2-trip-list-dates">
        <span>{tripDate(trip.data)}</span>
        <small>
          até {tripDate(trip.volta)} · {Number(trip.numDiarias) || 1} dia(s)
        </small>
      </div>
      <div className="phase2-trip-list-destination">{text(trip.destino) || 'Não informado'}</div>
      <div className="phase2-trip-list-money">
        <strong>{currency(costParts(trip).total)}</strong>
      </div>
      <SettlementCell trip={trip} />
      <div className="phase2-trip-list-action">
        <button
          type="button"
          aria-label={`Ver detalhes da viagem de ${driver}`}
          onClick={() => port.open(ref)}
        >
          Visualizar
        </button>
        {id && status === 'pending' ? (
          <button
            type="button"
            className="erp-trip-settle"
            aria-label={`Dar baixa no acerto da viagem de ${driver}`}
            title="O motorista acertou: dar baixa"
            onClick={() => port.settle(id)}
          >
            ✔ Dar baixa
          </button>
        ) : null}
        {id && status === 'settled' ? (
          <button
            type="button"
            className="erp-trip-undo"
            aria-label={`Desfazer a baixa da viagem de ${driver}`}
            title="Voltar o acerto para pendente"
            onClick={() => port.undoSettle(id)}
          >
            ↩ Desfazer
          </button>
        ) : null}
        {id ? (
          <button
            type="button"
            className="phase2-trip-delete"
            aria-label={`Excluir viagem de ${driver}`}
            title="Excluir viagem"
            onClick={() => port.remove(id)}
          >
            Excluir
          </button>
        ) : null}
      </div>
    </article>
  );
}

export function TripList({
  trips,
  employees,
  mealLimit,
  selected,
  port,
}: {
  trips: readonly unknown[];
  employees: readonly Raw[];
  mealLimit: unknown;
  selected: string;
  port: TripListPort;
}) {
  const [driver, setDriver] = useState('');
  const [month, setMonth] = useState('');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<StatusFilter>('');
  const records = trips.filter((trip): trip is Raw => Boolean(trip) && typeof trip === 'object');
  const options = driverOptions(employees, records);
  const shown = filterTrips(trips, { driver, month, query, status });
  const detail = selected ? resolveTrip(trips, selected) : null;
  const pending = pendingCount(trips);
  return (
    <section id="phase2-trip-history-cards" className="phase2-trip-archive erp-trip-list">
      <div className="phase2-trip-archive-list" hidden={Boolean(detail)}>
        <div className="phase2-trip-archive-toolbar">
          <div>
            <h3>Viagens registradas</h3>
            <small id="phase2-trip-archive-count">
              {shown.length} {shown.length === 1 ? 'viagem encontrada' : 'viagens encontradas'}
              {pending ? ` · ${pending} ${pending === 1 ? 'acerto pendente' : 'acertos pendentes'}` : ''}
            </small>
          </div>
          <div className="phase2-trip-archive-controls">
            <label className="phase2-trip-filter-field">
              <span>Motorista</span>
              <select
                id="vg-fil-motorista"
                value={driver}
                onChange={(event) => setDriver(event.target.value)}
              >
                <option value="">— Todos —</option>
                {options.map((option, index) => (
                  <option key={`${option.value}-${index}`} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="phase2-trip-filter-field">
              <span>Mês</span>
              <input
                id="vg-fil-mes-viagem"
                type="month"
                value={month}
                onChange={(event) => setMonth(event.target.value)}
              />
            </label>
            <label className="phase2-trip-filter-field">
              <span>Acerto</span>
              <select
                id="vg-fil-acerto-viagem"
                value={status}
                onChange={(event) => setStatus(event.target.value as StatusFilter)}
              >
                <option value="">Todos</option>
                <option value="pending">Pendentes</option>
                <option value="settled">Com baixa</option>
              </select>
            </label>
            <label className="phase2-trip-search-label">
              <span className="phase2-sr-only">Buscar viagens</span>
              <input
                type="search"
                id="phase2-trip-archive-search"
                placeholder="Buscar motorista ou destino"
                autoComplete="off"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
            <button type="button" className="phase2-trip-archive-new" onClick={() => port.newTrip()}>
              Nova viagem
            </button>
          </div>
        </div>
        <div id="phase2-trip-archive-results" className="phase2-trip-archive-results">
          {shown.length ? (
            <>
              <div className="phase2-trip-list-head" aria-hidden="true">
                <span>Motorista</span>
                <span>Período</span>
                <span>Destino</span>
                <span>Despesas</span>
                <span>Acerto</span>
                <span>Ações</span>
              </div>
              {shown.map((entry) => (
                <TripRow key={entry.ref} entry={entry} port={port} />
              ))}
            </>
          ) : (
            <div className="phase2-trip-empty">
              <strong>Nenhuma viagem encontrada.</strong>
              <span>Altere os filtros ou registre uma nova viagem.</span>
            </div>
          )}
        </div>
      </div>
      {detail ? (
        <TripRecord trip={detail.trip} mealLimit={mealLimit} port={port} onBack={() => port.back()} />
      ) : null}
    </section>
  );
}
