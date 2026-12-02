'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');

const { sha256Hex } = require('../src/lib/sha256');
const { normalizeEmail, normalizePhone, normalizeName, buildFbc } = require('../src/lib/identity');
const D = require('../src/lib/dates');
const L = require('../src/lib/leads');
const { fromGoogle, fromMeta, normalizeAll } = require('../src/lib/normalize');

const nodeSha = (s) => crypto.createHash('sha256').update(s, 'utf8').digest('hex');

test('sha256 puro bate com o crypto do Node', () => {
  const samples = ['', 'a', 'abc', 'maria@example.com', '5511987654321', 'joão', '🚀 emoji', 'ç'.repeat(300)];
  for (const n of [55, 56, 57, 63, 64, 65, 119, 120, 1000]) samples.push('x'.repeat(n));
  for (const s of samples) assert.equal(sha256Hex(s), nodeSha(s), `falhou para ${JSON.stringify(s.slice(0, 20))}`);
});

test('e-mail: minúsculo, sem espaço, pontos do gmail só para o Google', () => {
  assert.equal(normalizeEmail('  Maria.Silva@Gmail.com '), 'maria.silva@gmail.com');
  assert.equal(normalizeEmail('Maria.Silva@Gmail.com', { platform: 'google' }), 'mariasilva@gmail.com');
  assert.equal(normalizeEmail('ana.paula@empresa.com.br', { platform: 'google' }), 'ana.paula@empresa.com.br');
  assert.equal(normalizeEmail('sem-arroba'), null);
  assert.equal(normalizeEmail(''), null);
});

test('telefone brasileiro vira DDI + DDD + número', () => {
  assert.equal(normalizePhone('(11) 98765-4321'), '5511987654321');
  assert.equal(normalizePhone('11 3456-7890'), '551134567890');
  assert.equal(normalizePhone('011 98765-4321'), '5511987654321');
  assert.equal(normalizePhone('+55 11 98765-4321'), '5511987654321');
  assert.equal(normalizePhone('5511987654321'), '5511987654321');
  assert.equal(normalizePhone('+1 (415) 555-0100'), '14155550100');
  assert.equal(normalizePhone('0055 21 99999-0000'), '5521999990000');
  assert.equal(normalizePhone('123'), null);
  assert.equal(normalizePhone('4155550100', '1'), '14155550100');
});

test('nome e fbc', () => {
  assert.equal(normalizeName(' João '), 'joão');
  assert.equal(normalizeName("D'Ávila-Souza"), 'dávilasouza');
  assert.equal(buildFbc('abc', new Date(1700000000000)), 'fb.1.1700000000000.abc');
  assert.equal(buildFbc(null), null);
});

test('datas: leitura em vários formatos, sempre no fuso certo', () => {
  const tz = 'America/Sao_Paulo';
  const iso = (v) => D.parseDateTime(v, tz).toISOString();
  assert.equal(iso('2026-12-01T14:03:00-03:00'), '2026-12-01T17:03:00.000Z');
  assert.equal(iso('2026-12-01T14:03:00Z'), '2026-12-01T14:03:00.000Z');
  assert.equal(iso('2026-12-01 14:03:00'), '2026-12-01T17:03:00.000Z'); // sem fuso = fuso da conta
  assert.equal(iso('01/12/2026 14:03'), '2026-12-01T17:03:00.000Z');
  assert.equal(iso('2026-12-01'), '2026-12-01T03:00:00.000Z');
  assert.equal(iso(1796144580), '2026-12-01T17:03:00.000Z');
  assert.equal(iso('1796144580000'), '2026-12-01T17:03:00.000Z');
  assert.equal(D.parseDateTime('ontem', tz), null);
  assert.equal(D.parseDateTime('31/13/2026', tz), null);
});

test('datas: formato do Google com offset, inclusive horário de verão', () => {
  const d = new Date('2026-12-01T17:03:00Z');
  assert.equal(D.formatGoogleDateTime(d, 'America/Sao_Paulo'), '2026-12-01 14:03:00-03:00');
  assert.equal(D.formatGoogleDateTime(d, 'UTC'), '2026-12-01 17:03:00+00:00');
  assert.equal(D.formatGoogleDateTime(new Date('2026-07-01T12:00:00Z'), 'America/New_York'), '2026-07-01 08:00:00-04:00');
  assert.equal(D.formatGoogleDateTime(new Date('2026-12-01T12:00:00Z'), 'America/New_York'), '2026-12-01 07:00:00-05:00');
  assert.equal(D.formatGoogleDateTime(new Date('2026-12-01T12:00:00Z'), 'Asia/Kolkata'), '2026-12-01 17:30:00+05:30');
});

test('período do relatório diário e virada de mês', () => {
  const p = D.computePeriod('daily', { timeZone: 'America/Sao_Paulo' }, new Date('2026-12-02T11:00:00Z'));
  assert.equal(p.today, '2026-12-02');
  assert.equal(p.refDate, '2026-12-01');
  assert.equal(p.baselineSince, '2026-11-24');
  assert.equal(p.baselineUntil, '2026-11-30');
  assert.equal(p.since, '2026-11-24');
  assert.equal(p.until, '2026-12-01');
  assert.deepEqual(p.pacing, { monthStart: '2026-12-01', until: '2026-12-01', daysElapsed: 1, daysInMonth: 31 });
  assert.match(p.gaql, /BETWEEN '2026-11-24' AND '2026-12-01'/);
  assert.deepEqual(JSON.parse(p.metaTimeRange), { since: '2026-11-24', until: '2026-12-01' });

  // Dia 1º: o relatório é do dia 30 e o ritmo do orçamento olha o mês anterior inteiro
  const q = D.computePeriod('daily', { timeZone: 'America/Sao_Paulo' }, new Date('2026-12-01T04:00:00Z'));
  assert.equal(q.today, '2026-12-01');
  assert.equal(q.refDate, '2026-11-30');
  assert.equal(q.pacing.monthStart, '2026-11-01');
  assert.equal(q.pacing.daysElapsed, 30);
  assert.equal(q.since, '2026-11-01');

  const a = D.computePeriod('alerts', { timeZone: 'America/Sao_Paulo' }, new Date('2026-12-01T15:00:00Z'));
  assert.equal(a.until, '2026-12-01');
  assert.equal(a.pacing.daysElapsed, 0);
  assert.equal(a.hour, 12);

  const f = D.computePeriod('funnel', { timeZone: 'America/Sao_Paulo', lookbackDays: 7 }, new Date('2026-12-02T11:00:00Z'));
  assert.equal(f.since, '2026-11-25');
  assert.equal(f.until, '2026-12-01');
  assert.equal(f.pacing, null);
});

test('leads: campos em português, inglês e no formato do Pipedrive', () => {
  const a = L.normalizeLead({ Nome: 'Ana Paula Souza', 'E-mail': 'ana@x.com', Telefone: '(11) 9999-0000', Etapa: 'Reunião Agendada', Valor: 'R$ 1.500,90', criado_em: '01/12/2026 10:00', UTM_Campaign: 'Pesquisa | Marca' });
  assert.equal(a.firstName, 'Ana');
  assert.equal(a.lastName, 'Souza');
  assert.equal(a.email, 'ana@x.com');
  assert.equal(a.stage, 'sql');
  assert.equal(a.value, 1500.9);
  assert.equal(a.createdAt.toISOString(), '2026-12-01T13:00:00.000Z');
  assert.equal(a.utmCampaign, 'Pesquisa | Marca');

  const p = L.normalizeLead({ id: 42, title: 'Negócio', value: 3000, status: 'won', person_id: { name: 'João', value: 7 }, email: [{ value: 'j@x.com', primary: true }], phone: [{ value: '+55 21 98888-7777', primary: false }] });
  assert.equal(p.id, '42');
  assert.equal(p.value, 3000);
  assert.equal(p.stage, 'sale');
  assert.equal(p.email, 'j@x.com');
  assert.equal(p.phone, '+55 21 98888-7777');

  const n = L.normalizeLead({ email: 'x@y.com', utm: { source: 'facebook', campaign: 'Leads | LAL' } });
  assert.equal(n.utmSource, 'facebook');
  assert.equal(n.utmCampaign, 'Leads | LAL');
  assert.equal(L.leadPlatform(n), 'meta');
});

test('leads: valores, etapas e plataforma', () => {
  assert.equal(L.parseMoney('R$ 1.500,00'), 1500);
  assert.equal(L.parseMoney('1,500.25'), 1500.25);
  assert.equal(L.parseMoney('1.500'), 1500);
  assert.equal(L.parseMoney('12,5'), 12.5);
  assert.equal(L.parseMoney('2,500'), 2500);
  assert.equal(L.parseMoney(''), null);
  assert.equal(L.resolveStage('GANHO'), 'sale');
  assert.equal(L.resolveStage('Lead Qualificado'), 'mql');
  assert.equal(L.resolveStage('Perdido'), 'lead');
  assert.equal(L.resolveStage('Demo feita', { sql: ['demo feita'] }), 'sql');
  assert.equal(L.leadPlatform({ gclid: 'x' }), 'google');
  assert.equal(L.leadPlatform({ gbraid: 'x' }), 'google');
  assert.equal(L.leadPlatform({ utmSource: 'Google' }), 'google');
  assert.equal(L.leadPlatform({ utmSource: 'ig' }), 'meta');
  assert.equal(L.leadPlatform({ utmSource: 'facebook_ads' }), 'meta');
  assert.equal(L.leadPlatform({ utmSource: 'newsletter' }), 'other');
  assert.equal(L.leadPlatform({ utmSource: 'figma' }), 'other');
});

test('leads: extrai registros de qualquer formato de saída de node', () => {
  const r = L.extractLeadRecords([{ json: {} }, { json: { email: 'a@x.com' } }, { json: { data: [{ email: 'b@x.com' }, { email: 'c@x.com' }], additional_data: {} } }]);
  assert.deepEqual(r.map((x) => x.email), ['a@x.com', 'b@x.com', 'c@x.com']);
});

test('normalize: Google searchStream (cru ou dividido em itens do n8n)', () => {
  const batch = {
    results: [
      { campaign: { id: '1', name: 'A', status: 'ENABLED', advertisingChannelType: 'SEARCH' }, metrics: { costMicros: '12340000', clicks: '10', impressions: '100', conversions: 2.5 }, segments: { date: '2026-12-01' } },
      { campaign: { id: '2', name: 'B' }, metrics: {}, segments: { date: '2026-12-01' } },
    ],
  };
  const raw = fromGoogle([batch]);
  const items = fromGoogle([{ json: batch, pairedItem: { item: 0 } }]);
  assert.deepEqual(raw, items);
  assert.equal(raw.rows.length, 2);
  assert.equal(raw.rows[0].spend, 12.34);
  assert.equal(raw.rows[0].conversions, 2.5);
  assert.equal(raw.rows[1].spend, 0); // REST omite campos zerados
  const err = fromGoogle([{ json: { error: { message: 'PERMISSION_DENIED' } } }]);
  assert.deepEqual(err.errors, ['PERMISSION_DENIED']);
});

test('normalize: Meta insights paginado, só as ações configuradas contam', () => {
  const page = (rows) => ({ json: { data: rows, paging: {} } });
  const r = fromMeta([
    page([{ campaign_id: '9', campaign_name: 'X', spend: '10.50', clicks: '3', impressions: '200', date_start: '2026-12-01', actions: [{ action_type: 'lead', value: '2' }, { action_type: 'link_click', value: '3' }] }]),
    page([{ campaign_id: '9', campaign_name: 'X', spend: '5', date_start: '2026-11-30' }]),
  ], { conversionActions: ['lead'] });
  assert.equal(r.rows.length, 2);
  assert.equal(r.rows[0].spend, 10.5);
  assert.equal(r.rows[0].conversions, 2);
  assert.equal(r.rows[1].conversions, 0);
});

test('normalize: node desativado repassa itens sem duplicar erro', () => {
  const googleErr = [{ json: { error: { message: 'token expirado' } } }];
  const r = normalizeAll({ googleRaw: googleErr, metaRaw: googleErr, cfg: {} });
  assert.deepEqual(r.errors, [{ platform: 'google', message: 'token expirado' }]);
});
