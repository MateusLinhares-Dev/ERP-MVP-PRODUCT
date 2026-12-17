import type { Raw } from './order-print.js';
import { isRaw } from './order-print.js';

export interface PendingWeighing {
  key: string;
  ticket: string;
  date: string;
  supplier: string;
  materials: string;
  kg: number;
}

interface OrderItem {
  mat: string;
  quantidade: number;
}

const num = (value: unknown): number => Number(value || 0);

export function itemNet(item: Raw): number {
  return Number(item.pesoLiq != null ? item.pesoLiq : item.lq != null ? item.lq : num(item.quantidade)) || 0;
}

export function weighingItems(ticket: Raw): OrderItem[] {
  const items = Array.isArray(ticket.itens) ? ticket.itens : [];
  const bags = Array.isArray(ticket.bags) ? ticket.bags : [];
  const raw: Raw[] = items.length
    ? items.filter(isRaw)
    : bags.filter(isRaw).map((bag) => ({ mat: bag.mat, pesoLiq: num(bag.lq || bag.br) }));
  return raw
    .map((item) => ({
      mat: String(item.mat || item.matBase || item.material || '').trim(),
      quantidade: itemNet(item),
    }))
    .filter((item) => item.mat || item.quantidade > 0);
}

export function isPendingWeighing(ticket: Raw): boolean {
  return (
    Boolean(ticket._balFinalizado) &&
    ticket.status === 'Aguard. Preço' &&
    !ticket._balSessao &&
    !ticket._rodEntrada &&
    ticket.tipo !== 'venda'
  );
}

const dateOf = (value: unknown): string => {
  const raw = String(value || '');
  return raw.includes('-') ? raw.split('-').reverse().join('/') : String(value || '—');
};

export function pendingWeighings(tickets: Record<string, unknown>): PendingWeighing[] {
  return Object.entries(tickets)
    .filter((entry): entry is [string, Raw] => isRaw(entry[1]) && isPendingWeighing(entry[1]))
    .sort(
      ([ak, a], [bk, b]) =>
        String(b.data || '').localeCompare(String(a.data || '')) ||
        String(b.ticket || bk).localeCompare(String(a.ticket || ak)),
    )
    .map(([key, ticket]) => {
      const items = weighingItems(ticket);
      return {
        key,
        ticket: String(ticket.ticket || key),
        date: dateOf(ticket.data),
        supplier: String(ticket.fornecedor || ticket.fornecedorNome || ticket.forn || 'Fornecedor'),
        materials:
          items
            .map((item) => item.mat)
            .filter(Boolean)
            .join(', ') || 'Material não informado',
        kg: items.reduce((sum, item) => sum + item.quantidade, 0) || num(ticket.totalKg),
      };
    });
}
