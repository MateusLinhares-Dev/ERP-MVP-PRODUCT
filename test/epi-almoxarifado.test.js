import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { buildSecurityClaims } from '../server/modules/access/domain/access-claims.ts';
import { SECURITY_CLAIMS } from '../server/shared/auth/identity.ts';

const core = readFileSync(new URL('../public/legacy/app-core.js', import.meta.url), 'utf8');
const sync = readFileSync(new URL('../public/legacy/firebase-sync.js', import.meta.url), 'utf8');
const rules = JSON.parse(readFileSync(new URL('../database.rules.json', import.meta.url), 'utf8'));
const candidate = JSON.parse(readFileSync(new URL('../docs/database.rules.candidate.json', import.meta.url), 'utf8'));
const policy = JSON.parse(readFileSync(new URL('../public/app/rtdb-collection-policy.json', import.meta.url), 'utf8'));

const slice = (start, end) => {
  const from = core.indexOf(start);
  return core.slice(from, core.indexOf(end, from));
};

function epiContext({ movs, epi = [], deleted = [] }) {
  const saves = [];
  const ctx = {
    EPI_DB: epi,
    ALX_MOV: movs,
    ALX_ITENS: [{ id: 'I1', nome: 'LUVA PRETA', cat: '' }, { id: 'I2', nome: 'SAPATAO', cat: '' }, { id: 'I3', nome: 'DESENGRIPANTE', cat: '' }],
    _EPI_CATALOGO: [{ epi: 'Luva de Vaqueta', risco: 'Corte / Impacto', atividade: 'Manuseio de materiais / sucata' }],
    _syncEpi: { deletedSet: new Set(deleted) },
    saveEpi: () => saves.push(ctx.EPI_DB.length),
    renderEpi: () => {},
    window: {},
  };
  runInNewContext(
    slice('const _EPI_PALAVRAS=', 'window._epiCompletarDoAlmoxarifado=') +
      slice('function _alxItemDoMov(', 'window._alxItemDoMov='),
    ctx,
  );
  return { ctx, saves };
}

const delivery = (n, item, mat, data) => ({
  id: 'EPI-MOV-' + n, item, itemId: '', tipo: 'saida', qtd: 1, data, mat, resp: mat,
  obs: 'Entrega de EPI', origem: 'EPI', epiId: 'epi_' + n, before: 5, after: 4, ts: '2026-12-01T10:45:11.114Z',
});

test('a aba EPI e o Almoxarifado/Coordenação podem gravar EPI no banco, e a Coordenação grava Advertências, não só o RH', () => {
  assert.equal(buildSecurityClaims({ tabs: ['epi'] }).canSafetyGear, true);
  assert.equal(buildSecurityClaims({ tabs: ['almoxarifado'] }).canSafetyGear, false);
  assert.equal(buildSecurityClaims({ tabs: ['almoxarifado'] }).canCoordination, true);
  assert.equal(buildSecurityClaims({ tabs: [] }, { admin: true }).canSafetyGear, true);
  assert.ok(SECURITY_CLAIMS.includes('canSafetyGear'));
  for (const file of [rules, candidate]) {
    for (const node of ['epi', 'epiDeleted', 'epiDeletedV2']) {
      for (const side of ['.read', '.write']) {
        const rule = file.rules.erp[node][side];
        for (const claim of ['canHR', 'canCoordination', 'canSafetyGear']) assert.match(rule, new RegExp('auth\\.token\\.' + claim + ' == true'), node + side);
      }
    }
  }
  for (const side of ['read', 'write']) assert.deepEqual(policy.nodes.epi[side], { mode: 'claims', claims: ['canHR', 'canCoordination', 'canSafetyGear'] });
  for (const file of [rules, candidate]) {
    for (const node of ['almoxa', 'almoxaDeleted', 'almoxaDeletedV2', 'almoxaMov', 'almoxaMovDeleted', 'almoxaMovDeletedV2']) {
      for (const side of ['.read', '.write']) assert.match(file.rules.erp[node][side], /auth\.token\.canCoordination == true \|\| auth\.token\.canSafetyGear == true/, node + side);
    }
  }
  for (const node of ['almoxa', 'almoxaMov']) {
    for (const side of ['read', 'write']) assert.deepEqual(policy.nodes[node][side], { mode: 'claims', claims: ['canCoordination', 'canSafetyGear'] });
  }
  for (const node of ['advertencias', 'advertenciasDeleted', 'advertenciasDeletedV2']) {
    for (const side of ['.read', '.write']) assert.match(rules.rules.erp[node][side], /auth\.token\.canHR == true \|\| auth\.token\.canCoordination == true/, node + side);
  }
  for (const side of ['read', 'write']) assert.deepEqual(policy.nodes.advertencias[side], { mode: 'claims', claims: ['canHR', 'canCoordination'] });
  assert.deepEqual(rules.rules.erp.clientPayments, { '.read': false, '.write': false });
});

test('entregas de EPI do Almoxarifado que não chegaram ao banco voltam com o mesmo código, a data da entrega e a ligação com a saída', () => {
  const movs = [
    delivery('1796121911114', 'LUVA PRETA', 'F004', '2026-11-30'),
    delivery('1795184923969', 'SAPATAO', 'F010', '2026-11-20'),
    { id: 'AMmwpeaxymp8n7q', item: 'DESENGRIPANTE', itemId: 'I3', tipo: 'saida', qtd: 1, data: '2026-11-19', mat: 'F009' },
    { id: 'AMluva', item: 'LUVA PRETA', itemId: 'I1', tipo: 'saida', qtd: 2, data: '2026-12-02', mat: 'F005', obs: 'troca' },
    { id: 'AMentrada', item: 'LUVA PRETA', itemId: 'I1', tipo: 'entrada', qtd: 10, data: '2026-12-02', mat: '' },
    { id: 'AMsemfunc', item: 'LUVA PRETA', itemId: 'I1', tipo: 'saida', qtd: 1, data: '2026-12-02', mat: '' },
    { id: 'EPI-MOV-x', item: 'LUVA PRETA', tipo: 'saida', qtd: 1, data: '2026-12-02', mat: 'F001', origem: 'EPI' },
  ];
  const { ctx, saves } = epiContext({ movs });
  assert.equal(ctx._epiCompletarDoAlmoxarifado(), 3);
  assert.deepEqual(saves, [3]);
  const byId = Object.fromEntries(ctx.EPI_DB.map((e) => [e.id, e]));
  assert.deepEqual({ ...byId.epi_1796121911114 }, {
    id: 'epi_1796121911114', mat: 'F004', data: '30/11/2026', epi: 'LUVA PRETA', qtd: 1,
    atividade: '', risco: '', ca: '', motivo: 'Entrega de EPI', _almoxMovId: 'EPI-MOV-1796121911114',
  });
  assert.equal(byId.epi_1795184923969.epi, 'SAPATAO');
  assert.equal(byId.EPALXAMluva.epi, 'LUVA PRETA (x2)');
  assert.equal(byId.EPALXAMluva.motivo, 'Saída do almoxarifado — troca');
  assert.equal(byId.EPALXAMluva._almoxMovId, 'AMluva');
  assert.equal(ctx._epiCompletarDoAlmoxarifado(), 0);
  assert.deepEqual(saves, [3]);
});

test('a recuperação respeita EPI excluído e não duplica registro antigo com o mesmo conteúdo', () => {
  const movs = [delivery('1', 'LUVA PRETA', 'F004', '2026-12-08'), { id: 'AMluva', item: 'LUVA PRETA', itemId: 'I1', tipo: 'saida', qtd: 1, data: '2026-12-02', mat: 'F005' }];
  const antigo = { id: 'epi_1796', mat: 'F005', data: '02/12/2026', epi: 'LUVA PRETA', atividade: '', risco: '', ca: '', motivo: 'Saída do almoxarifado' };
  const { ctx, saves } = epiContext({ movs, epi: [antigo], deleted: ['epi_1'] });
  assert.equal(ctx._epiCompletarDoAlmoxarifado(), 0);
  assert.deepEqual(saves, []);
  assert.deepEqual(ctx.EPI_DB.map((e) => e.id), ['epi_1796']);
});

test('depois de cada leitura do banco, a tela completa o EPI só quando leu EPI e Almoxarifado', () => {
  const hook = sync.slice(sync.indexOf('function _fbEpiDoAlmoxarifado(d){'), sync.indexOf('function _lerErpSemPesados('));
  assert.match(hook, /_fbNoLido\(d,'epi'\)/);
  assert.match(hook, /_fbNoLido\(d,'almoxaMov'\)/);
  assert.equal(sync.split('        _fbAtualizando = false;\n        _fbEpiDoAlmoxarifado(d);').length - 1, 2);
  const saida = slice('async function alxSalvarMov(', '\nfunction ');
  assert.match(saida, /id:'AM'\+Date\.now\(\)\.toString\(36\)/);
  assert.match(saida, /const reg=_epiDaSaidaAlmoxarifado\(mov, item\);/);
  assert.match(saida, /!_epiJaRegistrado\(reg\)/);
});

test('Bags (sub-aba da Coordenação) e Despesas do grupo gravam com a permissão da própria aba', () => {
  assert.equal(buildSecurityClaims({ tabs: ['coordenacao'] }).canCoordination, true);
  assert.equal(buildSecurityClaims({ tabs: ['despesas_grupo'] }).canExpenses, true);
  assert.match(core, /'reunioes','advertencias','bags','funcpanel'/);
  for (const file of [rules, candidate]) {
    for (const node of ['bags', 'bagsMov', 'bagsMovDeleted', 'bagsMovDeletedV2']) {
      for (const side of ['.read', '.write']) assert.match(file.rules.erp[node][side], /auth\.token\.canInventory == true \|\| auth\.token\.canCoordination == true/, node + side);
    }
    for (const node of ['despGrupo', 'despGrupoDeleted', 'despGrupoDeletedV2']) {
      for (const side of ['.read', '.write']) assert.match(file.rules.erp[node][side], /auth\.token\.canFinance == true \|\| auth\.token\.canExpenses == true/, node + side);
    }
  }
  for (const node of ['bags', 'bagsMov']) assert.deepEqual(policy.nodes[node].write, { mode: 'claims', claims: ['canInventory', 'canCoordination'] });
  assert.deepEqual(policy.nodes.despGrupo.write, { mode: 'claims', claims: ['canFinance', 'canExpenses'] });
});
