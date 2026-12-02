'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { computePeriod, addDays } = require('../src/lib/dates');
const { detectAlerts, dedupeAlerts, renderAlerts } = require('../src/lib/alerts');
const { buildDailyReport } = require('../src/lib/report');
const { buildFunnel, buildCampaignIndex } = require('../src/lib/funnel');
const { normalizeLead } = require('../src/lib/leads');
const { campaignInfo } = require('../src/lib/metrics');

const NOW = new Date('2026-12-10T18:00:00Z'); // 15h em São Paulo
const period = computePeriod('alerts', { timeZone: 'America/Sao_Paulo' }, NOW);

/** Gera linhas diárias de uma campanha; `override(date)` muda dias específicos. */
function series({ platform = 'google', id, name, spend, conversions, status = 'ENABLED', since = '2026-12-01', until = period.today, override = () => ({}) }) {
  const rows = [];
  for (let d = since; d <= until; d = addDays(d, 1)) {
    const o = override(d) || {};
    if (o.skip) continue;
    rows.push({ platform, date: d, campaignId: id, campaignName: name, status, channel: null, spend, impressions: 1000, clicks: 50, conversions, conversionValue: 0, ...o });
  }
  return rows;
}

const rulesOf = (alerts) => alerts.map((a) => `${a.rule}:${a.campaignName || a.platform}`).sort();

test('campanha estável não gera alerta', () => {
  const rows = series({ id: '1', name: 'Estável', spend: 100, conversions: 4 });
  assert.deepEqual(detectAlerts({ rows, period }), []);
});

test('CPA disparou: atenção e crítico', () => {
  const warn = series({ id: '1', name: 'A', spend: 100, conversions: 4, override: (d) => (d === period.refDate ? { conversions: 2.5 } : null) });
  const crit = series({ id: '2', name: 'B', spend: 100, conversions: 4, override: (d) => (d === period.refDate ? { conversions: 1 } : null) });
  const alerts = detectAlerts({ rows: [...warn, ...crit], period });
  const a = alerts.find((x) => x.campaignName === 'A');
  const b = alerts.find((x) => x.campaignName === 'B');
  assert.equal(a.rule, 'cpa_spike');
  assert.equal(a.severity, 'warning');
  assert.equal(b.severity, 'critical');
  assert.equal(alerts[0].severity, 'critical'); // críticos primeiro
  assert.match(b.message, /^B \(Google Ads\): CPA de ontem foi R\$\s?100,00, 300% acima da média de 7 dias \(R\$\s?25,00\)\.$/);
});

test('gastou sem converter, gasto explodiu e campanha parou hoje', () => {
  const zero = series({ id: '1', name: 'Zero', spend: 100, conversions: 2, override: (d) => (d === period.refDate ? { conversions: 0 } : null) });
  const spike = series({ id: '2', name: 'Spike', spend: 100, conversions: 10, override: (d) => (d === period.refDate ? { spend: 250, conversions: 25 } : null) });
  const stopped = series({ platform: 'meta', id: '3', name: 'Parou', spend: 100, conversions: 4, status: null, override: (d) => (d === period.today ? { skip: true } : null) });
  const paused = series({ id: '4', name: 'Pausada', spend: 100, conversions: 4, status: 'PAUSED', override: (d) => (d === period.today ? { skip: true } : null) });
  const alerts = detectAlerts({ rows: [...zero, ...spike, ...stopped, ...paused], period });
  assert.deepEqual(rulesOf(alerts), ['delivery_stopped:Parou', 'spend_spike:Spike', 'zero_conversions:Zero']);
});

test('"parou hoje" espera o horário configurado', () => {
  const early = computePeriod('alerts', { timeZone: 'America/Sao_Paulo' }, new Date('2026-12-10T12:00:00Z')); // 9h
  const rows = series({ id: '3', name: 'Parou', spend: 100, conversions: 4, until: early.today, override: (d) => (d === early.today ? { skip: true } : null) });
  assert.deepEqual(detectAlerts({ rows, period: early }), []);
  assert.equal(detectAlerts({ rows, period: early, cfg: { alertRules: { deliveryStopHour: 8 } } }).length, 1);
});

test('queda de conversões da conta (tag quebrada)', () => {
  const rows = [
    ...series({ id: '1', name: 'A', spend: 100, conversions: 5, override: (d) => (d === period.refDate ? { conversions: 0 } : null) }),
    ...series({ id: '2', name: 'B', spend: 100, conversions: 5, override: (d) => (d === period.refDate ? { conversions: 1 } : null) }),
  ];
  const alerts = detectAlerts({ rows, period });
  const drop = alerts.find((a) => a.rule === 'conversion_drop');
  assert.ok(drop);
  assert.equal(drop.severity, 'critical');
  assert.equal(drop.platform, 'google');
});

test('ritmo do orçamento', () => {
  const rows = series({ id: '1', name: 'A', spend: 100, conversions: 4, since: '2026-12-01' });
  // 9 dias completos x 100 = 900 → projeção 3.100 no mês
  const over = detectAlerts({ rows, period, cfg: { monthlyBudget: { google: 2500 } } });
  assert.deepEqual(rulesOf(over), ['pacing_over:google']);
  const exhausted = detectAlerts({ rows, period, cfg: { monthlyBudget: { google: 800 } } });
  assert.deepEqual(rulesOf(exhausted), ['budget_exhausted:google']);
  const under = detectAlerts({ rows, period, cfg: { monthlyBudget: { google: 5000 } } });
  assert.deepEqual(rulesOf(under), ['pacing_under:google']);
  assert.deepEqual(detectAlerts({ rows, period, cfg: { monthlyBudget: { google: 3100 } } }), []);
});

test('deduplicação: mesmo alerta não é enviado duas vezes', () => {
  const rows = series({ id: '1', name: 'A', spend: 100, conversions: 4, override: (d) => (d === period.refDate ? { conversions: 1 } : null) });
  const state = {};
  const first = dedupeAlerts(detectAlerts({ rows, period }), state, period.today);
  const second = dedupeAlerts(detectAlerts({ rows, period }), state, period.today);
  assert.equal(first.length, 1);
  assert.equal(second.length, 0);
  state.sentAlerts.old = '2026-10-01';
  dedupeAlerts([], state, period.today);
  assert.equal(state.sentAlerts.old, undefined);
});

test('mensagem de alerta em inglês e HTML sem injeção', () => {
  const rows = series({ id: '1', name: '<script>x</script>', spend: 100, conversions: 4, override: (d) => (d === period.refDate ? { conversions: 1 } : null) });
  const cfg = { language: 'en', currency: 'USD' };
  const alerts = detectAlerts({ rows, period, cfg });
  assert.match(alerts[0].message, /yesterday CPA was \$100\.00/);
  const out = renderAlerts({ alerts, cfg, period });
  assert.ok(!out.html.includes('<script>x'));
  assert.ok(out.html.includes('&lt;script&gt;'));
});

test('relatório diário: totais, comparação e campanhas', () => {
  const p = computePeriod('daily', { timeZone: 'America/Sao_Paulo' }, NOW);
  const rows = [
    ...series({ id: '1', name: 'Marca', spend: 100, conversions: 5, until: p.until }),
    ...series({ platform: 'meta', id: '2', name: 'LAL', spend: 50, conversions: 5, until: p.until, override: (d) => (d === p.refDate ? { spend: 100 } : null) }),
  ];
  const r = buildDailyReport({ rows, period: p, cfg: { monthlyBudget: { google: 3000 } } });
  assert.equal(r.summary.total.spend, 200);
  assert.equal(r.summary.total.conversions, 10);
  assert.equal(r.summary.total.cpa, 20);
  assert.equal(r.summary.baselineDailyAverage.spend, 150);
  assert.equal(r.summary.campaigns.length, 2);
  assert.equal(r.summary.pacing[0].mtd, 900);
  assert.match(r.subject, /R\$\s?200,00 investidos, 10 conversões, CPA R\$\s?20,00/);
  assert.match(r.html, /Ritmo do orçamento do mês/);
  assert.match(r.text, /Investimento: R\$\s?200,00 \(▲ 33% vs méd\. 7d\)/);
});

test('relatório diário mostra erro de API em vez de quebrar', () => {
  const p = computePeriod('daily', { timeZone: 'America/Sao_Paulo' }, NOW);
  const r = buildDailyReport({ rows: [], period: p, errors: [{ platform: 'meta', message: 'token inválido' }] });
  assert.match(r.text, /Meta Ads: não foi possível buscar os dados \(token inválido\)/);
  assert.match(r.html, /Nenhuma campanha teve impressões/);
});

test('funil: liga lead à campanha por ID, nome e nome parcial', () => {
  const ads = [
    { platform: 'google', date: '2026-12-01', campaignId: '111', campaignName: 'Pesquisa | Marca', spend: 300, conversions: 10 },
    { platform: 'google', date: '2026-12-01', campaignId: '222', campaignName: 'PMax | Catálogo', spend: 600, conversions: 12 },
    { platform: 'meta', date: '2026-12-01', campaignId: '333', campaignName: 'Leads | LAL 1%', spend: 200, conversions: 20 },
  ];
  const idx = buildCampaignIndex(campaignInfo(ads));
  assert.equal(idx.match('111', 'google').campaignName, 'Pesquisa | Marca');
  assert.equal(idx.match('pesquisa-marca', 'google').campaignId, '111');
  assert.equal(idx.match('pmax_catalogo_v2', 'google').campaignId, '222');
  assert.equal(idx.match('Leads | LAL 1%', 'google'), null);
  assert.equal(idx.match('Leads | LAL 1%', 'other').campaignId, '333');

  const raw = [
    { email: 'a@x.com', gclid: 'g1', utm_campaign: '111', etapa: 'Ganho', valor: '3000', criado_em: '2026-12-01' },
    { email: 'b@x.com', gclid: 'g2', utm_campaign: 'pesquisa-marca', etapa: 'Qualificado', criado_em: '2026-12-01' },
    { email: 'c@x.com', gclid: 'g3', utm_campaign: 'pmax_catalogo_v2', etapa: 'Novo', criado_em: '2026-12-01' },
    { email: 'd@x.com', utm_campaign: 'Leads | LAL 1%', etapa: 'Agendado', criado_em: '2026-12-01' },
    { email: 'e@x.com', gclid: 'g5', utm_campaign: 'campanha-antiga', criado_em: '2026-12-01' },
    { email: 'f@x.com', utm_source: 'indicacao', criado_em: '2026-12-01' },
    { email: 'g@x.com', gclid: 'g7', utm_campaign: '111', criado_em: '2026-10-01' }, // fora do período
  ];
  const leads = raw.map((r) => normalizeLead(r));
  const p = { since: '2026-11-25', until: '2026-12-01', timeZone: 'America/Sao_Paulo' };
  const f = buildFunnel({ adRows: ads, leads, period: p });
  const byName = Object.fromEntries(f.rows.map((r) => [r.campaignName || r.key, r]));
  assert.equal(byName['Pesquisa | Marca'].leads, 2);
  assert.equal(byName['Pesquisa | Marca'].mql, 2);
  assert.equal(byName['Pesquisa | Marca'].sales, 1);
  assert.equal(byName['Pesquisa | Marca'].revenue, 3000);
  assert.equal(byName['Pesquisa | Marca'].cpmql, 150);
  assert.equal(byName['Pesquisa | Marca'].roas, 10);
  assert.equal(byName['PMax | Catálogo'].leads, 1);
  assert.equal(byName['PMax | Catálogo'].mql, 0);
  assert.equal(byName['Leads | LAL 1%'].sql, 1);
  assert.equal(byName['google:__unmatched'].leads, 1);
  assert.equal(byName.other.leads, 1);
  assert.equal(f.considered, 6);
  assert.equal(f.totals.total.leads, 6);
  assert.equal(f.totals.total.spend, 1100);
  assert.equal(f.totals.google.leads, 4);
});
