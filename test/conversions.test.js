'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');

const { buildConversions, buildConversionBatch } = require('../src/lib/conversions');
const { normalizeLead } = require('../src/lib/leads');

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const NOW = new Date('2026-12-02T19:30:00Z');
const CFG = {
  timeZone: 'America/Sao_Paulo',
  currency: 'BRL',
  countryIso: 'br',
  googleCustomerId: '123-456-7890',
  googleConversionActions: { mql: '555', sale: '777' },
  metaPixelId: '999888777',
  metaEvents: { lead: 'Lead', mql: 'QualifiedLead', sale: 'Purchase' },
};
const lead = (raw) => normalizeLead(raw, { timeZone: CFG.timeZone });

test('Google: gclid, data com fuso, valor, orderId e e-mail/telefone com hash', () => {
  const r = buildConversions(lead({ lead_id: 'L1', event: 'mql', email: 'Maria.Silva@Gmail.com', phone: '(11) 98765-4321', gclid: 'G123', occurred_at: '2026-12-02 15:00', value: 'R$ 1.500,00' }), CFG, NOW);
  const c = r.google.conversions[0];
  assert.equal(c.conversionAction, 'customers/1234567890/conversionActions/555');
  assert.equal(c.conversionDateTime, '2026-12-02 15:00:00-03:00');
  assert.equal(c.gclid, 'G123');
  assert.equal(c.conversionValue, 1500);
  assert.equal(c.currencyCode, 'BRL');
  assert.equal(c.orderId, 'L1-mql');
  assert.equal(c.userIdentifiers[0].hashedEmail, sha('mariasilva@gmail.com'));
  assert.equal(c.userIdentifiers[1].hashedPhoneNumber, sha('+5511987654321'));
  assert.equal(r.google.partialFailure, true);
  assert.equal(r.google.validateOnly, false);
});

test('Google: sem gclid usa Enhanced Conversions, sem nada pula', () => {
  const ec = buildConversions(lead({ event: 'mql', email: 'a@b.com' }), CFG, NOW);
  assert.ok(ec.google);
  assert.equal(ec.google.conversions[0].gclid, undefined);
  assert.equal(ec.warnings[0].code, 'enhanced_only');
  const none = buildConversions(lead({ event: 'mql', fbclid: 'F1' }), CFG, NOW);
  assert.equal(none.google, null);
  assert.equal(none.skipped.google.code, 'no_identifier');
  const gbraid = buildConversions(lead({ event: 'mql', gbraid: 'B1', gclid: '' }), CFG, NOW);
  assert.equal(gbraid.google.conversions[0].gbraid, 'B1');
});

test('Google: etapa sem conversion action configurada não é enviada', () => {
  const r = buildConversions(lead({ event: 'lead', gclid: 'G' }), CFG, NOW);
  assert.equal(r.google, null);
  assert.equal(r.skipped.google.code, 'no_conversion_action');
});

test('Meta: evento de CRM com hash nos dados pessoais', () => {
  const r = buildConversions(lead({ lead_id: 'L1', event: 'Ganho', email: ' Maria@Example.com ', phone: '11 98765-4321', nome: 'Maria Silva', fbclid: 'FB1', click_at: '2026-12-01T10:00:00-03:00', valor: '2.000', meta_lead_id: '1234567890123456789' }), CFG, NOW);
  const e = r.meta.data[0];
  assert.equal(e.event_name, 'Purchase');
  assert.equal(e.action_source, 'system_generated');
  assert.equal(e.event_id, 'L1-sale');
  assert.equal(e.event_time, Math.floor(NOW.getTime() / 1000)); // sem data do evento = agora
  assert.deepEqual(e.user_data.em, [sha('maria@example.com')]);
  assert.deepEqual(e.user_data.ph, [sha('5511987654321')]);
  assert.deepEqual(e.user_data.fn, [sha('maria')]);
  assert.deepEqual(e.user_data.ln, [sha('silva')]);
  assert.deepEqual(e.user_data.country, [sha('br')]);
  assert.deepEqual(e.user_data.external_id, [sha('L1')]);
  assert.equal(e.user_data.fbc, `fb.1.${Date.parse('2026-12-01T13:00:00Z')}.FB1`);
  assert.equal(e.user_data.lead_id, '1234567890123456789'); // string: não perde precisão
  assert.deepEqual(e.custom_data, { event_source: 'crm', lead_event_source: 'n8n-ads-kit', value: 2000, currency: 'BRL' });
});

test('Meta: evento velho é recusado, Purchase sem valor avisa, test_event_code vai junto', () => {
  const old = buildConversions(lead({ event: 'mql', email: 'a@b.com', occurred_at: '2026-11-20T10:00:00Z' }), CFG, NOW);
  assert.equal(old.meta, null);
  assert.equal(old.skipped.meta.code, 'event_too_old');
  const noValue = buildConversions(lead({ event: 'venda', email: 'a@b.com' }), { ...CFG, metaTestEventCode: 'TEST1' }, NOW);
  assert.equal(noValue.meta.data[0].custom_data.value, 0);
  assert.equal(noValue.meta.test_event_code, 'TEST1');
  assert.ok(noValue.warnings.some((w) => w.code === 'purchase_without_value'));
  const anon = buildConversions(lead({ event: 'mql', gclid: 'G' }), CFG, NOW);
  assert.equal(anon.meta, null);
  assert.equal(anon.skipped.meta.code, 'no_identifier');
});

test('lote: junta várias conversões numa chamada por plataforma', () => {
  const leads = [
    lead({ lead_id: 'A', event: 'mql', gclid: 'G1', email: 'a@x.com' }),
    lead({ lead_id: 'B', event: 'mql', fbclid: 'F1' }),
    lead({ lead_id: 'C', event: 'lead', email: 'c@x.com' }),
  ];
  const b = buildConversionBatch(leads, { ...CFG, googleValidateOnly: true }, NOW);
  assert.equal(b.google.conversions.length, 1);
  assert.equal(b.google.validateOnly, true);
  assert.equal(b.meta.data.length, 3);
  assert.deepEqual(b.results.map((r) => [r.leadId, r.google === 'queued', r.meta === 'queued']), [['A', true, true], ['B', false, true], ['C', false, true]]);
});

test('plataforma desativada não envia', () => {
  const r = buildConversions(lead({ event: 'mql', gclid: 'G', email: 'a@b.com' }), { ...CFG, metaEnabled: false }, NOW);
  assert.ok(r.google);
  assert.equal(r.meta, null);
  assert.equal(r.skipped.meta.code, 'disabled');
});
