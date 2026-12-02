// Valida o pedido, padroniza o(s) lead(s) e monta os envios para Google e Meta.
const { normalizeLead } = require('../lib/leads');
const { buildConversionBatch } = require('../lib/conversions');

const cfg = $('Configuração').first().json;
const read = (name) => {
  try {
    return $(name).first().json;
  } catch (e) {
    return null; // esse gatilho não rodou nesta execução
  }
};
const hookItem = read('Webhook do CRM');
const fromWebhook = Boolean(hookItem);
const item = hookItem || read('Lead de exemplo') || {};
const reply = (httpStatus, response, extra = {}) => [{ json: { fromWebhook, httpStatus, response, google: null, meta: null, ...extra } }];

if (fromWebhook) {
  const secret = String(cfg.webhookSecret || '');
  if (!secret || secret === 'TROQUE-ESTE-SEGREDO') {
    return reply(503, { ok: false, error: 'Configure webhookSecret no node Configuração antes de ativar o webhook.' });
  }
  const headers = item.headers || {};
  const given = headers['x-ads-kit-secret'] || (item.query && item.query.secret);
  if (given !== secret) return reply(401, { ok: false, error: 'unauthorized' });
}

const body = fromWebhook ? item.body : item;
const records = Array.isArray(body) ? body : body && Array.isArray(body.leads) ? body.leads : body ? [body] : [];
if (!records.length || records.some((r) => !r || typeof r !== 'object')) {
  return reply(400, { ok: false, error: 'Envie um lead (objeto JSON), uma lista de leads ou { "leads": [...] }.' });
}

const leads = records.map((r) => normalizeLead(r, { timeZone: cfg.timeZone, stageAliases: cfg.stageAliases, defaultCurrency: cfg.currency }));
const batch = buildConversionBatch(leads, cfg);
const response = {
  ok: true,
  received: records.length,
  google: { queued: batch.google ? batch.google.conversions.length : 0, validateOnly: Boolean(cfg.googleValidateOnly) },
  meta: { queued: batch.meta ? batch.meta.data.length : 0, testEventCode: cfg.metaTestEventCode || null },
  results: batch.results,
  warnings: batch.warnings,
  truncated: batch.truncated,
};
return reply(200, response, { google: batch.google, meta: batch.meta });
