import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  canonicalJson,
  deployedRulesStatus,
  resetRulesStatusCache,
  rulesFingerprint,
} from '../server/shared/firebase/rules-status.ts';
import { EXPECTED_RULES_SHA256 } from '../server/shared/firebase/rules-fingerprint.ts';

const rules = JSON.parse(readFileSync(new URL('../database.rules.json', import.meta.url), 'utf8'));
const sync = readFileSync(new URL('../public/legacy/firebase-sync.js', import.meta.url), 'utf8');
const generator = readFileSync(new URL('../scripts/generate-granular-database-rules.mjs', import.meta.url), 'utf8');

test('impressão das regras esperadas confere com database.rules.json (rode npm run generate:rules:candidate ao mudar regras)', () => {
  assert.equal(rulesFingerprint(rules), EXPECTED_RULES_SHA256);
  assert.match(generator, /rules-fingerprint\.ts/);
});

test('a impressão não depende da ordem das chaves nem da formatação', () => {
  assert.equal(canonicalJson({ b: 1, a: [2, { d: 'x', c: null }] }), '{"a":[2,{"c":null,"d":"x"}],"b":1}');
  const reordered = JSON.parse(JSON.stringify(rules, Object.keys(rules).reverse()));
  assert.equal(rulesFingerprint(JSON.parse(JSON.stringify(rules, null, 4))), EXPECTED_RULES_SHA256);
  assert.equal(rulesFingerprint({ ...reordered, ...rules }), EXPECTED_RULES_SHA256);
});

test('regras no ar: em dia, desatualizadas ou ilegíveis, com resultado guardado por 10 minutos', async () => {
  let reads = 0;
  const db = (text) => ({
    getRules: async () => {
      reads++;
      return text;
    },
  });
  resetRulesStatusCache();
  assert.deepEqual(await deployedRulesStatus(db(JSON.stringify(rules, null, 2)), 1000), { upToDate: true, checkedAt: 1000 });
  assert.deepEqual(await deployedRulesStatus(db('{}'), 1000 + 60000), { upToDate: true, checkedAt: 1000 });
  assert.equal(reads, 1);
  const older = structuredClone(rules);
  older.rules.erp.epi['.read'] = 'auth != null && auth.token.erpAccess == true && (auth.token.canHR == true)';
  assert.deepEqual(await deployedRulesStatus(db(JSON.stringify(older)), 1000 + 601000), { upToDate: false, checkedAt: 602000 });
  resetRulesStatusCache();
  assert.deepEqual(await deployedRulesStatus(db('// comentário\n{'), 5), { upToDate: null, checkedAt: 5 });
  resetRulesStatusCache();
  assert.deepEqual(
    await deployedRulesStatus({ getRules: async () => Promise.reject(new Error('sem acesso')) }, 7),
    { upToDate: null, checkedAt: 7 },
  );
  resetRulesStatusCache();
});

test('a tela da administradora pergunta uma vez por sessão e só avisa quando as regras estão desatualizadas', () => {
  const start = sync.indexOf('_rtdbClaimsAtuais().then(function(claims){\n        if(claims.admin!==true)return;\n        _checarRegrasPublicadas();');
  assert.ok(start > 0);
  const fn = sync.slice(sync.indexOf('function _checarRegrasPublicadas(){'), sync.indexOf('function _avisarRegrasDesatualizadas(){'));
  assert.match(fn, /if\(_regrasChecadas\) return;/);
  assert.match(fn, /\/api\/admin\/rules-status/);
  assert.match(fn, /corpo\.upToDate===false\) _avisarRegrasDesatualizadas\(\)/);
  assert.doesNotMatch(sync, /equipe técnica/);
});
