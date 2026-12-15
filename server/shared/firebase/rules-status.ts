import { createHash } from 'node:crypto';
import type { Database } from 'firebase-admin/database';
import { EXPECTED_RULES_SHA256 } from './rules-fingerprint.js';

export interface RulesStatus {
  upToDate: boolean | null;
  checkedAt: number;
}

const CACHE_MS = 10 * 60 * 1000;
let cache: RulesStatus | null = null;

export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  if (value && typeof value === 'object')
    return (
      '{' +
      Object.keys(value)
        .sort()
        .map((key) => JSON.stringify(key) + ':' + canonicalJson((value as Record<string, unknown>)[key]))
        .join(',') +
      '}'
    );
  return JSON.stringify(value);
}

export const rulesFingerprint = (rules: unknown): string =>
  createHash('sha256').update(canonicalJson(rules)).digest('hex');

export async function deployedRulesStatus(
  db: Pick<Database, 'getRules'>,
  now: number = Date.now(),
  expected: string = EXPECTED_RULES_SHA256,
): Promise<RulesStatus> {
  if (cache && now - cache.checkedAt < CACHE_MS) return cache;
  let upToDate: boolean | null = null;
  try {
    upToDate = rulesFingerprint(JSON.parse(await db.getRules())) === expected;
  } catch {
    upToDate = null;
  }
  cache = { upToDate, checkedAt: now };
  return cache;
}

export function resetRulesStatusCache(): void {
  cache = null;
}
