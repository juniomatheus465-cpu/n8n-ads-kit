// Junta Google + Meta e monta o relatório (e-mail em HTML e texto para Telegram/WhatsApp).
const { normalizeAll } = require('../lib/normalize');
const { buildDailyReport } = require('../lib/report');

const cfg = $('Configuração').first().json;
const period = $('Período').first().json;
const first = $input.first().json;
const demo = first.__demo === true;

const { rows, errors } = normalizeAll({
  googleRaw: demo ? first.google : $('Google Ads').all(),
  metaRaw: demo ? first.meta : $('Meta Ads').all(),
  cfg,
});
return [{ json: buildDailyReport({ rows, period, cfg, errors, demo }) }];
