'use strict';
// Dados fictícios no mesmo formato das APIs reais, para testar o kit sem credenciais.
// Já vêm com problemas plantados para os alertas e o funil terem o que mostrar.

const { addDays } = require('./dates');

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const seedOf = (s) => [...String(s)].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7);

const DEMO_CAMPAIGNS = [
  { platform: 'google', id: '20481001', name: 'Pesquisa | Marca', channel: 'SEARCH', spend: 120, cpa: 18, cpc: 1.1, ctr: 0.12, mql: 0.55, sale: 0.3, ticket: 4200 },
  { platform: 'google', id: '20481002', name: 'Pesquisa | Genérica | Fundo de funil', channel: 'SEARCH', spend: 380, cpa: 62, cpc: 3.4, ctr: 0.06, mql: 0.42, sale: 0.22, ticket: 5200 },
  { platform: 'google', id: '20481003', name: 'PMax | Catálogo completo', channel: 'PERFORMANCE_MAX', spend: 260, cpa: 48, cpc: 0.9, ctr: 0.015, mql: 0.25, sale: 0.15, ticket: 3900 },
  { platform: 'google', id: '20481004', name: 'Pesquisa | Concorrentes', channel: 'SEARCH', spend: 140, cpa: 70, cpc: 4.2, ctr: 0.04, mql: 0.35, sale: 0.18, ticket: 5000, anomaly: 'cpa_spike' },
  { platform: 'meta', id: '120210000000001', name: 'Leads | Formulário nativo | Aberto', channel: 'OUTCOME_LEADS', spend: 220, cpa: 14, cpc: 0.7, ctr: 0.012, mql: 0.1, sale: 0.1, ticket: 3500 },
  { platform: 'meta', id: '120210000000002', name: 'Conversão | Remarketing 30d', channel: 'OUTCOME_SALES', spend: 90, cpa: 35, cpc: 1.3, ctr: 0.018, mql: 0.45, sale: 0.25, ticket: 4800, anomaly: 'zero_conversions' },
  { platform: 'meta', id: '120210000000003', name: 'Leads | Lookalike 1% clientes', channel: 'OUTCOME_LEADS', spend: 180, cpa: 31, cpc: 1.0, ctr: 0.011, mql: 0.38, sale: 0.2, ticket: 4600, anomaly: 'delivery_stopped' },
];

const FIRST = ['Ana', 'Bruno', 'Carla', 'Diego', 'Elisa', 'Felipe', 'Gabriela', 'Heitor', 'Isabela', 'João', 'Larissa', 'Marcos', 'Natália', 'Otávio', 'Paula', 'Rafael', 'Sofia', 'Tiago'];
const LAST = ['Almeida', 'Barbosa', 'Costa', 'Dias', 'Ferreira', 'Gomes', 'Lima', 'Martins', 'Oliveira', 'Pereira', 'Rocha', 'Souza'];

function weekdayFactor(ymdStr) {
  const dow = new Date(`${ymdStr}T12:00:00Z`).getUTCDay();
  return dow === 0 || dow === 6 ? 0.75 : 1;
}

/**
 * @param period saída de dates.computePeriod
 * @returns {{ google: object[], meta: object[], leads: object[] }} no formato cru das APIs / de um CRM
 */
function generateDemo(period, { withLeads = false } = {}) {
  const rand = rng(seedOf(`${period.since}|${period.until}`));
  const googleResults = [];
  const metaData = [];
  const leads = [];
  let leadSeq = 1000;

  for (let d = period.since; d <= period.until; d = addDays(d, 1)) {
    const isToday = d === period.today;
    const fraction = isToday ? Math.min(1, Math.max(0.1, period.hour / 24)) : 1;
    for (const c of DEMO_CAMPAIGNS) {
      if (isToday && c.anomaly === 'delivery_stopped') continue;
      let spend = c.spend * fraction * weekdayFactor(d) * (0.85 + rand() * 0.3);
      let conv = Math.max(0, Math.round((spend / c.cpa) * (0.8 + rand() * 0.4)));
      if (d === period.refDate && c.anomaly === 'cpa_spike') conv = Math.max(1, Math.round(conv / 2.6));
      if (d === period.refDate && c.anomaly === 'zero_conversions') { spend *= 1.4; conv = 0; }
      spend = Math.round(spend * 100) / 100;
      const clicks = Math.round(spend / c.cpc);
      const impressions = Math.round(clicks / c.ctr);

      if (c.platform === 'google') {
        googleResults.push({
          campaign: { resourceName: `customers/1234567890/campaigns/${c.id}`, id: c.id, name: c.name, status: 'ENABLED', advertisingChannelType: c.channel },
          metrics: { costMicros: String(Math.round(spend * 1e6)), impressions: String(impressions), clicks: String(clicks), conversions: conv, conversionsValue: 0 },
          segments: { date: d },
        });
      } else {
        metaData.push({
          campaign_id: c.id, campaign_name: c.name, objective: c.channel,
          spend: spend.toFixed(2), impressions: String(impressions), clicks: String(clicks),
          actions: conv ? [{ action_type: 'lead', value: String(conv) }, { action_type: 'link_click', value: String(clicks) }] : [{ action_type: 'link_click', value: String(clicks) }],
          date_start: d, date_stop: d,
        });
      }

      if (!withLeads || isToday) continue;
      for (let i = 0; i < conv; i++) {
        leadSeq += 1;
        const r = rand();
        const stage = r < c.mql * c.sale ? 'Ganho' : r < c.mql * 0.6 ? 'Reunião agendada' : r < c.mql ? 'Qualificado' : 'Novo lead';
        const first = FIRST[Math.floor(rand() * FIRST.length)];
        const last = LAST[Math.floor(rand() * LAST.length)];
        const hh = String(8 + Math.floor(rand() * 12)).padStart(2, '0');
        const mm = String(Math.floor(rand() * 60)).padStart(2, '0');
        const lead = {
          id: `L-${leadSeq}`,
          nome: `${first} ${last}`,
          email: `demo+${leadSeq}@example.com`,
          telefone: `(11) 9${String(10000000 + Math.floor(rand() * 89999999)).slice(0, 4)}-${String(1000 + Math.floor(rand() * 8999))}`,
          etapa: stage,
          valor: stage === 'Ganho' ? `R$ ${(c.ticket * (0.7 + rand() * 0.6)).toFixed(2).replace('.', ',')}` : '',
          criado_em: `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)} ${hh}:${mm}`,
        };
        const tracking = rand();
        if (tracking < 0.08) {
          // lead que chegou sem rastreamento
        } else if (c.platform === 'google') {
          lead.gclid = `demo-gclid-${leadSeq}`;
          lead.utm_source = 'google';
          lead.utm_campaign = tracking < 0.35 ? c.id : c.name;
        } else {
          lead.fbclid = `demo-fbclid-${leadSeq}`;
          lead.utm_source = rand() < 0.5 ? 'facebook' : 'instagram';
          lead.utm_campaign = c.name;
        }
        leads.push(lead);
      }
    }
    if (withLeads && !isToday) {
      // leads orgânicos / indicação, fora da mídia paga
      const organic = Math.round(2 + rand() * 3);
      for (let i = 0; i < organic; i++) {
        leadSeq += 1;
        leads.push({ id: `L-${leadSeq}`, nome: `${FIRST[i % FIRST.length]} ${LAST[(leadSeq + i) % LAST.length]}`, email: `demo+${leadSeq}@example.com`, etapa: rand() < 0.3 ? 'Qualificado' : 'Novo lead', utm_source: rand() < 0.5 ? 'organico' : 'indicacao', criado_em: `${d}T10:00:00-03:00` });
      }
    }
  }

  return {
    google: [{ results: googleResults, fieldMask: 'demo', requestId: 'demo' }],
    meta: [{ data: metaData, paging: {} }],
    leads,
  };
}

/** Lead de exemplo para testar o workflow de conversões offline. */
function sampleConversionLead(now = new Date()) {
  return {
    event: 'mql',
    lead_id: 'L-DEMO-1',
    occurred_at: now.toISOString(),
    email: 'Maria.Silva@Gmail.com',
    phone: '(11) 98765-4321',
    first_name: 'Maria',
    last_name: 'Silva',
    gclid: 'EAIaIQobChMI-demo-gclid',
    fbclid: 'IwAR-demo-fbclid',
    click_at: new Date(now.getTime() - 3 * 86400000).toISOString(),
    utm_source: 'google',
    utm_campaign: 'Pesquisa | Marca',
    value: 'R$ 1.500,00',
  };
}

module.exports = { generateDemo, sampleConversionLead, DEMO_CAMPAIGNS };
