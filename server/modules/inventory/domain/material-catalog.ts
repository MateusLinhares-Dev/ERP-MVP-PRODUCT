import { nameKey } from '../../../shared/domain/fold.js';

const names = (value: unknown): string[] =>
  (Array.isArray(value) ? value : value && typeof value === 'object' ? Object.values(value) : [])
    .map((name) => String(name ?? '').trim())
    .filter(Boolean);

export function catalogNames(materials: unknown, stock: unknown, deleted: unknown): string[] {
  const gone = new Set(names(deleted).map(nameKey));
  const stocked = stock && typeof stock === 'object' && !Array.isArray(stock) ? Object.keys(stock) : [];
  return [...names(materials), ...stocked].filter((name) => name.trim() && !gone.has(nameKey(name)));
}

export function materialIndex(catalog: readonly unknown[]): Map<string, string> {
  const known = new Map<string, string>();
  for (const name of catalog) {
    const clean = String(name ?? '')
      .trim()
      .replace(/\s+/g, ' ');
    if (clean && !known.has(nameKey(clean))) known.set(nameKey(clean), clean);
  }
  return known;
}
