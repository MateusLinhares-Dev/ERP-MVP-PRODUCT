import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import {
  filterVouchers,
  isRaw,
  money,
  paymentDay,
  periodVouchers,
  records,
  situationOf,
  voucherKpis,
} from '../modules/vouchers/domain/vouchers.js';
import type { Raw, VoucherFilters } from '../modules/vouchers/domain/vouchers.js';
import { VoucherList } from '../modules/vouchers/ui/VoucherList.js';
import type { VoucherListPort } from '../modules/vouchers/ui/VoucherList.js';

interface VoucherSnapshot {
  vouchers: unknown;
  employees: unknown;
  filters: unknown;
  selected: unknown;
  paymentDay: unknown;
}

interface LegacyVouchers {
  erpVoucherListBridge?: { snapshot(): VoucherSnapshot; toolbar?(): void };
  valeAlternarSelecao?: (id: string, marked: boolean) => unknown;
  valeMarcarTodos?: (marked: boolean) => unknown;
  valeAssinarPorId?: (id: string) => unknown;
  valeAssinadoPapelPorId?: (id: string) => unknown;
  valeDesfazerPapelPorId?: (id: string) => unknown;
  valeGerarReciboPorId?: (id: string) => unknown;
  editValePorId?: (id: string) => unknown;
  excluirValePorId?: (id: string) => unknown;
}

const LIST = 'vales-lista-app';
const legacy = (): LegacyVouchers => window as unknown as LegacyVouchers;
const encoded = (id: string): string => encodeURIComponent(id);

const port: VoucherListPort = {
  toggle: (id, marked) => void legacy().valeAlternarSelecao?.(id, marked),
  selectAll: (marked) => void legacy().valeMarcarTodos?.(marked),
  sign: (id) => void legacy().valeAssinarPorId?.(encoded(id)),
  paper: (id) => void legacy().valeAssinadoPapelPorId?.(encoded(id)),
  undoPaper: (id) => void legacy().valeDesfazerPapelPorId?.(encoded(id)),
  receipt: (id) => void legacy().valeGerarReciboPorId?.(encoded(id)),
  edit: (id) => void legacy().editValePorId?.(encoded(id)),
  remove: (id) => void legacy().excluirValePorId?.(encoded(id)),
};

function filtersOf(value: unknown): VoucherFilters {
  const raw = isRaw(value) ? value : {};
  const field = (key: string) => String(raw[key] ?? '').trim();
  return { mes: field('mes'), ano: field('ano'), dia: field('dia'), situacao: situationOf(raw.situacao) };
}

interface View {
  vouchers: Raw[];
  employees: Raw[];
  filters: VoucherFilters;
  selected: Set<string>;
  day: number;
}

function view(): View | null {
  const source = legacy().erpVoucherListBridge;
  if (!source) return null;
  const snapshot = source.snapshot();
  return {
    vouchers: records(snapshot.vouchers),
    employees: records(snapshot.employees),
    filters: filtersOf(snapshot.filters),
    selected: new Set(Array.isArray(snapshot.selected) ? snapshot.selected.map(String) : []),
    day: paymentDay(snapshot.paymentDay),
  };
}

export function installVoucherList(): void {
  let root: { host: Element; root: Root } | null = null;
  let query = '';

  function rootFor(): Root | null {
    const target = document.getElementById(LIST);
    if (!target) return null;
    if (root && root.host === target) return root.root;
    target.replaceChildren();
    root = { host: target, root: createRoot(target) };
    return root.root;
  }

  function filtered(): Raw[] {
    const current = view();
    return current ? filterVouchers(current.vouchers, current.employees, current.filters, query) : [];
  }

  const toolbar = () => legacy().erpVoucherListBridge?.toolbar?.();
  const onQuery = (next: string) => {
    if (next === query) return;
    query = next;
    toolbar();
  };

  function render(): void {
    const current = view();
    if (!current) return;
    const kpis = voucherKpis(current.vouchers, current.filters.mes, new Date());
    const set = (id: string, value: string) => {
      const element = document.getElementById(id);
      if (element) element.textContent = value;
    };
    set('vales-titulo', `💳 Controle de Vales – Pagamento Dia ${current.day}`);
    set('kpi-vales-mes', 'R$ ' + money(kpis.monthTotal));
    set('kpi-vales-mes-sub', `Dia ${current.day} · ${kpis.monthLabel}`);
    set('kpi-vales-aberto', String(kpis.monthCount));
    set('kpi-vales-total', 'R$ ' + money(kpis.overall));
    rootFor()?.render(
      <StrictMode>
        <VoucherList
          period={periodVouchers(current.vouchers, current.employees, current.filters)}
          employees={current.employees}
          selected={current.selected}
          port={port}
          onQuery={onQuery}
        />
      </StrictMode>,
    );
    toolbar();
  }

  Object.assign(window, { renderVales: render, erpVoucherListView: { filtered, query: () => query } });
  document.addEventListener('erp:ready', render);
  render();
}
