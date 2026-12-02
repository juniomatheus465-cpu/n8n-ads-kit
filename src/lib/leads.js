'use strict';
// Transforma um lead vindo de qualquer CRM/formulário num formato único.
// Aceita nomes de campo em português e inglês (telefone/phone, etapa/stage, valor/value...).

const { parseDateTime } = require('./dates');
const { stripAccents } = require('./identity');

const FIELD_ALIASES = {
  id: ['lead_id', 'id', 'external_id', 'crm_id', 'deal_id', 'person_id', 'contact_id', 'leadid'],
  email: ['email', 'e_mail', 'mail', 'email_address', 'emails'],
  phone: ['phone', 'telefone', 'celular', 'whatsapp', 'phone_number', 'mobile', 'mobile_phone', 'fone', 'tel', 'phones'],
  firstName: ['first_name', 'firstname', 'primeiro_nome'],
  lastName: ['last_name', 'lastname', 'sobrenome', 'ultimo_nome'],
  fullName: ['name', 'nome', 'full_name', 'nome_completo'],
  gclid: ['gclid'],
  gbraid: ['gbraid'],
  wbraid: ['wbraid'],
  fbclid: ['fbclid'],
  fbc: ['fbc', '_fbc'],
  fbp: ['fbp', '_fbp'],
  metaLeadId: ['meta_lead_id', 'fb_lead_id', 'facebook_lead_id', 'leadgen_id'],
  utmSource: ['utm_source', 'source', 'origem', 'fonte'],
  utmMedium: ['utm_medium', 'medium', 'midia'],
  utmCampaign: ['utm_campaign', 'campaign', 'campanha', 'campaign_id', 'campaign_name'],
  utmContent: ['utm_content'],
  utmTerm: ['utm_term'],
  stage: ['stage', 'etapa', 'event', 'evento', 'stage_name', 'pipeline_stage', 'fase', 'status'],
  value: ['value', 'valor', 'amount', 'deal_value', 'revenue', 'receita', 'valor_venda'],
  currency: ['currency', 'moeda'],
  createdAt: ['created_at', 'createdat', 'criado_em', 'data_criacao', 'add_time', 'created', 'date', 'data'],
  occurredAt: ['occurred_at', 'event_time', 'data_evento', 'won_time', 'converted_at', 'updated_at', 'update_time'],
  clickAt: ['click_at', 'clicked_at', 'data_clique'],
};

const DEFAULT_STAGES = {
  lead: ['lead', 'novo', 'novo lead', 'new', 'entrada', 'contato', 'open', 'aberto'],
  mql: ['mql', 'qualificado', 'lead qualificado', 'qualified', 'marketing qualified lead', 'qualifiedlead'],
  sql: ['sql', 'oportunidade', 'opportunity', 'agendado', 'agendamento', 'reuniao', 'reuniao agendada', 'proposta', 'negociacao', 'sales qualified lead'],
  sale: ['sale', 'venda', 'ganho', 'won', 'closed won', 'fechado ganho', 'cliente', 'purchase', 'comprou'],
};
const STAGE_RANK = { lead: 0, mql: 1, sql: 2, sale: 3 };

const normKey = (k) => stripAccents(String(k)).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
const normText = (v) => stripAccents(String(v)).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Achata um nível de objetos aninhados: { utm: { source } } vira { utm_source }. */
function flatten(raw) {
  const out = {};
  const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date);
  const entries = Object.entries(raw || {});
  // 1ª passada: campos do primeiro nível têm prioridade
  for (const [k, v] of entries) {
    const key = normKey(k);
    if (!isObj(v) && !(key in out)) out[key] = v;
  }
  // 2ª passada: objetos aninhados só preenchem o que faltou
  for (const [k, v] of entries) {
    if (!isObj(v)) continue;
    const key = normKey(k);
    for (const [k2, v2] of Object.entries(v)) {
      const nested = `${key}_${normKey(k2)}`;
      if (!(nested in out)) out[nested] = v2;
    }
  }
  for (const [, v] of entries) {
    if (!isObj(v)) continue;
    for (const [k2, v2] of Object.entries(v)) {
      const inner = normKey(k2);
      if (!(inner in out)) out[inner] = v2;
    }
  }
  return out;
}

/** Pipedrive e outros mandam email/phone como lista [{ value, primary }]. */
function firstValue(v) {
  if (Array.isArray(v)) {
    const primary = v.find((x) => x && typeof x === 'object' && x.primary) || v[0];
    return firstValue(primary);
  }
  if (v && typeof v === 'object' && 'value' in v) return v.value;
  return v;
}

function pick(flat, field) {
  for (const alias of FIELD_ALIASES[field]) {
    const v = firstValue(flat[alias]);
    if (v !== undefined && v !== null && v !== '') return v;
  }
  return null;
}

/** "R$ 1.500,90" → 1500.9 | "1,500.90" → 1500.9 | 1500 → 1500 */
function parseMoney(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  let s = String(v).replace(/[^\d.,-]/g, '');
  if (!s) return null;
  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');
  if (lastComma > -1 && lastDot > -1) {
    s = lastComma > lastDot ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  } else if (lastComma > -1) {
    s = /^-?\d{1,3}(,\d{3})+$/.test(s) ? s.replace(/,/g, '') : s.replace(',', '.');
  } else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) {
    s = s.replace(/\./g, '');
  }
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : null;
}

function resolveStage(rawStage, stageAliases = DEFAULT_STAGES) {
  if (rawStage === null || rawStage === undefined || rawStage === '') return 'lead';
  const s = normText(rawStage);
  for (const stage of ['sale', 'sql', 'mql', 'lead']) {
    const aliases = (stageAliases && stageAliases[stage]) || DEFAULT_STAGES[stage];
    if (aliases.some((a) => normText(a) === s)) return stage;
  }
  return 'lead';
}

function splitName(full) {
  if (!full) return [null, null];
  const parts = String(full).trim().split(/\s+/);
  return [parts[0] || null, parts.length > 1 ? parts[parts.length - 1] : null];
}

const str = (v) => (v === null || v === undefined || v === '' ? null : String(v).trim());

/**
 * @param raw objeto do CRM / webhook
 * @param opts.timeZone fuso para datas sem fuso explícito
 * @param opts.stageAliases nomes das etapas do seu funil (ver DEFAULT_STAGES)
 */
function normalizeLead(raw, { timeZone = 'America/Sao_Paulo', stageAliases, defaultCurrency = 'BRL' } = {}) {
  const flat = flatten(raw);
  const [first, last] = splitName(pick(flat, 'fullName'));
  const createdAt = parseDateTime(pick(flat, 'createdAt'), timeZone);
  const occurredAt = parseDateTime(pick(flat, 'occurredAt'), timeZone) || createdAt;
  const rawStage = pick(flat, 'stage');
  return {
    id: str(pick(flat, 'id')),
    email: str(pick(flat, 'email')),
    phone: str(pick(flat, 'phone')),
    firstName: str(pick(flat, 'firstName')) || first,
    lastName: str(pick(flat, 'lastName')) || last,
    gclid: str(pick(flat, 'gclid')),
    gbraid: str(pick(flat, 'gbraid')),
    wbraid: str(pick(flat, 'wbraid')),
    fbclid: str(pick(flat, 'fbclid')),
    fbc: str(pick(flat, 'fbc')),
    fbp: str(pick(flat, 'fbp')),
    metaLeadId: str(pick(flat, 'metaLeadId')),
    utmSource: str(pick(flat, 'utmSource')),
    utmMedium: str(pick(flat, 'utmMedium')),
    utmCampaign: str(pick(flat, 'utmCampaign')),
    utmContent: str(pick(flat, 'utmContent')),
    utmTerm: str(pick(flat, 'utmTerm')),
    rawStage: str(rawStage),
    stage: resolveStage(rawStage, stageAliases),
    value: parseMoney(pick(flat, 'value')),
    currency: str(pick(flat, 'currency')) || defaultCurrency,
    createdAt,
    occurredAt,
    clickAt: parseDateTime(pick(flat, 'clickAt'), timeZone),
  };
}

const GOOGLE_SOURCES = /(^|[^a-z])(google|adwords|gads|googleads|cpc_google|youtube)([^a-z]|$)/;
const META_SOURCES = /(^|[^a-z])(facebook|fb|instagram|ig|meta|fbads|facebookads|metaads)([^a-z]|$)/;

/** Plataforma de origem: identificador de clique primeiro, UTM depois. */
function leadPlatform(lead) {
  if (lead.gclid || lead.gbraid || lead.wbraid) return 'google';
  if (lead.fbclid || lead.fbc || lead.metaLeadId) return 'meta';
  const src = normText(`${lead.utmSource || ''}`).replace(/\s+/g, '_');
  if (GOOGLE_SOURCES.test(src)) return 'google';
  if (META_SOURCES.test(src)) return 'meta';
  return 'other';
}

/**
 * Aceita a saída de qualquer node de CRM: um item por lead, ou um item com
 * uma lista dentro (data, leads, results, items, deals, contacts, records).
 * Itens vazios são ignorados.
 */
function extractLeadRecords(input) {
  const out = [];
  const LIST_KEYS = ['data', 'leads', 'results', 'items', 'deals', 'contacts', 'records', 'rows'];
  const visit = (v) => {
    if (Array.isArray(v)) { v.forEach(visit); return; }
    if (!v || typeof v !== 'object') return;
    if (v.json && typeof v.json === 'object') { visit(v.json); return; }
    const listKey = LIST_KEYS.find((k) => Array.isArray(v[k]) && v[k].some((x) => x && typeof x === 'object'));
    if (listKey) { v[listKey].forEach(visit); return; }
    if (Object.keys(v).length) out.push(v);
  };
  visit(input);
  return out;
}

module.exports = {
  extractLeadRecords,
  FIELD_ALIASES, DEFAULT_STAGES, STAGE_RANK,
  normalizeLead, resolveStage, parseMoney, leadPlatform, flatten, normText,
};
