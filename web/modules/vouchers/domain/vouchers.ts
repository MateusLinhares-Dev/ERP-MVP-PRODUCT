import { formatAmount } from '../../../shared/domain/money.js';
import { foldAccents } from '../../../shared/domain/text.js';

export type Raw = Record<string, unknown>;
export type Situation = 'ativos' | 'inativos' | 'todos';

export interface VoucherFilters {
  mes: string;
  ano: string;
  dia: string;
  situacao: Situation;
}

export interface VoucherKpis {
  month: string;
  monthLabel: string;
  monthTotal: number;
  monthCount: number;
  overall: number;
}

export type SignatureState = 'signed' | 'paper' | 'pending';

export const isRaw = (value: unknown): value is Raw =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const text = (value: unknown): string => (value == null ? '' : String(value));

export const records = (value: unknown): Raw[] =>
  (Array.isArray(value) ? value : isRaw(value) ? Object.values(value) : []).filter(isRaw);

export function brDate(value: unknown): string {
  const s = String(value ?? '').trim();
  if (!s) return '';
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[T\s].*)?$/.exec(s);
  return iso ? `${iso[3]}/${iso[2]}/${iso[1]}` : s;
}

export const money = (value: unknown): string => formatAmount(value);

export function validAmount(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 && n <= 10000000 ? Math.round(n * 100) / 100 : 0;
}

export function voucherMonth(voucher: Raw): string {
  const date = String(voucher.data ?? '').trim();
  let match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(date);
  if (match) return `${match[3]}-${match[2]}`;
  match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (match) return `${match[1]}-${match[2]}`;
  return '';
}

export function employeeActive(employee: Raw | undefined): boolean {
  if (!employee || employee.ativo === false || Boolean(employee.dataRescisao)) return false;
  const status = foldAccents(employee.status || 'Ativo').trim();
  return !['inativo', 'demitido', 'desligado', 'rescindido'].includes(status);
}

export const situationOf = (value: unknown): Situation =>
  value === 'inativos' || value === 'todos' ? value : 'ativos';

const situationMatches = (employee: Raw, situation: Situation): boolean =>
  situation === 'todos' || (situation === 'inativos' ? !employeeActive(employee) : employeeActive(employee));

export const employeeOf = (employees: readonly Raw[], voucher: Raw): Raw | undefined =>
  employees.find((employee) => employee.mat === voucher.mat);

export function periodVouchers(
  vouchers: readonly Raw[],
  employees: readonly Raw[],
  filters: VoucherFilters,
): Raw[] {
  return vouchers.filter((voucher) => {
    const month = voucherMonth(voucher);
    if (filters.mes && month !== filters.mes) return false;
    if (filters.ano && month.slice(0, 4) !== filters.ano) return false;
    if (filters.dia) {
      const date = text(voucher.data);
      const iso = date.includes('/') ? date.split('/').reverse().join('-') : date;
      if (iso !== filters.dia) return false;
    }
    const employee = employeeOf(employees, voucher);
    return employee ? situationMatches(employee, filters.situacao) : filters.situacao !== 'ativos';
  });
}

const searchKey = (value: unknown): string => foldAccents(value).trim();

export function voucherSearchText(voucher: Raw, employees: readonly Raw[]): string {
  const employee = employeeOf(employees, voucher);
  return [voucher.mat, employee?.nome, voucher.data, voucher.mes, voucher.obs, voucher.forma]
    .map((part) => (part == null ? '' : String(part)))
    .join(' ');
}

export function searchVouchers(vouchers: readonly Raw[], employees: readonly Raw[], query: string): Raw[] {
  const key = searchKey(query);
  if (!key) return vouchers.slice();
  return vouchers.filter((voucher) => searchKey(voucherSearchText(voucher, employees)).includes(key));
}

export function filterVouchers(
  vouchers: readonly Raw[],
  employees: readonly Raw[],
  filters: VoucherFilters,
  query: string,
): Raw[] {
  return searchVouchers(periodVouchers(vouchers, employees, filters), employees, query);
}

function dateTime(value: unknown): number {
  const parts = text(value).split('/');
  if (parts.length === 3) return new Date(Number(parts[2]), Number(parts[1]) - 1, Number(parts[0])).getTime();
  return Date.parse(text(value)) || 0;
}

export function sortVouchers(vouchers: readonly Raw[]): Raw[] {
  return vouchers
    .slice()
    .sort(
      (a, b) =>
        (Date.parse(text(b.criadoEm)) || 0) - (Date.parse(text(a.criadoEm)) || 0) ||
        dateTime(b.data) - dateTime(a.data) ||
        text(b.id).localeCompare(text(a.id)),
    );
}

export function currentMonth(now: Date): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export function voucherKpis(vouchers: readonly Raw[], monthFilter: string, now: Date): VoucherKpis {
  const month = monthFilter || currentMonth(now);
  const inMonth = vouchers.filter((voucher) => voucherMonth(voucher) === month);
  const [year, monthNumber] = month.split('-');
  return {
    month,
    monthLabel: new Date(Number(year), Number(monthNumber) - 1, 1).toLocaleDateString('pt-BR', {
      month: 'long',
      year: 'numeric',
    }),
    monthTotal: inMonth.reduce((sum, voucher) => sum + validAmount(voucher.valor), 0),
    monthCount: inMonth.length,
    overall: vouchers.reduce((sum, voucher) => sum + validAmount(voucher.valor), 0),
  };
}

export const paymentDay = (value: unknown): number => Math.max(1, Math.min(31, Number(value) || 20));

export const paperSigned = (voucher: Raw): boolean => voucher.assinadoPapel === true;

export function signatureState(voucher: Raw): SignatureState {
  if (voucher.assinatura) return 'signed';
  return paperSigned(voucher) ? 'paper' : 'pending';
}

export function selectionState(
  visible: readonly Raw[],
  selected: ReadonlySet<string>,
): { checked: boolean; indeterminate: boolean; marked: number } {
  const marked = visible.filter((voucher) => selected.has(text(voucher.id))).length;
  return {
    checked: visible.length > 0 && marked === visible.length,
    indeterminate: marked > 0 && marked < visible.length,
    marked,
  };
}
