'use strict';
// Workflow 03: funil real. Cruza o gasto das campanhas com o que aconteceu com os leads no CRM.

const { sum, between, campaignKey, groupBy, campaignInfo, div } = require('./metrics');
const { ymd, inRange } = require('./dates');
const { STAGE_RANK, leadPlatform, normText } = require('./leads');
const { translator } = require('./i18n');
const { formatter } = require('./format');
const H = require('./html');

const slug = (s) => normText(s || '').replace(/\s+/g, '');

/** Índice para casar utm_campaign com campanha: por ID, nome exato ou nome contido. */
function buildCampaignIndex(info) {
  const entries = [...info.entries()].map(([key, c]) => ({ key, ...c, slug: slug(c.campaignName) }));
  return {
    match(utmCampaign, platform) {
      if (!utmCampaign) return null;
      const u = String(utmCampaign).trim();
      const us = slug(u);
      const pool = platform && platform !== 'other' ? entries.filter((e) => e.platform === platform) : entries;
      const byId = pool.filter((e) => e.campaignId && e.campaignId === u);
      if (byId.length === 1) return byId[0];
      if (!us) return null;
      const exact = pool.filter((e) => e.slug === us);
      if (exact.length === 1) return exact[0];
      const partial = pool.filter((e) => e.slug.length >= 4 && us.length >= 4 && (us.includes(e.slug) || e.slug.includes(us)));
      if (partial.length === 1) return partial[0];
      if (partial.length > 1) return partial.slice().sort((a, b) => b.slug.length - a.slug.length)[0];
      return null;
    },
  };
}

const emptyFunnel = () => ({ leads: 0, mql: 0, sql: 0, sales: 0, revenue: 0 });

function countLead(acc, lead) {
  const rank = STAGE_RANK[lead.stage] || 0;
  acc.leads += 1;
  if (rank >= 1) acc.mql += 1;
  if (rank >= 2) acc.sql += 1;
  if (rank >= 3) {
    acc.sales += 1;
    acc.revenue += lead.value || 0;
  }
}

function finish(row) {
  return {
    ...row,
    cpl: div(row.spend, row.leads),
    cpmql: div(row.spend, row.mql),
    cpsql: div(row.spend, row.sql),
    cpsale: div(row.spend, row.sales),
    roas: row.spend > 0 && row.revenue > 0 ? row.revenue / row.spend : null,
    mqlRate: div(row.mql, row.leads),
  };
}

/**
 * @param adRows linhas normalizadas (normalize.js)
 * @param leads  leads normalizados (leads.normalizeLead)
 */
function buildFunnel({ adRows, leads, period, cfg = {} }) {
  const tz = cfg.timeZone || period.timeZone || 'America/Sao_Paulo';
  const ads = between(adRows, period.since, period.until);
  const info = campaignInfo(ads);
  const index = buildCampaignIndex(info);
  const spendBy = groupBy(ads, campaignKey);

  const buckets = new Map();
  const bucket = (key, base) => {
    if (!buckets.has(key)) buckets.set(key, { key, ...base, spend: 0, platformConversions: 0, ...emptyFunnel() });
    return buckets.get(key);
  };
  for (const [key, rs] of spendBy) {
    const s = sum(rs);
    const b = bucket(key, info.get(key));
    b.spend = s.spend;
    b.platformConversions = s.conversions;
  }

  let considered = 0;
  let noTracking = 0;
  for (const lead of leads) {
    if (lead.createdAt && !inRange(ymd(lead.createdAt, tz), period.since, period.until)) continue;
    considered += 1;
    let platform = leadPlatform(lead);
    let match = index.match(lead.utmCampaign, platform);
    if (match && platform === 'other') platform = match.platform; // utm_source faltando, mas a campanha é conhecida
    if (platform === 'other' && !lead.utmSource && !lead.utmCampaign) noTracking += 1;
    let b;
    if (match) b = bucket(match.key, info.get(match.key));
    else if (platform === 'other') b = bucket('other', { platform: 'other', campaignId: '', campaignName: null });
    else b = bucket(`${platform}:__unmatched`, { platform, campaignId: '', campaignName: null, unmatched: true });
    countLead(b, lead);
  }

  const rows = [...buckets.values()].map(finish).sort((a, b) => b.spend - a.spend || b.leads - a.leads);
  const totals = {};
  for (const p of ['google', 'meta', 'other']) {
    const rs = rows.filter((r) => r.platform === p);
    if (!rs.length) continue;
    const acc = { platform: p, spend: 0, platformConversions: 0, ...emptyFunnel() };
    for (const r of rs) for (const k of ['spend', 'platformConversions', 'leads', 'mql', 'sql', 'sales', 'revenue']) acc[k] += r[k];
    totals[p] = finish(acc);
  }
  const all = { platform: 'total', spend: 0, platformConversions: 0, ...emptyFunnel() };
  for (const r of rows) for (const k of ['spend', 'platformConversions', 'leads', 'mql', 'sql', 'sales', 'revenue']) all[k] += r[k];
  totals.total = finish(all);

  return { rows, totals, considered, noTracking, insights: computeInsights({ rows, totals, considered, noTracking, cfg }) };
}

function computeInsights({ rows, totals, considered, noTracking, cfg }) {
  const minLeads = Number(cfg.funnelMinLeads || 10);
  const out = [];
  const camps = rows.filter((r) => r.platform !== 'other' && !r.unmatched && r.spend > 0);
  const avgRate = totals.total.mqlRate;

  const qualified = camps.filter((r) => r.leads >= minLeads && r.cpl !== null);
  if (qualified.length >= 2 && avgRate) {
    const cheapest = qualified.reduce((a, b) => (b.cpl < a.cpl ? b : a));
    if (cheapest.mqlRate !== null && cheapest.mqlRate < avgRate * 0.5) {
      out.push({ type: 'cheap_low_quality', row: cheapest, avgRate });
    }
  }
  const withMql = camps.filter((r) => r.mql >= 3);
  if (withMql.length >= 2) out.push({ type: 'best_cpmql', row: withMql.reduce((a, b) => (b.cpmql < a.cpmql ? b : a)) });

  const avgCpmql = totals.total.cpmql;
  const threshold = Math.max(Number(cfg.minSpend || 50), avgCpmql || 0);
  camps.filter((r) => r.mql === 0 && r.spend >= threshold).slice(0, 3).forEach((row) => out.push({ type: 'spend_no_mql', row }));

  for (const p of ['google', 'meta']) {
    const tp = totals[p];
    if (!tp || tp.platformConversions < 10 || tp.leads < 10) continue;
    const gap = (tp.platformConversions - tp.leads) / Math.max(tp.leads, tp.platformConversions);
    if (Math.abs(gap) >= 0.3) out.push({ type: 'tracking_gap', platform: p, platformConv: tp.platformConversions, crmLeads: tp.leads, gap });
  }
  if (considered >= 10 && noTracking / considered >= 0.15) out.push({ type: 'unattributed', share: noTracking / considered });
  return out;
}

function renderFunnel({ funnel, period, cfg = {}, demo = false, errors = [] }) {
  const t = translator(cfg.language);
  const f = formatter(cfg);
  const name = (r) => (r.platform === 'other' ? t('other') : r.unmatched ? `${t(r.platform)} · ${t('unmatched')}` : r.campaignName);
  const label = (r) => `${name(r)} (${t(r.platform)})`;
  const tot = funnel.totals.total;
  const subject = `🧭 ${t('funnelSubject', { since: f.date(period.since, { day: '2-digit', month: '2-digit' }), until: f.date(period.until, { day: '2-digit', month: '2-digit' }), leads: f.int(tot.leads), mql: f.int(tot.mql), cpmql: f.money(tot.cpmql) })}`;

  const insightText = funnel.insights.map((i) => {
    switch (i.type) {
      case 'cheap_low_quality': return t('insight_cheap_low_quality', { campaign: label(i.row), cpl: f.money(i.row.cpl), rate: f.pct(i.row.mqlRate), avg: f.pct(i.avgRate) });
      case 'best_cpmql': return t('insight_best_cpmql', { campaign: label(i.row), value: f.money(i.row.cpmql) });
      case 'spend_no_mql': return t('insight_spend_no_mql', { campaign: label(i.row), spend: f.money(i.row.spend) });
      case 'tracking_gap': return t('insight_tracking_gap', { platform: t(i.platform), platformConv: f.conv(i.platformConv), crmLeads: f.int(i.crmLeads), pct: f.pct(Math.abs(i.gap)) });
      case 'unattributed': return t('insight_unattributed', { pct: f.pct(i.share) });
      default: return '';
    }
  });
  const warnings = errors.map((e) => t('fetchError', { platform: t(e.platform), message: e.message }));

  const cards = [
    { label: t('spend'), value: f.moneyShort(tot.spend), deltaText: '' },
    { label: t('leads'), value: f.int(tot.leads), deltaText: `${t('cpl')} ${f.money(tot.cpl)}` },
    { label: t('mql'), value: f.int(tot.mql), deltaText: `${t('cpmql')} ${f.money(tot.cpmql)}` },
    tot.revenue > 0
      ? { label: t('sales'), value: f.int(tot.sales), deltaText: `${t('roasReal')} ${f.ratio(tot.roas)}` }
      : { label: t('sales'), value: f.int(tot.sales), deltaText: `${t('cpsale')} ${f.money(tot.cpsale)}` },
  ];

  const maxRows = Number(cfg.maxCampaigns || 15);
  const tableRows = funnel.rows.slice(0, maxRows).map((r) => [
    { text: name(r), sub: `${t(r.platform)}${r.platformConversions ? ` · ${t('platformConv')}: ${f.conv(r.platformConversions)}` : ''}` },
    f.money(r.spend),
    f.int(r.leads),
    { text: f.int(r.mql), sub: f.pct(r.mqlRate) },
    f.int(r.sales),
    f.money(r.cpmql),
    r.revenue > 0 ? f.ratio(r.roas) : f.money(r.cpsale),
  ]);
  const showRoas = tot.revenue > 0;
  let body = '';
  if (warnings.length) body += H.section(t('warnings'), H.list(warnings.map((w) => ({ text: w, tag: '!', tagColor: H.C.warning }))));
  body += H.kpis(cards);
  if (insightText.length) body += H.section(t('insights'), H.list(insightText.map((text) => ({ text }))));
  body += H.section(t('campaigns'), H.table(
    [{ label: t('campaign') }, { label: t('spend'), align: 'right' }, { label: t('leads'), align: 'right' }, { label: t('mql'), align: 'right' },
      { label: t('sales'), align: 'right' }, { label: t('cpmql'), align: 'right' }, { label: showRoas ? t('roasReal') : t('cpsale'), align: 'right' }],
    tableRows,
    { footerRow: [t('total'), f.money(tot.spend), f.int(tot.leads), f.int(tot.mql), f.int(tot.sales), f.money(tot.cpmql), showRoas ? f.ratio(tot.roas) : f.money(tot.cpsale)] },
  ));

  const html = H.layout({
    title: t('funnelTitle'),
    subtitle: `${t('period')}: ${f.date(period.since, { day: '2-digit', month: '2-digit', year: 'numeric' })} – ${f.date(period.until, { day: '2-digit', month: '2-digit', year: 'numeric' })}`,
    banner: demo ? t('demoBanner') : null,
    preheader: subject,
    body,
    footer: t('footer'),
  });

  const lines = [
    ...(demo ? [`(${t('demoBanner')})`, ''] : []),
    subject, '',
    `${t('spend')}: ${f.money(tot.spend)}`,
    `${t('leads')}: ${f.int(tot.leads)} · ${t('cpl')} ${f.money(tot.cpl)}`,
    `${t('mql')}: ${f.int(tot.mql)} (${f.pct(tot.mqlRate)}) · ${t('cpmql')} ${f.money(tot.cpmql)}`,
    `${t('sales')}: ${f.int(tot.sales)} · ${t('cpsale')} ${f.money(tot.cpsale)}${showRoas ? ` · ${t('roasReal')} ${f.ratio(tot.roas)}` : ''}`,
  ];
  if (insightText.length) lines.push('', ...insightText.map((s) => `💡 ${s}`));
  if (warnings.length) lines.push('', ...warnings.map((w) => `❗ ${w}`));

  return { subject, html, text: lines.join('\n') };
}

module.exports = { buildFunnel, renderFunnel, buildCampaignIndex };
