// Aplica as regras de alerta. Se não houver nada novo, a execução para aqui e ninguém é notificado.
const { normalizeAll } = require('../lib/normalize');
const { detectAlerts, dedupeAlerts, renderAlerts, errorAlerts } = require('../lib/alerts');

const cfg = $('Configuração').first().json;
const period = $('Período').first().json;
const first = $input.first().json;
const demo = first.__demo === true;

const { rows, errors } = normalizeAll({
  googleRaw: demo ? first.google : $('Google Ads').all(),
  metaRaw: demo ? first.meta : $('Meta Ads').all(),
  cfg,
});
const all = [...errorAlerts(errors, cfg, period), ...detectAlerts({ rows, period, cfg })];
// O n8n guarda os alertas já enviados para não repetir (só em execuções de produção).
const alerts = cfg.dedupe === false || demo ? all : dedupeAlerts(all, $getWorkflowStaticData('global'), period.today);
if (!alerts.length) return [];
return [{ json: { ...renderAlerts({ alerts, cfg, period, demo }), alerts } }];
