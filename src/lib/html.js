'use strict';
// HTML de e-mail: tabelas e estilos inline, para funcionar no Gmail, Outlook e celular.

const esc = (s) => String(s === null || s === undefined ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const C = {
  text: '#111827', muted: '#6b7280', line: '#e5e7eb', bg: '#f3f4f6', card: '#ffffff',
  good: '#047857', bad: '#b91c1c', neutral: '#374151', accent: '#1d4ed8',
  critical: '#b91c1c', warning: '#b45309', info: '#1d4ed8', banner: '#fef3c7',
};
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

/** Cor do delta: subir é bom para conversões, ruim para CPA. */
function deltaColor(value, goodWhenUp) {
  if (value === null || value === undefined || Math.abs(value) < 0.05) return C.muted;
  if (goodWhenUp === null) return C.neutral;
  return (value > 0) === goodWhenUp ? C.good : C.bad;
}

function layout({ title, subtitle, banner, body, footer, preheader }) {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title></head>
<body style="margin:0;padding:0;background:${C.bg};font-family:${FONT};color:${C.text}">
<span style="display:none;max-height:0;overflow:hidden">${esc(preheader || '')}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.bg}"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:680px;background:${C.card};border:1px solid ${C.line};border-radius:12px">
<tr><td style="padding:24px 24px 8px">
<div style="font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:${C.muted}">${esc(subtitle || '')}</div>
<div style="font-size:22px;font-weight:700;margin-top:4px">${esc(title)}</div>
</td></tr>
${banner ? `<tr><td style="padding:8px 24px"><div style="background:${C.banner};border-radius:8px;padding:10px 12px;font-size:13px">${esc(banner)}</div></td></tr>` : ''}
${body}
<tr><td style="padding:16px 24px 24px;font-size:12px;color:${C.muted};border-top:1px solid ${C.line}">${esc(footer || '')}</td></tr>
</table></td></tr></table></body></html>`;
}

function section(title, inner) {
  return `<tr><td style="padding:16px 24px 4px"><div style="font-size:15px;font-weight:700;margin-bottom:8px">${esc(title)}</div>${inner}</td></tr>`;
}

/** Linha de cartões de KPI. cards: [{ label, value, delta, deltaText, goodWhenUp }] */
function kpis(cards) {
  const width = Math.floor(100 / cards.length);
  const cells = cards.map((c) => `<td width="${width}%" valign="top" style="padding:4px">
<div style="border:1px solid ${C.line};border-radius:10px;padding:12px">
<div style="font-size:12px;color:${C.muted}">${esc(c.label)}</div>
<div style="font-size:20px;font-weight:700;margin-top:2px;white-space:nowrap">${esc(c.value)}</div>
<div style="font-size:12px;margin-top:2px;color:${deltaColor(c.delta, c.goodWhenUp)}">${esc(c.deltaText || '')}</div>
</div></td>`).join('');
  return `<tr><td style="padding:8px 20px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${cells}</tr></table></td></tr>`;
}

/**
 * Tabela simples. columns: [{ label, align }], rows: arrays de células.
 * Célula pode ser string ou { text, color, bold, sub }.
 */
function table(columns, rows, { footerRow } = {}) {
  const th = columns.map((c) => `<th align="${c.align || 'left'}" style="padding:8px 6px;font-size:11px;font-weight:600;color:${C.muted};text-transform:uppercase;letter-spacing:.04em;border-bottom:1px solid ${C.line}">${esc(c.label)}</th>`).join('');
  const cell = (v, i, bold) => {
    const o = v && typeof v === 'object' ? v : { text: v };
    const align = columns[i].align || 'left';
    const sub = o.sub ? `<div style="font-size:11px;color:${o.subColor || C.muted}">${esc(o.sub)}</div>` : '';
    return `<td align="${align}" valign="top" style="padding:8px 6px;font-size:13px;border-bottom:1px solid ${C.line};${o.color ? `color:${o.color};` : ''}${bold || o.bold ? 'font-weight:700;' : ''}${align === 'right' ? 'white-space:nowrap;' : ''}">${esc(o.text)}${sub}</td>`;
  };
  const body = rows.map((r) => `<tr>${r.map((v, i) => cell(v, i)).join('')}</tr>`).join('');
  const foot = footerRow ? `<tr>${footerRow.map((v, i) => cell(v, i, true)).join('')}</tr>` : '';
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>${th}</tr>${body}${foot}</table>`;
}

function list(items) {
  return items.map((it) => {
    const o = typeof it === 'object' ? it : { text: it };
    const tag = o.tag ? `<span style="display:inline-block;font-size:10px;font-weight:700;letter-spacing:.05em;color:#fff;background:${o.tagColor || C.neutral};border-radius:4px;padding:2px 6px;margin-right:6px">${esc(o.tag)}</span>` : '';
    return `<div style="font-size:13px;line-height:1.5;padding:8px 0;border-bottom:1px solid ${C.line}">${tag}${esc(o.text)}</div>`;
  }).join('');
}

/** Barra de progresso (0 a 1+) para o ritmo do orçamento. */
function bar(ratio) {
  const w = Math.max(0, Math.min(100, Math.round((ratio || 0) * 100)));
  const color = ratio > 1 ? C.bad : C.accent;
  return `<div style="height:8px;background:${C.line};border-radius:4px;margin:6px 0 2px"><div style="width:${w}%;height:8px;background:${color};border-radius:4px"></div></div>`;
}

module.exports = { esc, C, layout, section, kpis, table, list, bar, deltaColor };
