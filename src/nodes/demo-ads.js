// Gera dados fictícios no formato das APIs. Só roda com demoMode: true.
const { generateDemo } = require('../lib/demo');

const period = $('Período').first().json;
const demo = generateDemo(period, { withLeads: %WITH_LEADS% });
return [{ json: { __demo: true, ...demo } }];
