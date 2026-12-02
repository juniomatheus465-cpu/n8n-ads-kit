'use strict';
// Datas sempre no fuso da conta de anúncios, nunca no fuso do servidor do n8n.

const pad = (n) => String(n).padStart(2, '0');

const fmtCache = {};
function partsInTz(date, timeZone) {
  const key = timeZone || 'UTC';
  if (!fmtCache[key]) {
    fmtCache[key] = new Intl.DateTimeFormat('en-US', {
      timeZone: key, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
  }
  const p = {};
  for (const { type, value } of fmtCache[key].formatToParts(date)) p[type] = value;
  return { year: +p.year, month: +p.month, day: +p.day, hour: +p.hour % 24, minute: +p.minute, second: +p.second };
}

function ymd(date, timeZone) {
  const p = partsInTz(date, timeZone);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

function addDays(ymdStr, n) {
  const [y, m, d] = ymdStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** Dias de a até b (b - a). */
function diffDays(a, b) {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
}

const monthStart = (ymdStr) => `${ymdStr.slice(0, 8)}01`;

function daysInMonth(ymdStr) {
  const [y, m] = ymdStr.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

const minYmd = (a, b) => (a < b ? a : b);
const inRange = (d, since, until) => d >= since && d <= until;

/** Diferença em minutos entre o horário local do fuso e o UTC naquele instante. */
function offsetMinutes(date, timeZone) {
  const p = partsInTz(date, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return Math.round((asUtc - Math.floor(date.getTime() / 1000) * 1000) / 60000);
}

function offsetString(date, timeZone) {
  const off = offsetMinutes(date, timeZone);
  const abs = Math.abs(off);
  return `${off < 0 ? '-' : '+'}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

function zonedTimeToUtc(y, mo, d, h, mi, s, timeZone) {
  const guess = Date.UTC(y, mo - 1, d, h, mi, s);
  const off1 = offsetMinutes(new Date(guess), timeZone);
  let t = guess - off1 * 60000;
  const off2 = offsetMinutes(new Date(t), timeZone);
  if (off2 !== off1) t = guess - off2 * 60000;
  return new Date(t);
}

/**
 * Lê datas nos formatos que CRMs costumam mandar:
 * ISO com ou sem fuso, "AAAA-MM-DD HH:mm:ss", "DD/MM/AAAA HH:mm", unix em segundos ou ms.
 * Sem fuso explícito, a data é lida no fuso da conta.
 */
function parseDateTime(value, timeZone) {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === 'number') return Number.isFinite(value) ? new Date(value < 1e12 ? value * 1000 : value) : null;
  const s = String(value).trim();
  if (/^\d{10}(\d{3})?$/.test(s)) return parseDateTime(Number(s), timeZone);

  let y, mo, d, h = 0, mi = 0, se = 0, off = null;
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})?$/i);
  if (m) {
    y = +m[1]; mo = +m[2]; d = +m[3];
    if (m[4]) { h = +m[4]; mi = +m[5]; se = +(m[6] || 0); }
    off = m[7] || null;
  } else {
    m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})(?:[ T,]+(\d{2}):(\d{2})(?::(\d{2}))?)?$/);
    if (!m) {
      const t = Date.parse(s);
      return Number.isNaN(t) ? null : new Date(t);
    }
    d = +m[1]; mo = +m[2]; y = +m[3];
    if (m[4]) { h = +m[4]; mi = +m[5]; se = +(m[6] || 0); }
  }
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || se > 59) return null;
  if (off) {
    const base = Date.UTC(y, mo - 1, d, h, mi, se);
    if (off.toUpperCase() === 'Z') return new Date(base);
    const sign = off[0] === '-' ? -1 : 1;
    const digits = off.slice(1).replace(':', '');
    const minutes = sign * (Number(digits.slice(0, 2)) * 60 + Number(digits.slice(2, 4)));
    return new Date(base - minutes * 60000);
  }
  return zonedTimeToUtc(y, mo, d, h, mi, se, timeZone || 'UTC');
}

/** Formato exigido pelo Google Ads: "2026-12-01 14:03:00-03:00". */
function formatGoogleDateTime(date, timeZone) {
  const p = partsInTz(date, timeZone);
  return `${p.year}-${pad(p.month)}-${pad(p.day)} ${pad(p.hour)}:${pad(p.minute)}:${pad(p.second)}${offsetString(date, timeZone)}`;
}

const GAQL_FIELDS = [
  'segments.date', 'campaign.id', 'campaign.name', 'campaign.status', 'campaign.advertising_channel_type',
  'metrics.cost_micros', 'metrics.impressions', 'metrics.clicks', 'metrics.conversions', 'metrics.conversions_value',
];

function buildGaql(since, until) {
  return `SELECT ${GAQL_FIELDS.join(', ')} FROM campaign WHERE segments.date BETWEEN '${since}' AND '${until}' AND metrics.impressions > 0`;
}

/**
 * Janela de datas de cada workflow.
 * - daily:  ontem + 7 dias anteriores (comparação) + mês de ontem (ritmo do orçamento)
 * - alerts: igual, mas até hoje (para detectar campanha que parou de gastar hoje)
 * - funnel: últimos `lookbackDays` dias completos
 */
function computePeriod(kind, { timeZone = 'America/Sao_Paulo', lookbackDays = 30 } = {}, now = new Date()) {
  const today = ymd(now, timeZone);
  const yesterday = addDays(today, -1);
  const hour = partsInTz(now, timeZone).hour;
  const refDate = yesterday;
  const baselineSince = addDays(refDate, -7);
  const baselineUntil = addDays(refDate, -1);
  let since;
  let until;
  let pacingMonthStart;
  let pacingUntil;
  let daysElapsed;

  if (kind === 'funnel') {
    const days = Math.max(1, Math.min(365, Math.round(Number(lookbackDays) || 30)));
    until = yesterday;
    since = addDays(yesterday, -(days - 1));
  } else if (kind === 'alerts') {
    until = today;
    pacingMonthStart = monthStart(today);
    pacingUntil = yesterday;
    daysElapsed = diffDays(pacingMonthStart, today); // dias completos no mês corrente
    since = minYmd(baselineSince, pacingMonthStart);
  } else {
    until = yesterday;
    pacingMonthStart = monthStart(yesterday);
    pacingUntil = yesterday;
    daysElapsed = diffDays(pacingMonthStart, yesterday) + 1;
    since = minYmd(baselineSince, pacingMonthStart);
  }

  return {
    kind,
    timeZone,
    generatedAt: now.toISOString(),
    hour,
    today,
    yesterday,
    refDate,
    baselineSince,
    baselineUntil,
    since,
    until,
    pacing: pacingMonthStart
      ? { monthStart: pacingMonthStart, until: pacingUntil, daysElapsed, daysInMonth: daysInMonth(pacingMonthStart) }
      : null,
    gaql: buildGaql(since, until),
    metaTimeRange: JSON.stringify({ since, until }),
  };
}

module.exports = {
  pad, partsInTz, ymd, addDays, diffDays, monthStart, daysInMonth, minYmd, inRange,
  offsetMinutes, offsetString, zonedTimeToUtc, parseDateTime, formatGoogleDateTime,
  buildGaql, computePeriod, GAQL_FIELDS,
};
