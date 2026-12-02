'use strict';

function formatter(cfg = {}) {
  const locale = cfg.language === 'en' ? 'en-US' : 'pt-BR';
  const currency = cfg.currency || 'BRL';
  const moneyFmt = new Intl.NumberFormat(locale, { style: 'currency', currency, maximumFractionDigits: 2, minimumFractionDigits: 2 });
  const moneyShortFmt = new Intl.NumberFormat(locale, { style: 'currency', currency, maximumFractionDigits: 0, minimumFractionDigits: 0 });
  const intFmt = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
  const decFmt = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  const dash = '–';

  const money = (v) => (v === null || v === undefined || !Number.isFinite(v) ? dash : moneyFmt.format(v));
  const moneyShort = (v) => {
    if (v === null || v === undefined || !Number.isFinite(v)) return dash;
    return Math.abs(v) >= 1000 ? moneyShortFmt.format(v) : moneyFmt.format(v);
  };
  const int = (v) => (v === null || v === undefined || !Number.isFinite(v) ? dash : intFmt.format(Math.round(v)));
  /** Conversões podem ser fracionadas no Google (atribuição baseada em dados). */
  const conv = (v) => (v === null || v === undefined || !Number.isFinite(v) ? dash : Number.isInteger(Math.round(v * 10) / 10) ? intFmt.format(v) : decFmt.format(v));
  const pct = (v, digits = 0) => (v === null || v === undefined || !Number.isFinite(v) ? dash : `${(v * 100).toFixed(digits).replace('.', locale === 'pt-BR' ? ',' : '.')}%`);
  const ratio = (v) => (v === null || v === undefined || !Number.isFinite(v) ? dash : `${decFmt.format(v)}x`);
  /** +12% / -8% com seta. */
  const delta = (v) => {
    if (v === null || v === undefined || !Number.isFinite(v)) return '';
    const p = Math.round(v * 100);
    if (p === 0) return '= 0%';
    return `${p > 0 ? '▲' : '▼'} ${Math.abs(p)}%`;
  };
  const date = (ymdStr, opts = { weekday: 'short', day: '2-digit', month: '2-digit' }) => {
    if (!ymdStr) return dash;
    const [y, m, d] = ymdStr.split('-').map(Number);
    return new Intl.DateTimeFormat(locale, { ...opts, timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, d)));
  };
  return { locale, currency, money, moneyShort, int, conv, pct, ratio, delta, date };
}

module.exports = { formatter };
