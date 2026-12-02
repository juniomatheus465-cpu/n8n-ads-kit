'use strict';
// Converte as respostas cruas das APIs num formato único por linha (campanha x dia):
// { platform, date, campaignId, campaignName, status, channel, spend, impressions, clicks, conversions, conversionValue }

const toNum = (v) => {
  const n = typeof v === 'number' ? v : parseFloat(v);
  return Number.isFinite(n) ? n : 0;
};

function errorMessage(err) {
  if (!err) return 'erro desconhecido';
  if (typeof err === 'string') return err;
  if (err.error) return errorMessage(err.error);
  if (Array.isArray(err.details) && err.details[0] && err.details[0].errors && err.details[0].errors[0]) {
    return err.details[0].errors[0].message || err.message;
  }
  return err.message || err.description || JSON.stringify(err).slice(0, 300);
}

/** Percorre itens do n8n ({ json }), arrays e objetos soltos. */
function walk(input, visit) {
  if (input === null || input === undefined) return;
  if (Array.isArray(input)) {
    for (const x of input) walk(x, visit);
    return;
  }
  if (typeof input !== 'object') return;
  if (input.json && typeof input.json === 'object' && Object.keys(input).every((k) => ['json', 'pairedItem', 'binary', 'error', 'index'].includes(k))) {
    walk(input.json, visit);
    return;
  }
  visit(input);
}

/** Google Ads REST googleAds:searchStream (ou :search). */
function fromGoogle(input) {
  const rows = [];
  const errors = [];
  walk(input, (obj) => {
    if (obj.error) errors.push(errorMessage(obj.error));
    if (!Array.isArray(obj.results)) return;
    for (const r of obj.results) {
      const c = r.campaign || {};
      const m = r.metrics || {};
      rows.push({
        platform: 'google',
        date: (r.segments && r.segments.date) || null,
        campaignId: c.id !== undefined ? String(c.id) : '',
        campaignName: c.name || '(sem nome)',
        status: c.status || null,
        channel: c.advertisingChannelType || null,
        spend: toNum(m.costMicros) / 1e6,
        impressions: toNum(m.impressions),
        clicks: toNum(m.clicks),
        conversions: toNum(m.conversions),
        conversionValue: toNum(m.conversionsValue),
      });
    }
  });
  return { rows, errors };
}

function sumActions(list, types) {
  if (!Array.isArray(list)) return 0;
  let total = 0;
  for (const a of list) if (a && types.includes(a.action_type)) total += toNum(a.value);
  return total;
}

/** Meta Marketing API /insights com level=campaign e time_increment=1. */
function fromMeta(input, { conversionActions = ['lead'] } = {}) {
  const types = Array.isArray(conversionActions) ? conversionActions : [conversionActions];
  const rows = [];
  const errors = [];
  walk(input, (obj) => {
    if (obj.error) errors.push(errorMessage(obj.error));
    if (!Array.isArray(obj.data)) return;
    for (const r of obj.data) {
      if (!r || r.spend === undefined) continue;
      rows.push({
        platform: 'meta',
        date: r.date_start || null,
        campaignId: r.campaign_id ? String(r.campaign_id) : '',
        campaignName: r.campaign_name || '(sem nome)',
        status: null,
        channel: r.objective || null,
        spend: toNum(r.spend),
        impressions: toNum(r.impressions),
        clicks: toNum(r.clicks),
        conversions: sumActions(r.actions, types),
        conversionValue: sumActions(r.action_values, types),
      });
    }
  });
  return { rows, errors };
}

/**
 * Junta Google e Meta. Se um node estiver desativado no n8n, ele repassa os itens
 * do node anterior; por isso erros repetidos entre plataformas são descartados.
 */
function normalizeAll({ googleRaw, metaRaw, cfg = {} }) {
  const g = fromGoogle(googleRaw);
  const m = fromMeta(metaRaw, { conversionActions: cfg.metaConversionActions || ['lead'] });
  const errors = g.errors.map((message) => ({ platform: 'google', message }));
  for (const message of m.errors) if (!g.errors.includes(message)) errors.push({ platform: 'meta', message });
  return { rows: [...g.rows, ...m.rows], errors };
}

module.exports = { fromGoogle, fromMeta, normalizeAll, toNum, errorMessage, walk };
