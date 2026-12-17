import { formatAmount } from '../../../shared/domain/money.js';
import { foldAccents } from '../../../shared/domain/text.js';

export type Raw = Record<string, unknown>;
export type SettlementStatus = 'none' | 'pending' | 'settled';
export type StatusFilter = '' | 'pending' | 'settled';

export interface CostParts {
  diarias: number;
  alimentacao: number;
  combustivel: number;
  extras: number;
  total: number;
}

export interface TripFilters {
  driver: string;
  month: string;
  query: string;
  status: StatusFilter;
}

export interface TripEntry {
  trip: Raw;
  index: number;
  ref: string;
}

export interface DriverOption {
  value: string;
  label: string;
}

export interface DailyMeals {
  date: string;
  values: number[];
  total: number;
}

export interface FinancialDetail {
  rates: [string, string][];
  meals: [string, string][];
  reconciliation: [string, string][];
  daily: DailyMeals[];
}

export interface SettlementRecord {
  date: string;
  by: string;
  amount: number;
  changed: boolean;
}

export const isRaw = (value: unknown): value is Raw =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const text = (value: unknown): string => (value == null ? '' : String(value));
const num = (value: unknown): number => Number(value || 0);

export const records = (value: unknown): Raw[] =>
  (Array.isArray(value) ? value : isRaw(value) ? Object.values(value) : []).filter(isRaw);

export const money = (value: unknown): string => formatAmount(value);
export const currency = (value: unknown): string => 'R$ ' + money(value);

export const costValue = (value: unknown): number => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

export const tripDate = (value: unknown): string =>
  /^\d{4}-\d{2}-\d{2}$/.test(text(value)) ? text(value).split('-').reverse().join('/') : '—';

export const isoToBr = (value: unknown): string => {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(text(value));
  return match ? `${match[3]}/${match[2]}/${match[1]}` : text(value);
};

export function costParts(trip: Raw): CostParts {
  const diarias = costValue(
    trip.totalDiarias !== undefined
      ? trip.totalDiarias
      : trip.total !== undefined
        ? trip.total
        : (num(trip.diaria) + num(trip.pernoite)) * Number(trip.numDiarias || 1),
  );
  const alimentacao = costValue(
    trip.totalRefeicoes !== undefined
      ? trip.totalRefeicoes
      : num(trip.cafeManha) + num(trip.almoco) + num(trip.cafeTarde) + num(trip.janta),
  );
  const combustivel = costValue(trip.combustivel);
  const extras = costValue(trip.gastosExtras);
  return { diarias, alimentacao, combustivel, extras, total: diarias + alimentacao + combustivel + extras };
}

export const advanceOf = (trip: Raw): number => costValue(trip.dinheiroAlim);

export function settlementOf(trip: Raw, parts: CostParts = costParts(trip)): number {
  const stored = trip.acertoDevolucao;
  if (stored != null && stored !== '' && Number.isFinite(Number(stored))) return Number(stored);
  return advanceOf(trip) - (parts.alimentacao + parts.extras);
}

export const isSettled = (trip: Raw): boolean => trip.acertoQuitado === true;

export function settlementStatus(trip: Raw): SettlementStatus {
  if (isSettled(trip)) return 'settled';
  return Math.abs(settlementOf(trip)) < 0.005 ? 'none' : 'pending';
}

export function settlementRecord(trip: Raw): SettlementRecord | null {
  if (!isSettled(trip)) return null;
  const amount = Number(trip.acertoQuitadoValor);
  const settled = Number.isFinite(amount) ? amount : settlementOf(trip);
  return {
    date: isoToBr(trip.acertoQuitadoEm),
    by: text(trip.acertoQuitadoPor),
    amount: settled,
    changed: Math.abs(settled - settlementOf(trip)) >= 0.005,
  };
}

export const tripRef = (trip: Raw, index: number): string =>
  trip.id ? `id:${text(trip.id)}` : `index:${index}`;

export function resolveTrip(trips: readonly unknown[], ref: string): { trip: Raw; index: number } | null {
  if (ref.startsWith('id:')) {
    const index = trips.findIndex((trip) => isRaw(trip) && text(trip.id) === ref.slice(3));
    const trip = trips[index];
    return isRaw(trip) ? { trip, index } : null;
  }
  if (ref.startsWith('index:')) {
    const index = Number(ref.slice(6));
    const trip = Number.isInteger(index) && index >= 0 ? trips[index] : undefined;
    return isRaw(trip) ? { trip, index } : null;
  }
  return null;
}

const searchText = (trip: Raw): string =>
  [trip.id, trip.motorista, trip.destino, tripDate(trip.data), tripDate(trip.volta)]
    .map((part) => (part == null ? '' : String(part)))
    .join(' ');

export function filterTrips(trips: readonly unknown[], filters: TripFilters): TripEntry[] {
  const query = foldAccents(filters.query).trim();
  return trips
    .flatMap((trip, index) => (isRaw(trip) ? [{ trip, index, ref: tripRef(trip, index) }] : []))
    .filter(
      ({ trip }) =>
        (!filters.driver || trip.motorista === filters.driver) &&
        (!filters.month || text(trip.data).startsWith(filters.month)) &&
        (!query || foldAccents(searchText(trip)).trim().includes(query)) &&
        (!filters.status || settlementStatus(trip) === filters.status),
    )
    .sort((a, b) => text(b.trip.data).localeCompare(text(a.trip.data)) || b.index - a.index);
}

export const pendingCount = (trips: readonly unknown[]): number =>
  trips.filter((trip) => isRaw(trip) && settlementStatus(trip) === 'pending').length;

const activeEmployee = (employee: Raw): boolean =>
  !['inativo', 'demitido', 'desligado', 'rescindido'].includes(
    foldAccents(employee.status || 'ativo').trim(),
  ) && employee.ativo !== false;

export function driverOptions(employees: readonly Raw[], trips: readonly Raw[]): DriverOption[] {
  const active = employees
    .filter(activeEmployee)
    .sort((a, b) => text(a.nome).localeCompare(text(b.nome), 'pt-BR'));
  const out: DriverOption[] = active.map((employee) => ({
    value: text(employee.nome || employee.mat),
    label: `${text(employee.nome)} ${employee.mat ? '(' + text(employee.mat) + ')' : ''}`.trim(),
  }));
  const names = [...new Set(trips.map((trip) => text(trip.motorista)).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, 'pt-BR'),
  );
  for (const name of names)
    if (!out.some((option) => option.value === name))
      out.push({ value: name, label: `${name} (viagens antigas)` });
  return out;
}

export function financialDetail(
  trip: Raw,
  parts: CostParts,
  advance: number,
  settlement: number,
  mealLimit: unknown,
): FinancialDetail {
  const days = Math.max(1, Number(trip.numDiarias) || 1);
  const limit = costValue(mealLimit);
  const dailyMeal = parts.alimentacao / days;
  const limitStatus = limit
    ? dailyMeal <= limit
      ? 'Dentro do limite'
      : `Excedeu R$ ${money((dailyMeal - limit) * days)}`
    : 'Não configurado';
  const rate = Number(trip.vlrDia) || num(trip.diaria) + num(trip.pernoite);
  const daily = Array.isArray(trip.refeicoesPorDia)
    ? (trip.refeicoesPorDia as unknown[]).filter(isRaw).map((row) => {
        const values = [row.cafeManha, row.almoco, row.cafeTarde, row.janta].map(costValue);
        return { date: tripDate(row.data), values, total: values.reduce((sum, value) => sum + value, 0) };
      })
    : [];
  return {
    rates: [
      ['Diária (valor/dia)', currency(trip.diaria || 0)],
      ['Pernoite (valor/dia)', currency(trip.pernoite || 0)],
      ['Valor total por dia', currency(rate)],
      ['Total de diárias pagas', currency(parts.diarias)],
    ],
    meals: [
      ['Café da manhã', currency(trip.cafeManha || 0)],
      ['Almoço', currency(trip.almoco || 0)],
      ['Café da tarde', currency(trip.cafeTarde || 0)],
      ['Janta', currency(trip.janta || 0)],
      ['Total alimentação', currency(parts.alimentacao)],
      ['Alimentação por dia', currency(dailyMeal)],
      ['Status do limite de alimentação', limitStatus],
    ],
    reconciliation: [
      ['Combustível', currency(parts.combustivel)],
      ['Gastos extras', currency(parts.extras)],
      ['Adiantamento entregue', currency(advance)],
      ['Troco de alimentação registrado', trip.trocoAlim == null ? '—' : currency(trip.trocoAlim)],
      [
        'Acerto financeiro',
        `${settlement < 0 ? 'Reembolsar' : 'Devolver'} ${currency(Math.abs(settlement))}`,
      ],
    ],
    daily,
  };
}
