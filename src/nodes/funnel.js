// Cruza o gasto por campanha com a etapa de cada lead no CRM.
const { normalizeAll } = require('../lib/normalize');
const { normalizeLead, extractLeadRecords } = require('../lib/leads');
const { buildFunnel, renderFunnel } = require('../lib/funnel');

const cfg = $('Configuração').first().json;
const period = $('Período').first().json;
const first = $input.first().json;
const demo = first.__demo === true;

const { rows, errors } = normalizeAll({
  googleRaw: demo ? first.google : $('Google Ads').all(),
  metaRaw: demo ? first.meta : $('Meta Ads').all(),
  cfg,
});
const records = extractLeadRecords(demo ? first.leads : $('Leads do CRM').all());
const leads = records.map((r) => normalizeLead(r, { timeZone: cfg.timeZone, stageAliases: cfg.stageAliases, defaultCurrency: cfg.currency }));
const funnel = buildFunnel({ adRows: rows, leads, period, cfg });
return [{ json: { ...renderFunnel({ funnel, period, cfg, demo, errors }), rows: funnel.rows, totals: funnel.totals } }];
