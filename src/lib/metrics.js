'use strict';

const { inRange } = require('./dates');

const EMPTY = () => ({ spend: 0, impressions: 0, clicks: 0, conversions: 0, conversionValue: 0 });

function sum(rows) {
  const t = EMPTY();
  for (const r of rows) {
    t.spend += r.spend || 0;
    t.impressions += r.impressions || 0;
    t.clicks += r.clicks || 0;
    t.conversions += r.conversions || 0;
    t.conversionValue += r.conversionValue || 0;
  }
  return t;
}

const div = (a, b) => (b > 0 ? a / b : null);

/** Acrescenta CPA, CTR, CPC e ROAS. */
function derive(t) {
  return {
    ...t,
    cpa: t.conversions > 0 ? t.spend / t.conversions : null,
    ctr: div(t.clicks, t.impressions),
    cpc: div(t.spend, t.clicks),
    roas: t.spend > 0 && t.conversionValue > 0 ? t.conversionValue / t.spend : null,
  };
}

function scale(t, factor) {
  const out = {};
  for (const k of Object.keys(t)) out[k] = t[k] * factor;
  return out;
}

const between = (rows, since, until) => rows.filter((r) => r.date && inRange(r.date, since, until));
const onDate = (rows, date) => rows.filter((r) => r.date === date);

const campaignKey = (r) => `${r.platform}:${r.campaignId || r.campaignName}`;

function groupBy(rows, keyFn) {
  const map = new Map();
  for (const r of rows) {
    const k = keyFn(r);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(r);
  }
  return map;
}

/** Variação relativa: 0.25 = +25%. Nulo quando não há base. */
function change(current, base) {
  if (current === null || current === undefined || base === null || base === undefined || base === 0) return null;
  return (current - base) / base;
}

/** Último nome/status conhecido de cada campanha (o nome pode ter mudado no período). */
function campaignInfo(rows) {
  const info = new Map();
  const sorted = rows.slice().sort((a, b) => (a.date < b.date ? -1 : 1));
  for (const r of sorted) {
    info.set(campaignKey(r), { platform: r.platform, campaignId: r.campaignId, campaignName: r.campaignName, status: r.status, channel: r.channel });
  }
  return info;
}

module.exports = { sum, derive, scale, between, onDate, campaignKey, groupBy, change, campaignInfo, div };
