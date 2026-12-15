import { fail } from '../../../shared/errors/app-error.js';

export interface StaffDirectoryMember {
  mat: string;
  nome: string;
  cargo: string;
  status: string;
  empresa: string;
  dataRescisao: string;
  ativo: boolean;
}

type Raw = Record<string, unknown>;

const MAX_EMPLOYEES = 5000;
const text = (value: unknown, max: number): string =>
  String(value ?? '')
    .trim()
    .slice(0, max);

function listOf(raw: unknown): Raw[] {
  const items: unknown[] = Array.isArray(raw)
    ? raw
    : Object.values(raw && typeof raw === 'object' ? raw : {});
  if (items.length > MAX_EMPLOYEES)
    fail(413, 'STAFF_TOO_LARGE', 'Cadastro de funcionários excede o limite de consulta.');
  return items.filter((item): item is Raw => Boolean(item) && typeof item === 'object');
}

function removedAt(raw: unknown): Map<string, number> {
  const marks = new Map<string, number>();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return marks;
  for (const [key, value] of Object.entries(raw as Raw)) {
    const at = Number(value) || 0;
    if (key && at > 0) marks.set(key.toUpperCase(), at);
  }
  return marks;
}

export function staffDirectory(raw: unknown, deleted: unknown = null): StaffDirectoryMember[] {
  const marks = removedAt(deleted);
  const seen = new Set<string>();
  const members: StaffDirectoryMember[] = [];
  for (const item of listOf(raw)) {
    const mat = text(item.mat, 40);
    const nome = text(item.nome, 150);
    const key = mat.toUpperCase();
    if (!mat || !nome || seen.has(key)) continue;
    const removed = marks.get(key) ?? 0;
    if (removed > 0 && (Number(item._upd) || 0) <= removed) continue;
    seen.add(key);
    members.push({
      mat,
      nome,
      cargo: text(item.cargo, 120),
      status: text(item.status, 40) || 'Ativo',
      empresa: text(item.empresa, 120),
      dataRescisao: text(item.dataRescisao, 20),
      ativo: item.ativo !== false,
    });
  }
  return members.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
}
