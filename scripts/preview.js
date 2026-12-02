'use strict';
// Gera docs/preview/* com os dados de exemplo: o que cada workflow entrega.
// Rode: npm run preview

const fs = require('fs');
const path = require('path');
const { computePeriod } = require('../src/lib/dates');
const { generateDemo, sampleConversionLead } = require('../src/lib/demo');
const { normalizeAll } = require('../src/lib/normalize');
const { buildDailyReport } = require('../src/lib/report');
const { detectAlerts, renderAlerts } = require('../src/lib/alerts');
const { normalizeLead } = require('../src/lib/leads');
const { buildFunnel, renderFunnel } = require('../src/lib/funnel');
const { buildConversionBatch } = require('../src/lib/conversions');

const OUT = path.resolve(__dirname, '..', 'docs', 'preview');
const NOW = new Date('2026-12-02T19:30:00Z');
const cfg = { language: process.env.LANG_PREVIEW || 'pt-BR', timeZone: 'America/Sao_Paulo', currency: 'BRL', monthlyBudget: { google: 30000, meta: 15000 } };

fs.mkdirSync(OUT, { recursive: true });
const write = (name, content) => {
  fs.writeFileSync(path.join(OUT, name), content);
  console.log(`✔ docs/preview/${name}`);
};

const daily = computePeriod('daily', cfg, NOW);
const d = generateDemo(daily);
const dr = buildDailyReport({ ...normalizeAll({ googleRaw: d.google, metaRaw: d.meta, cfg }), period: daily, cfg, demo: true });
write('01-relatorio-diario.html', dr.html);
write('01-relatorio-diario.txt', `${dr.text}\n`);

const ap = computePeriod('alerts', cfg, NOW);
const a = generateDemo(ap);
const alerts = detectAlerts({ rows: normalizeAll({ googleRaw: a.google, metaRaw: a.meta, cfg }).rows, period: ap, cfg });
const ar = renderAlerts({ alerts, cfg, period: ap, demo: true });
write('02-alertas.html', ar.html);
write('02-alertas.txt', `${ar.text}\n`);

const fp = computePeriod('funnel', { ...cfg, lookbackDays: 30 }, NOW);
const f = generateDemo(fp, { withLeads: true });
const funnel = buildFunnel({ adRows: normalizeAll({ googleRaw: f.google, metaRaw: f.meta, cfg }).rows, leads: f.leads.map((l) => normalizeLead(l, cfg)), period: fp, cfg });
const fr = renderFunnel({ funnel, period: fp, cfg, demo: true });
write('03-funil-real.html', fr.html);
write('03-funil-real.txt', `${fr.text}\n`);

const conv = buildConversionBatch([normalizeLead(sampleConversionLead(NOW), cfg)], {
  ...cfg,
  countryIso: 'br',
  googleCustomerId: '123-456-7890',
  googleConversionActions: { mql: '111222333' },
  googleValidateOnly: true,
  metaPixelId: '123456789012345',
  metaEvents: { mql: 'QualifiedLead' },
  metaTestEventCode: 'TEST12345',
}, NOW);
write('04-conversoes-offline.json', `${JSON.stringify({ google: conv.google, meta: conv.meta, results: conv.results }, null, 2)}\n`);
