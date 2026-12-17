import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { records, resolveTrip } from '../modules/trips/domain/trips.js';
import { TripList } from '../modules/trips/ui/TripList.js';
import type { TripListPort } from '../modules/trips/ui/TripList.js';
import '../modules/trips/ui/trips.css';

interface TripSnapshot {
  trips: unknown;
  employees: unknown;
  mealLimit: unknown;
}

interface LegacyTrips {
  erpTripListBridge?: { snapshot(): TripSnapshot };
  editViagem?: (id: string) => unknown;
  excluirViagem?: (id: string) => unknown;
  viagemDarBaixa?: (id: string) => unknown;
  viagemDesfazerBaixa?: (id: string) => unknown;
  erpPrintTrip?: (trip: unknown) => unknown;
}

const LIST = 'viagens-lista-app';
const legacy = (): LegacyTrips => window as unknown as LegacyTrips;

export function installTripList(): void {
  let root: { host: Element; root: Root } | null = null;
  let selected = '';

  function rootFor(): Root | null {
    const target = document.getElementById(LIST);
    if (!target) return null;
    if (root && root.host === target) return root.root;
    target.replaceChildren();
    root = { host: target, root: createRoot(target) };
    return root.root;
  }

  const port: TripListPort = {
    open: (ref) => {
      selected = ref;
      render();
    },
    back: () => showList(),
    newTrip: () => document.getElementById('erp-tab-viagem_motorista-register-button')?.click(),
    edit: (id) => void legacy().editViagem?.(id),
    remove: (id) => void legacy().excluirViagem?.(id),
    settle: (id) => void legacy().viagemDarBaixa?.(id),
    undoSettle: (id) => void legacy().viagemDesfazerBaixa?.(id),
    print: (trip) => void legacy().erpPrintTrip?.(trip),
  };

  function render(): void {
    const source = legacy().erpTripListBridge;
    if (!source) return;
    const snapshot = source.snapshot();
    const trips = Array.isArray(snapshot.trips) ? (snapshot.trips as unknown[]) : records(snapshot.trips);
    if (selected && !resolveTrip(trips, selected)) selected = '';
    rootFor()?.render(
      <StrictMode>
        <TripList
          trips={trips}
          employees={records(snapshot.employees)}
          mealLimit={snapshot.mealLimit}
          selected={selected}
          port={port}
        />
      </StrictMode>,
    );
  }

  function showList(): void {
    selected = '';
    render();
  }

  Object.assign(window, { erpTripListView: { render, showList } });
  document.addEventListener('erp:ready', render);
  render();
}
