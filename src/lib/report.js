'use strict';
// Workflow 01: relatório diário (ontem vs média dos 7 dias anteriores + ritmo do orçamento).

const { sum, derive, scale, between, onDate, campaignKey, groupBy, change, campaignInfo } = require('./metrics');
const { translator } = require('./i18n');
const { formatter } = require('./format');
const H = require('./html');

const PLATFORMS = ['google', 'meta'];

/** Orçamento pode ser número (total) ou { google, meta, total }. */
function budgetsFrom(cfg) {
  const b = cfg.monthlyBudget;
  if (typeof b === 'number') return b > 0 ? { total: b } : {};
  const out = {};
  for (const k of ['google', 'meta', 'total']) if (b && Number(b[k]) > 0) out[k] = Number(b[k]);
  return out;
}

function computePacing(rows, period, cfg) {
  const p = period.pacing;
  if (!p || p.daysElapsed < 1) return [];
  const budgets = budgetsFrom(cfg);
  const mtdRows = between(rows, p.monthStart, p.until);
  return Object.entries(budgets).map(([key, budget]) => {
    const mtd = sum(key === 'total' ? mtdRows : mtdRows.filter((r) => r.platform === key)).spend;
    const projected = (mtd / p.daysElapsed) * p.daysInMonth;
    return { key, budget, mtd, projected, used: mtd / budget, projectedRatio: projected / budget, expectedRatio: p.daysElapsed / p.daysInMonth };
  });
}

function buildDailyReport({ rows, period, cfg = {}, errors = [], demo = false }) {
  const t = translator(cfg.language);
  const f = formatter(cfg);
  const minSpend = Number(cfg.minSpend !== undefined ? cfg.minSpend : 50);
  const maxCampaigns = Number(cfg.maxCampaigns || 12);
  const ref = period.refDate;

  const day = onDate(rows, ref);
  const base = between(rows, period.baselineSince, period.baselineUntil);
  const dayT = derive(sum(day));
  const baseT = derive(scale(sum(base), 1 / 7));
  const hasValue = dayT.conversionValue > 0 || baseT.conversionValue > 0;
  const platforms = PLATFORMS.filter((p) => rows.some((r) => r.platform === p));

  const perPlatform = platforms.map((p) => ({
    platform: p,
    day: derive(sum(day.filter((r) => r.platform === p))),
    base: derive(scale(sum(base.filter((r) => r.platform === p)), 1 / 7)),
  }));

  const info = campaignInfo(rows);
  const baseByCamp = groupBy(base, campaignKey);
  const campaigns = [...groupBy(day, campaignKey).entries()]
    .map(([key, rs]) => {
      const d = derive(sum(rs));
      const b = derive(sum(baseByCamp.get(key) || []));
      return { key, ...info.get(key), day: d, baseCpa: b.cpa, cpaChange: change(d.cpa, b.cpa) };
    })
    .sort((a, b) => b.day.spend - a.day.spend);

  const withConv = campaigns.filter((c) => c.day.conversions >= Number(cfg.highlightMinConversions || 2));
  const best = withConv.length >= 2 ? withConv.reduce((a, b) => (b.day.cpa < a.day.cpa ? b : a)) : null;
  const worst = withConv.length >= 2 ? withConv.reduce((a, b) => (b.day.cpa > a.day.cpa ? b : a)) : null;
  const noConv = campaigns.filter((c) => c.day.conversions === 0 && c.day.spend >= minSpend).slice(0, 3);
  const pacing = computePacing(rows, period, cfg);

  const dateLabel = f.date(ref);
  const subject = t('reportSubject', { date: dateLabel, spend: f.moneyShort(dayT.spend), conv: f.conv(dayT.conversions), cpa: f.money(dayT.cpa) });
  const warnings = errors.map((e) => t('fetchError', { platform: t(e.platform), message: e.message }));
  const label = (c) => `${c.campaignName} (${t(c.platform)})`;
  const vs = (v) => (v === null ? t('noBase') : `${f.delta(v)} ${t('vsAvgShort')}`);

  // ---------- HTML ----------
  const cards = [
    { label: t('spend'), value: f.moneyShort(dayT.spend), delta: change(dayT.spend, baseT.spend), goodWhenUp: null },
    { label: t('conversions'), value: f.conv(dayT.conversions), delta: change(dayT.conversions, baseT.conversions), goodWhenUp: true },
    { label: t('cpa'), value: f.money(dayT.cpa), delta: change(dayT.cpa, baseT.cpa), goodWhenUp: false },
    hasValue
      ? { label: t('roas'), value: f.ratio(dayT.roas), delta: change(dayT.roas, baseT.roas), goodWhenUp: true }
      : { label: t('clicks'), value: f.int(dayT.clicks), delta: change(dayT.clicks, baseT.clicks), goodWhenUp: true },
  ].map((c) => ({ ...c, deltaText: vs(c.delta) }));

  let body = '';
  if (warnings.length) body += H.section(t('warnings'), H.list(warnings.map((w) => ({ text: w, tag: '!', tagColor: H.C.warning }))));
  body += H.kpis(cards);

  if (!day.length) {
    body += H.section(t('campaigns'), `<div style="font-size:13px;color:${H.C.muted}">${H.esc(t('noData', { date: dateLabel }))}</div>`);
  } else {
    if (perPlatform.length > 1) {
      body += H.section(t('byPlatform'), H.table(
        [{ label: t('platform') }, { label: t('spend'), align: 'right' }, { label: t('conversions'), align: 'right' }, { label: t('cpa'), align: 'right' }],
        perPlatform.map((p) => {
          const ch = change(p.day.cpa, p.base.cpa);
          return [t(p.platform), f.money(p.day.spend), f.conv(p.day.conversions),
            { text: f.money(p.day.cpa), sub: vs(ch), subColor: H.deltaColor(ch, false) }];
        }),
      ));
    }

    const shown = campaigns.slice(0, maxCampaigns);
    const rest = campaigns.slice(maxCampaigns);
    const rowsHtml = shown.map((c) => [
      { text: c.campaignName, sub: t(c.platform) },
      f.money(c.day.spend),
      f.conv(c.day.conversions),
      { text: f.money(c.day.cpa), sub: c.day.cpa === null ? '' : vs(c.cpaChange), subColor: H.deltaColor(c.cpaChange, false) },
    ]);
    if (rest.length) {
      const r = derive(sum(rest.map((c) => c.day)));
      rowsHtml.push([{ text: t('others', { n: rest.length }) }, f.money(r.spend), f.conv(r.conversions), f.money(r.cpa)]);
    }
    body += H.section(t('campaigns'), H.table(
      [{ label: t('campaign') }, { label: t('spend'), align: 'right' }, { label: t('conversions'), align: 'right' }, { label: t('cpa'), align: 'right' }],
      rowsHtml,
      { footerRow: [t('total'), f.money(dayT.spend), f.conv(dayT.conversions), f.money(dayT.cpa)] },
    ));
  }

  const highlights = [];
  if (best) highlights.push({ tag: t('bestCpa'), tagColor: H.C.good, text: `${label(best)}: ${f.money(best.day.cpa)}` });
  if (worst && worst !== best) highlights.push({ tag: t('worstCpa'), tagColor: H.C.bad, text: `${label(worst)}: ${f.money(worst.day.cpa)}` });
  for (const c of noConv) highlights.push({ tag: t('noConv'), tagColor: H.C.warning, text: `${label(c)}: ${f.money(c.day.spend)}` });
  if (highlights.length) body += H.section(t('highlights'), H.list(highlights));

  if (pacing.length) {
    const inner = pacing.map((p) => `<div style="margin-bottom:12px">
<div style="font-size:13px"><b>${H.esc(t(p.key))}</b>: ${H.esc(f.money(p.mtd))} / ${H.esc(f.money(p.budget))} · ${H.esc(t('projected'))}: <b style="color:${p.projectedRatio > 1.1 ? H.C.bad : p.projectedRatio < 0.8 ? H.C.warning : H.C.good}">${H.esc(f.money(p.projected))}</b> (${H.esc(f.pct(p.projectedRatio))})</div>
${H.bar(p.used)}</div>`).join('');
    body += H.section(t('pacingTitle'), inner);
  }

  const html = H.layout({
    title: `${t('reportTitle')} · ${dateLabel}`,
    subtitle: platforms.map((p) => t(p)).join(' + ') || t('reportTitle'),
    banner: demo ? t('demoBanner') : null,
    preheader: subject,
    body,
    footer: t('footer'),
  });

  // ---------- Texto (Telegram / WhatsApp) ----------
  const lines = [];
  if (demo) lines.push(`(${t('demoBanner')})`, '');
  lines.push(`📊 ${t('reportTitle')} · ${dateLabel}`, '');
  lines.push(`${t('spend')}: ${f.money(dayT.spend)} (${vs(change(dayT.spend, baseT.spend))})`);
  lines.push(`${t('conversions')}: ${f.conv(dayT.conversions)} (${vs(change(dayT.conversions, baseT.conversions))})`);
  lines.push(`${t('cpa')}: ${f.money(dayT.cpa)} (${vs(change(dayT.cpa, baseT.cpa))})`);
  if (hasValue) lines.push(`${t('roas')}: ${f.ratio(dayT.roas)}`);
  if (perPlatform.length > 1) {
    lines.push('');
    for (const p of perPlatform) lines.push(`• ${t(p.platform)}: ${f.money(p.day.spend)} · ${f.conv(p.day.conversions)} conv · ${t('cpa')} ${f.money(p.day.cpa)}`);
  }
  if (highlights.length) {
    lines.push('');
    for (const h of highlights) lines.push(`${h.tagColor === H.C.good ? '🏆' : h.tagColor === H.C.bad ? '⚠️' : '💸'} ${h.tag}: ${h.text}`);
  }
  if (pacing.length) lines.push('');
  for (const p of pacing) lines.push(`🎯 ${t(p.key)}: ${f.money(p.mtd)} / ${f.money(p.budget)} · ${t('projected')} ${f.money(p.projected)}`);
  if (warnings.length) lines.push('');
  for (const w of warnings) lines.push(`❗ ${w}`);

  return {
    subject,
    html,
    text: lines.join('\n'),
    summary: {
      date: ref,
      demo,
      total: dayT,
      baselineDailyAverage: baseT,
      platforms: perPlatform,
      campaigns: campaigns.map((c) => ({ platform: c.platform, campaignId: c.campaignId, campaignName: c.campaignName, ...c.day, baselineCpa: c.baseCpa })),
      pacing,
      warnings,
    },
  };
}

module.exports = { buildDailyReport, computePacing, budgetsFrom };
