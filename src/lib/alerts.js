'use strict';
// Workflow 02: alertas. Cada regra compara ontem com a média dos 7 dias anteriores.

const { sum, derive, between, onDate, campaignKey, groupBy, campaignInfo } = require('./metrics');
const { computePacing } = require('./report');
const { diffDays } = require('./dates');
const { translator } = require('./i18n');
const { formatter } = require('./format');
const H = require('./html');

const DEFAULT_ALERT_RULES = {
  minSpend: 50,               // abaixo disso, campanha é pequena demais para alertar
  cpaIncrease: 0.5,           // CPA 50% acima da média = atenção
  cpaCritical: 1.0,           // CPA 100% acima da média = crítico
  minBaselineConversions: 3,  // precisa de pelo menos 3 conversões na semana para ter média confiável
  zeroConvSpendFactor: 1.5,   // gastou 1,5x o CPA médio sem converter
  spendSpike: 1.0,            // gasto 100% acima da média diária
  deliveryStopHour: 11,       // só checa "parou de gastar hoje" a partir das 11h
  conversionDrop: 0.8,        // conversões da conta caíram 80% ou mais
  minDailyConversions: 3,     // média mínima de conversões/dia para a regra de queda
  pacingOver: 0.1,            // projeção 10% acima do orçamento
  pacingUnder: 0.2,           // projeção 20% abaixo do orçamento
  pacingMinDays: 3,           // espera 3 dias do mês antes de projetar
};

const SEVERITY_ORDER = { critical: 0, warning: 1, info: 2 };
const INACTIVE = ['PAUSED', 'REMOVED'];

function detectAlerts({ rows, period, cfg = {} }) {
  const rules = {
    ...DEFAULT_ALERT_RULES,
    ...(cfg.minSpend !== undefined && cfg.minSpend !== '' ? { minSpend: Number(cfg.minSpend) } : {}),
    ...(cfg.alertRules || {}),
  };
  const t = translator(cfg.language);
  const f = formatter(cfg);
  const ref = period.refDate;
  const alerts = [];
  const add = (rule, severity, scope, data, idDate) => {
    const platformName = t(scope.platform);
    alerts.push({
      id: `${rule}|${scope.platform}|${scope.campaignId || 'account'}|${idDate || ref}`,
      rule,
      severity,
      platform: scope.platform,
      campaignId: scope.campaignId || null,
      campaignName: scope.campaignName || null,
      data,
      message: t(`rule_${rule}`, { ...data.formatted, campaign: scope.campaignName, platform: platformName }),
    });
  };

  const info = campaignInfo(rows);
  const dayBy = groupBy(onDate(rows, ref), campaignKey);
  const baseBy = groupBy(between(rows, period.baselineSince, period.baselineUntil), campaignKey);
  const todayBy = groupBy(period.kind === 'alerts' ? onDate(rows, period.today) : [], campaignKey);

  for (const [key, c] of info) {
    const y = derive(sum(dayBy.get(key) || []));
    const b = derive(sum(baseBy.get(key) || []));
    const baseAvgSpend = b.spend / 7;
    const scope = c;

    if (y.spend >= rules.minSpend && y.conversions > 0 && b.cpa && b.conversions >= rules.minBaselineConversions
      && y.cpa >= b.cpa * (1 + rules.cpaIncrease)) {
      const inc = y.cpa / b.cpa - 1;
      add('cpa_spike', inc >= rules.cpaCritical ? 'critical' : 'warning', scope,
        { cpa: y.cpa, baseCpa: b.cpa, increase: inc, formatted: { cpa: f.money(y.cpa), base: f.money(b.cpa), pct: f.pct(inc) } });
    }

    if (y.conversions === 0 && b.conversions > 0 && y.spend >= Math.max(rules.minSpend, (b.cpa || 0) * rules.zeroConvSpendFactor)) {
      add('zero_conversions', 'warning', scope,
        { spend: y.spend, baseCpa: b.cpa, formatted: { spend: f.money(y.spend), base: f.money(b.cpa) } });
    }

    if (baseAvgSpend >= rules.minSpend && y.spend >= baseAvgSpend * (1 + rules.spendSpike)) {
      const inc = y.spend / baseAvgSpend - 1;
      add('spend_spike', 'warning', scope,
        { spend: y.spend, baseAvgSpend, increase: inc, formatted: { spend: f.money(y.spend), base: f.money(baseAvgSpend), pct: f.pct(inc) } });
    }

    if (period.kind === 'alerts' && period.hour >= rules.deliveryStopHour && y.spend >= rules.minSpend
      && !INACTIVE.includes(c.status) && sum(todayBy.get(key) || []).spend === 0) {
      add('delivery_stopped', 'critical', scope, { spend: y.spend, formatted: { spend: f.money(y.spend) } }, period.today);
    }
  }

  // Nível de conta: queda brusca de conversões costuma ser tag/pixel quebrado.
  for (const platform of ['google', 'meta']) {
    const pRows = rows.filter((r) => r.platform === platform);
    if (!pRows.length) continue;
    const y = sum(onDate(pRows, ref));
    const avg = sum(between(pRows, period.baselineSince, period.baselineUntil)).conversions / 7;
    if (avg >= rules.minDailyConversions && y.conversions <= avg * (1 - rules.conversionDrop)) {
      add('conversion_drop', 'critical', { platform }, { conversions: y.conversions, baseAvg: avg, formatted: { conv: f.conv(y.conversions), base: f.conv(avg) } });
    }
  }

  // Ritmo do orçamento do mês.
  const month = period.pacing ? period.pacing.monthStart.slice(0, 7) : null;
  if (period.pacing && period.pacing.daysElapsed >= rules.pacingMinDays) {
    for (const p of computePacing(rows, period, cfg)) {
      const scope = { platform: p.key };
      const formatted = { budget: f.money(p.budget), mtd: f.money(p.mtd), projected: f.money(p.projected), pct: f.pct(Math.abs(p.projectedRatio - 1)) };
      if (p.mtd >= p.budget) add('budget_exhausted', 'critical', scope, { ...p, formatted }, month);
      else if (p.projectedRatio > 1 + rules.pacingOver) add('pacing_over', 'warning', scope, { ...p, formatted }, month);
      else if (p.projectedRatio < 1 - rules.pacingUnder && period.pacing.daysElapsed >= 5) add('pacing_under', 'info', scope, { ...p, formatted }, month);
    }
  }

  return alerts.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
}

/**
 * Não repete o mesmo alerta. `state` é o $getWorkflowStaticData('global') do n8n
 * (persiste entre execuções de produção).
 */
function dedupeAlerts(alerts, state, today, keepDays = 35) {
  if (!state.sentAlerts || typeof state.sentAlerts !== 'object') state.sentAlerts = {};
  const sent = state.sentAlerts;
  const fresh = alerts.filter((a) => !sent[a.id]);
  for (const a of fresh) sent[a.id] = today;
  for (const [id, d] of Object.entries(sent)) if (diffDays(d, today) > keepDays) delete sent[id];
  return fresh;
}

function renderAlerts({ alerts, cfg = {}, period, demo = false }) {
  const t = translator(cfg.language);
  const critical = alerts.filter((a) => a.severity === 'critical').length;
  const subject = `${critical ? '🚨' : '⚠️'} ${t('alertsSubject', { n: alerts.length, critical })}`;
  const color = { critical: H.C.critical, warning: H.C.warning, info: H.C.info };
  const items = alerts.map((a) => ({ tag: t(a.severity), tagColor: color[a.severity], text: a.message }));
  const body = H.section(t('alertsTitle'), H.list(items));
  const html = H.layout({
    title: t('alertsTitle'),
    subtitle: period ? `${period.today} · ${String(period.hour).padStart(2, '0')}h` : '',
    banner: demo ? t('demoBanner') : null,
    preheader: alerts[0] ? alerts[0].message : '',
    body,
    footer: t('footer'),
  });
  const icon = { critical: '🔴', warning: '🟠', info: '🔵' };
  const text = [
    ...(demo ? [`(${t('demoBanner')})`, ''] : []),
    subject,
    '',
    ...alerts.map((a) => `${icon[a.severity]} ${a.message}`),
  ].join('\n');
  return { subject, html, text };
}

/** Falha ao buscar dados também vira alerta (e entra na deduplicação). */
function errorAlerts(errors, cfg = {}, period = {}) {
  const t = translator(cfg.language);
  return errors.map((e) => ({
    id: `fetch_error|${e.platform}|${period.today || ''}`,
    rule: 'fetch_error',
    severity: 'critical',
    platform: e.platform,
    campaignId: null,
    campaignName: null,
    data: { message: e.message },
    message: t('fetchError', { platform: t(e.platform), message: e.message }),
  }));
}

module.exports = { detectAlerts, dedupeAlerts, renderAlerts, errorAlerts, DEFAULT_ALERT_RULES };
