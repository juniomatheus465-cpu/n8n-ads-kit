'use strict';
// Testa os workflows gerados: estrutura do JSON e os Code nodes rodando de verdade
// num sandbox parecido com o do n8n.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadWorkflow, runCodeNode } = require('./helpers/sandbox');

const SLUGS = ['01-relatorio-diario', '02-alertas', '03-funil-real', '04-conversoes-offline'];
const NOW = new Date('2026-12-02T19:30:00Z'); // 16h30 em São Paulo

for (const slug of SLUGS) {
  test(`${slug}: estrutura válida`, () => {
    const wf = loadWorkflow(slug);
    const names = new Set(wf.nodes.map((n) => n.name));
    assert.equal(names.size, wf.nodes.length, 'nomes de node repetidos');
    assert.equal(new Set(wf.nodes.map((n) => n.id)).size, wf.nodes.length, 'ids repetidos');
    for (const [from, conn] of Object.entries(wf.connections)) {
      assert.ok(names.has(from), `conexão sai de node inexistente: ${from}`);
      for (const out of conn.main) for (const c of out) assert.ok(names.has(c.node), `conexão chega em node inexistente: ${c.node}`);
    }
    // Todo node (menos gatilhos e notas) precisa receber alguma conexão.
    const targets = new Set(Object.values(wf.connections).flatMap((c) => c.main.flat().map((x) => x.node)));
    for (const n of wf.nodes) {
      const isTrigger = /Trigger|webhook|stickyNote/i.test(n.type);
      if (!isTrigger) assert.ok(targets.has(n.name), `node solto: ${n.name}`);
    }
    for (const n of wf.nodes) {
      assert.equal(n.credentials, undefined, `${n.name} não deve trazer credencial embutida`);
      assert.ok(Array.isArray(n.position) && n.position.length === 2);
      if (n.type === 'n8n-nodes-base.code') {
        assert.ok(!/(^|[^_])require\(/.test(n.parameters.jsCode), `${n.name} usa require()`);
        assert.doesNotThrow(() => new Function(`return (async () => {${n.parameters.jsCode}\n})`), `${n.name} tem erro de sintaxe`);
      }
    }
    // Referências $('Nome') precisam existir no workflow.
    const json = JSON.stringify(wf);
    for (const m of json.matchAll(/\$\(\\?['"]([^'"\\]+)\\?['"]\)/g)) assert.ok(names.has(m[1]), `referência a node inexistente: ${m[1]}`);
    assert.equal(wf.settings.executionOrder, 'v1');
  });
}

test('nenhum segredo de verdade nos workflows', () => {
  for (const slug of SLUGS) {
    const raw = fs.readFileSync(path.join(__dirname, '..', 'workflows', `${slug}.json`), 'utf8');
    assert.ok(!/EAA[A-Za-z0-9]{20,}/.test(raw), 'token da Meta');
    assert.ok(!/ya29\.[A-Za-z0-9_-]{20,}/.test(raw), 'token do Google');
    assert.ok(!/1\/\/0[A-Za-z0-9_-]{20,}/.test(raw), 'refresh token do Google');
    assert.ok(!/AIza[0-9A-Za-z_-]{30,}/.test(raw), 'API key do Google');
  }
});

async function runDemo(slug, procName, now = NOW) {
  const wf = loadWorkflow(slug);
  const outputs = {};
  outputs['Configuração'] = await runCodeNode(wf, 'Configuração', { now });
  outputs['Período'] = await runCodeNode(wf, 'Período', { outputs, now });
  assert.equal(outputs['Período'][0].demo, true);
  outputs['Dados de exemplo'] = await runCodeNode(wf, 'Dados de exemplo', { outputs, now });
  return runCodeNode(wf, procName, { outputs, input: outputs['Dados de exemplo'], now });
}

test('01 no modo demo gera e-mail e texto', async () => {
  const [out] = await runDemo('01-relatorio-diario', 'Montar relatório');
  assert.match(out.subject, /^Mídia /);
  assert.match(out.html, /<!doctype html>/);
  assert.match(out.html, /Modo demonstração/);
  assert.match(out.text, /Melhor CPA/);
  assert.equal(out.summary.date, '2026-12-01');
  assert.equal(out.summary.campaigns.length, 7);
});

test('02 no modo demo acha os problemas plantados', async () => {
  const [out] = await runDemo('02-alertas', 'Verificar alertas');
  const rules = out.alerts.map((a) => a.rule).sort();
  assert.deepEqual(rules, ['cpa_spike', 'delivery_stopped', 'zero_conversions']);
});

test('02 sem nada novo não devolve itens (ninguém é notificado)', async () => {
  const wf = loadWorkflow('02-alertas');
  const outputs = {};
  outputs['Configuração'] = await runCodeNode(wf, 'Configuração', { now: NOW });
  outputs['Configuração'][0].demoMode = false;
  outputs['Período'] = await runCodeNode(wf, 'Período', { outputs, now: NOW });
  outputs['Google Ads'] = [{ results: [] }];
  outputs['Meta Ads'] = [{ data: [], paging: {} }];
  const out = await runCodeNode(wf, 'Verificar alertas', { outputs, input: outputs['Meta Ads'], now: NOW });
  assert.deepEqual(out, []);
});

test('02 com dados reais deduplica entre execuções', async () => {
  const wf = loadWorkflow('02-alertas');
  const outputs = {};
  outputs['Configuração'] = await runCodeNode(wf, 'Configuração', { now: NOW });
  outputs['Período'] = await runCodeNode(wf, 'Período', { outputs, now: NOW });
  const demo = (await runCodeNode(wf, 'Dados de exemplo', { outputs, now: NOW }))[0];
  outputs['Configuração'][0].demoMode = false;
  outputs['Google Ads'] = demo.google;
  outputs['Meta Ads'] = demo.meta;
  const staticData = {};
  const first = await runCodeNode(wf, 'Verificar alertas', { outputs, input: demo.meta, staticData, now: NOW });
  const second = await runCodeNode(wf, 'Verificar alertas', { outputs, input: demo.meta, staticData, now: NOW });
  assert.equal(first[0].alerts.length, 3);
  assert.deepEqual(second, []);
});

test('03 no modo demo encontra o lead barato que não qualifica', async () => {
  const [out] = await runDemo('03-funil-real', 'Montar funil');
  assert.ok(out.totals.total.leads > 500);
  assert.ok(out.totals.total.mql > 0);
  assert.match(out.text, /Formulário nativo.*lead barato que não qualifica/);
});

test('03 com o node de CRM ainda vazio não quebra', async () => {
  const wf = loadWorkflow('03-funil-real');
  const outputs = {};
  outputs['Configuração'] = await runCodeNode(wf, 'Configuração', { now: NOW });
  outputs['Período'] = await runCodeNode(wf, 'Período', { outputs, now: NOW });
  outputs['Leads do CRM'] = [{}];
  outputs['Google Ads'] = [{ results: [] }];
  outputs['Meta Ads'] = [{ data: [], paging: {} }];
  const [out] = await runCodeNode(wf, 'Montar funil', { outputs, input: [{}], now: NOW });
  assert.equal(out.totals.total.leads, 0);
});

async function conversionsRun({ webhook, cfgPatch = {} } = {}) {
  const wf = loadWorkflow('04-conversoes-offline');
  const outputs = {};
  if (webhook) outputs['Webhook do CRM'] = [webhook];
  else outputs['Lead de exemplo'] = await runCodeNode(wf, 'Lead de exemplo', { now: NOW });
  outputs['Configuração'] = await runCodeNode(wf, 'Configuração', { now: NOW });
  Object.assign(outputs['Configuração'][0], { googleConversionActions: { mql: '555' }, metaPixelId: '999', ...cfgPatch });
  const [out] = await runCodeNode(wf, 'Montar conversões', { outputs, input: outputs['Configuração'], now: NOW });
  return out;
}

test('04 teste manual monta os dois envios em modo seguro', async () => {
  const out = await conversionsRun();
  assert.equal(out.fromWebhook, false);
  assert.equal(out.httpStatus, 200);
  assert.equal(out.google.validateOnly, true);
  assert.equal(out.google.conversions.length, 1);
  assert.equal(out.meta.data[0].event_name, 'QualifiedLead');
});

test('04 webhook: segredo padrão, segredo errado, corpo inválido e lote', async () => {
  const hook = (body, headers = {}) => ({ headers, params: {}, query: {}, body });
  const lead = { event: 'mql', email: 'a@b.com', gclid: 'G' };
  assert.equal((await conversionsRun({ webhook: hook(lead) })).httpStatus, 503);
  const cfgPatch = { webhookSecret: 's3gr3d0' };
  assert.equal((await conversionsRun({ webhook: hook(lead, { 'x-ads-kit-secret': 'errado' }), cfgPatch })).httpStatus, 401);
  assert.equal((await conversionsRun({ webhook: hook([], { 'x-ads-kit-secret': 's3gr3d0' }), cfgPatch })).httpStatus, 400);
  const ok = await conversionsRun({ webhook: hook({ leads: [lead, { ...lead, email: 'c@d.com' }] }, { 'x-ads-kit-secret': 's3gr3d0' }), cfgPatch });
  assert.equal(ok.httpStatus, 200);
  assert.equal(ok.fromWebhook, true);
  assert.equal(ok.response.google.queued, 2);
  assert.equal(ok.google.conversions.length, 2);
  const viaQuery = await conversionsRun({ webhook: { ...hook(lead), query: { secret: 's3gr3d0' } }, cfgPatch });
  assert.equal(viaQuery.httpStatus, 200);
});

test('04 "Conferir envios" transforma falha parcial do Google em erro', async () => {
  const wf = loadWorkflow('04-conversoes-offline');
  await assert.rejects(
    runCodeNode(wf, 'Conferir envios', { outputs: { 'Google Ads: enviar conversões': [{ partialFailureError: { message: 'gclid inválido' } }] } }),
    /recusou parte das conversões: gclid inválido/,
  );
  await assert.rejects(
    runCodeNode(wf, 'Conferir envios', { outputs: { 'Meta: enviar eventos': [{ error: { message: 'Invalid OAuth access token' } }] } }),
    /Meta: Invalid OAuth access token/,
  );
  const ok = await runCodeNode(wf, 'Conferir envios', { outputs: { 'Meta: enviar eventos': [{ events_received: 1 }] } });
  assert.equal(ok[0].google, 'não enviado');
  assert.equal(ok[0].meta.events_received, 1);
});

test('workflows commitados estão iguais ao build', () => {
  const { build } = require('../scripts/build');
  const before = SLUGS.map((s) => fs.readFileSync(path.join(__dirname, '..', 'workflows', `${s}.json`), 'utf8'));
  build();
  const after = SLUGS.map((s) => fs.readFileSync(path.join(__dirname, '..', 'workflows', `${s}.json`), 'utf8'));
  assert.deepEqual(after, before);
});
