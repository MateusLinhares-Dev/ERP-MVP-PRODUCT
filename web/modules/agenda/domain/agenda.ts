export type Raw = Record<string, unknown>;
export type Kind = 'Fornecedor' | 'Cliente';
export type Group = 'espera' | 'feito' | 'cancelado';

export const isRaw = (value: unknown): value is Raw =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const text = (value: unknown): string => (value == null ? '' : String(value));

export interface Situation {
  name: string;
  group: Group;
  icon: string;
  background: string;
  color: string;
  block: string;
}

export const STATUSES = ['Agendado', 'Confirmado', 'Chegou', 'Concluído', 'Cancelado'] as const;

const SCHEDULED: Omit<Situation, 'name'> = {
  group: 'espera',
  icon: '🕐',
  background: '#fff3cd',
  color: '#8a6d00',
  block: '#69f0ae',
};

const SITUATIONS: Record<string, Omit<Situation, 'name'>> = {
  Agendado: SCHEDULED,
  Confirmado: { group: 'espera', icon: '☑', background: '#e3f2fd', color: '#0d47a1', block: '#80d8ff' },
  Chegou: { group: 'feito', icon: '✅', background: '#c8e6c9', color: '#1b5e20', block: '#a5d6a7' },
  Concluído: { group: 'feito', icon: '✔', background: '#c8e6c9', color: '#1b5e20', block: '#a5d6a7' },
  Cancelado: { group: 'cancelado', icon: '✖', background: '#eee', color: '#777', block: '#e0e0e0' },
};

export function situation(status: unknown): Situation {
  const name = text(status) || 'Agendado';
  return { name, ...(SITUATIONS[name] ?? SCHEDULED) };
}

export interface Appointment {
  id: string;
  date: string;
  time: string;
  kind: Kind;
  name: string;
  material: string;
  obs: string;
  status: string;
  service: string;
  payment: string;
  createdBy: string;
  whats: string;
  updated: number;
}

export interface NewAppointment {
  data: string;
  hora: string;
  tipo: Kind;
  nome: string;
  material: string;
  obs: string;
  status: string;
  servico: string;
  formaPagamento: string;
}

const kindOf = (value: unknown): Kind => (text(value) === 'Cliente' ? 'Cliente' : 'Fornecedor');

export function appointments(raw: unknown): Appointment[] {
  const rows = Array.isArray(raw) ? raw : isRaw(raw) ? Object.values(raw) : [];
  return rows.filter(isRaw).flatMap((row) => {
    const id = text(row.id);
    if (!id) return [];
    return [
      {
        id,
        date: text(row.data),
        time: text(row.hora),
        kind: kindOf(row.tipo),
        name: text(row.nome),
        material: text(row.material),
        obs: text(row.obs),
        status: text(row.status) || 'Agendado',
        service: text(row.servico),
        payment: text(row.formaPagamento),
        createdBy: text(row.criadoPor),
        whats: text(row.whats),
        updated: Number(row._upd) || 0,
      },
    ];
  });
}

const pad = (n: number): string => String(n).padStart(2, '0');

export const isoDay = (date: Date): string =>
  date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());

export function brDate(iso: string): string {
  if (!iso) return '?';
  const parts = iso.split('-');
  return parts.length === 3 ? parts[2] + '/' + parts[1] + '/' + parts[0] : iso;
}

function parts(iso: string): [number, number, number] {
  const [y, m, d] = iso.split('-').map(Number);
  return [y || 1970, m || 1, d || 1];
}

export function addDays(iso: string, days: number): string {
  const [y, m, d] = parts(iso);
  return isoDay(new Date(y, m - 1, d + days));
}

export function repeatDates(start: string, everyDays: number, months: number): string[] {
  const dates = [start];
  if (!(everyDays > 0)) return dates;
  const [y, m, d] = parts(start);
  const end = new Date(y, m - 1 + (months > 0 ? months : 3), d, 23, 59, 59);
  for (let k = 1; k <= 500; k++) {
    const next = new Date(y, m - 1, d + everyDays * k);
    if (next > end) break;
    dates.push(isoDay(next));
  }
  return dates;
}

const byTime = (a: Appointment, b: Appointment): number =>
  (a.date + ' ' + a.time).localeCompare(b.date + ' ' + b.time);

export const dayItems = (items: Appointment[], day: string): Appointment[] =>
  items.filter((item) => item.date === day).sort(byTime);

export function counts(items: Appointment[], today: string, day: string) {
  const ofDay = items.filter((item) => item.date === day);
  return {
    today: items.filter((item) => item.date === today).length,
    waiting: ofDay.filter((item) => situation(item.status).group === 'espera').length,
    arrived: ofDay.filter((item) => situation(item.status).group === 'feito').length,
  };
}

export const SLOT_COUNT = 26;

export interface Slot {
  label: string;
  items: Appointment[];
}

export function timeline(items: Appointment[], day: string) {
  const untimed: Appointment[] = [];
  const slots: Slot[] = Array.from({ length: SLOT_COUNT }, (_, i) => {
    const minutes = 360 + i * 30;
    return { label: pad(Math.floor(minutes / 60)) + ':' + pad(minutes % 60), items: [] };
  });
  for (const item of dayItems(items, day)) {
    const match = /^(\d{1,2}):(\d{2})/.exec(item.time);
    if (!match) {
      untimed.push(item);
      continue;
    }
    const index = Math.floor((Number(match[1]) * 60 + Number(match[2]) - 360) / 30);
    slots[Math.min(SLOT_COUNT - 1, Math.max(0, index))]?.items.push(item);
  }
  return { untimed, slots, first: slots.findIndex((slot) => slot.items.length > 0) };
}

export function weekDays(day: string): string[] {
  const [y, m, d] = parts(day);
  const base = new Date(y, m - 1, d);
  return Array.from({ length: 7 }, (_, i) => isoDay(new Date(y, m - 1, d - base.getDay() + i)));
}

export const WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
export const MONTHS = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

export interface CalendarCell {
  iso: string;
  day: number;
  items: Appointment[];
}

export function calendar(year: number, month: number, items: Appointment[]) {
  const offset = new Date(year, month, 1).getDay();
  const total = new Date(year, month + 1, 0).getDate();
  const cells: CalendarCell[] = Array.from({ length: total }, (_, i) => {
    const iso = year + '-' + pad(month + 1) + '-' + pad(i + 1);
    return { iso, day: i + 1, items: dayItems(items, iso) };
  });
  return { offset, cells };
}

export function blockLabel(item: Appointment): string {
  const s = situation(item.status);
  return (
    (s.name === 'Agendado' ? '' : s.icon + ' ') +
    (item.time ? item.time + ' · ' : '') +
    item.name +
    (item.material ? ' — ' + item.material : '')
  );
}

export const norm = (value: unknown): string =>
  text(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();

export function activeParty(row: unknown): row is Raw {
  if (!isRaw(row) || !text(row.nome).trim()) return false;
  if (row.ativo === false || row.inativo === true) return false;
  return !['inativo', 'excluido', 'desativado'].includes(norm(row.status));
}

export function partyNames(lists: unknown[][]): string[] {
  const unique = new Map<string, string>();
  for (const list of lists)
    for (const row of list) {
      if (!activeParty(row)) continue;
      const name = text(row.nome).trim();
      const key = norm(name);
      if (key && !unique.has(key)) unique.set(key, name);
    }
  return [...unique.values()].sort((a, b) => a.localeCompare(b, 'pt-BR', { sensitivity: 'base' }));
}

export function nameMatches(names: string[], query: string, limit = 120): string[] {
  const term = norm(query);
  if (!term) return names.slice(0, limit);
  return names
    .filter((name) => norm(name).includes(term))
    .sort((a, b) => Number(norm(b) === term) - Number(norm(a) === term))
    .slice(0, limit);
}

export function withoutDeleted(rows: unknown[], deleted: Iterable<string>): unknown[] {
  const gone = new Set(deleted);
  if (!gone.size) return rows;
  return rows.filter((row) => !isRaw(row) || !(gone.has(text(row.cod)) || gone.has(text(row.id))));
}

export const digits = (value: unknown): string => text(value).replace(/\D/g, '');

const partyPhone = (row: Raw): string =>
  digits(row.wpp || row.whatsapp || row.tel || row.telefone || row.celular);

export function phoneFor(
  name: string,
  kind: Kind,
  suppliers: unknown[],
  customers: unknown[],
  items: Appointment[],
): string {
  const key = norm(name);
  if (!key) return '';
  const pick = (list: unknown[]): string => {
    for (const row of list) {
      if (!isRaw(row) || norm(row.nome) !== key) continue;
      const phone = partyPhone(row);
      if (phone.length >= 10) return phone;
    }
    return '';
  };
  for (const list of kind === 'Cliente' ? [customers, suppliers] : [suppliers, customers]) {
    const phone = pick(list);
    if (phone) return phone;
  }
  let saved = '';
  let when = -1;
  for (const item of items) {
    const phone = digits(item.whats);
    if (phone.length >= 10 && norm(item.name) === key && item.updated >= when) {
      saved = phone;
      when = item.updated;
    }
  }
  return saved;
}

export const whatsappNumber = (phone: string): string =>
  phone.length === 10 || phone.length === 11 ? '55' + phone : phone;

export function whatsappMessage(item: Appointment): string {
  return (
    `Oi ${item.name}, tudo bem?\n` +
    `Este é um lembrete para o seu atendimento, dia ${brDate(item.date)} às ${item.time || '—'}.\n` +
    `Serviço: ${item.service || item.material || '—'}\n` +
    'PODENDO HAVER ATRASOS DEVIDO A DEMANDA.\nObrigada    🤝'
  );
}

export const PAYMENTS = ['PIX', 'Dinheiro', 'Cheque', 'Transferência', 'A prazo', 'Outro'];

export interface Service {
  id: string;
  name: string;
}

export const FIRST_SERVICE = 'ENTREGA DE MATERIAL';

export const DEFAULT_SERVICES: Service[] = [
  { id: 'base_entrega', name: 'ENTREGA DE MATERIAL' },
  { id: 'base_retirada', name: 'RETIRADA DE MATERIAL' },
  { id: 'base_coleta', name: 'COLETA DE MATERIAL' },
  { id: 'base_atendimento', name: 'ATENDIMENTO' },
];

export function servicesFrom(data: unknown): Service[] {
  const list = isRaw(data) ? (Array.isArray(data.services) ? data.services : data.items) : null;
  if (
    !Array.isArray(list) ||
    !list.every((row) => isRaw(row) && typeof row.id === 'string' && typeof row.name === 'string')
  )
    throw new Error('A API retornou uma lista de serviços inválida. Atualize a tela e tente novamente.');
  return list.map((row) => ({ id: text((row as Raw).id), name: text((row as Raw).name) }));
}

export function newAppointments(form: {
  date: string;
  time: string;
  kind: Kind;
  name: string;
  material: string;
  obs: string;
  status: string;
  service: string;
  payment: string;
  everyDays: number;
  months: number;
}): NewAppointment[] {
  return repeatDates(form.date, form.everyDays, form.months).map((data) => ({
    data,
    hora: form.time,
    tipo: form.kind,
    nome: form.name.trim(),
    material: form.material.trim(),
    obs: form.obs.trim(),
    status: (STATUSES as readonly string[]).includes(form.status) ? form.status : 'Agendado',
    servico: form.service || form.material.trim(),
    formaPagamento: form.payment,
  }));
}
