'use strict';
// Workflow 04: conversões offline. Monta os payloads de
//  - Google Ads  customers/{id}:uploadClickConversions (gclid/gbraid/wbraid + Enhanced Conversions for Leads)
//  - Meta        {pixel_id}/events (Conversions API, integração de leads do CRM)

const { normalizeEmail, normalizePhone, normalizeName, hash, buildFbc } = require('./identity');
const { formatGoogleDateTime } = require('./dates');

const DAY = 86400000;
const digits = (v) => String(v === null || v === undefined ? '' : v).replace(/\D/g, '');

function issue(code, message) {
  return { code, message };
}

function buildGoogleConversion(lead, cfg, now) {
  const map = cfg.googleConversionActions || {};
  const actionId = digits(map[lead.stage]);
  if (!actionId) return { skipped: issue('no_conversion_action', `Nenhuma conversion action do Google configurada para a etapa "${lead.stage}".`) };
  const customerId = digits(cfg.googleCustomerId);
  if (!customerId) return { skipped: issue('no_customer_id', 'googleCustomerId não configurado.') };

  const warnings = [];
  const when = lead.occurredAt || now;
  const userIdentifiers = [];
  const email = normalizeEmail(lead.email, { platform: 'google' });
  if (email) userIdentifiers.push({ hashedEmail: hash(email), userIdentifierSource: 'FIRST_PARTY' });
  const phone = normalizePhone(lead.phone, cfg.defaultCountryCode || '55');
  if (phone) userIdentifiers.push({ hashedPhoneNumber: hash(`+${phone}`), userIdentifierSource: 'FIRST_PARTY' });

  const click = lead.gclid ? { gclid: lead.gclid } : lead.gbraid ? { gbraid: lead.gbraid } : lead.wbraid ? { wbraid: lead.wbraid } : null;
  if (!click && !userIdentifiers.length) {
    return { skipped: issue('no_identifier', 'Lead sem gclid/gbraid/wbraid, e-mail ou telefone: o Google não tem como atribuir.') };
  }
  if (!click) warnings.push(issue('enhanced_only', 'Sem gclid: o envio depende de Enhanced Conversions for Leads estar ativo na conta.'));
  const clickAt = lead.clickAt || lead.createdAt;
  if (click && clickAt && when - clickAt > 90 * DAY) warnings.push(issue('click_too_old', 'O clique tem mais de 90 dias; o Google pode recusar a conversão.'));

  const conversion = {
    conversionAction: `customers/${customerId}/conversionActions/${actionId}`,
    conversionDateTime: formatGoogleDateTime(when, cfg.timeZone || 'America/Sao_Paulo'),
    ...click,
  };
  if (lead.value !== null && lead.value !== undefined) {
    conversion.conversionValue = lead.value;
    conversion.currencyCode = lead.currency || cfg.currency || 'BRL';
  }
  if (lead.id) conversion.orderId = `${lead.id}-${lead.stage}`; // evita duplicar se o CRM reenviar
  if (userIdentifiers.length) conversion.userIdentifiers = userIdentifiers;
  if (cfg.googleConsent) conversion.consent = { adUserData: cfg.googleConsent };

  return {
    payload: { conversions: [conversion], partialFailure: true, validateOnly: Boolean(cfg.googleValidateOnly) },
    warnings,
  };
}

function buildMetaEvent(lead, cfg, now) {
  const map = cfg.metaEvents || {};
  const eventName = map[lead.stage];
  if (!eventName) return { skipped: issue('no_event_name', `Nenhum evento da Meta configurado para a etapa "${lead.stage}".`) };
  if (!digits(cfg.metaPixelId)) return { skipped: issue('no_pixel_id', 'metaPixelId (ID do conjunto de dados) não configurado.') };

  const warnings = [];
  let when = lead.occurredAt || now;
  if (when - now > 5 * 60000) when = now;
  if (now - when > 7 * DAY) {
    return { skipped: issue('event_too_old', 'A Meta recusa eventos com mais de 7 dias. Envie as mudanças de etapa assim que acontecerem.') };
  }

  const user = {};
  const email = normalizeEmail(lead.email);
  if (email) user.em = [hash(email)];
  const phone = normalizePhone(lead.phone, cfg.defaultCountryCode || '55');
  if (phone) user.ph = [hash(phone)];
  const fn = normalizeName(lead.firstName);
  if (fn) user.fn = [hash(fn)];
  const ln = normalizeName(lead.lastName);
  if (ln) user.ln = [hash(ln)];
  if (cfg.countryIso && (email || phone)) user.country = [hash(String(cfg.countryIso).toLowerCase())];
  if (lead.id) user.external_id = [hash(String(lead.id))];
  const fbc = lead.fbc || buildFbc(lead.fbclid, lead.clickAt || lead.createdAt);
  if (fbc) user.fbc = fbc;
  if (lead.fbp) user.fbp = lead.fbp;
  if (lead.metaLeadId) user.lead_id = String(lead.metaLeadId);

  if (!user.em && !user.ph && !user.fbc && !user.lead_id) {
    return { skipped: issue('no_identifier', 'Lead sem e-mail, telefone, fbclid/fbc ou lead_id: a Meta não tem como atribuir.') };
  }

  const custom = { event_source: 'crm', lead_event_source: cfg.leadEventSource || 'n8n-ads-kit' };
  if (lead.value !== null && lead.value !== undefined) {
    custom.value = lead.value;
    custom.currency = lead.currency || cfg.currency || 'BRL';
  } else if (eventName === 'Purchase') {
    custom.value = 0;
    custom.currency = cfg.currency || 'BRL';
    warnings.push(issue('purchase_without_value', 'Evento Purchase sem valor: enviado com value 0.'));
  }

  const event = {
    event_name: eventName,
    event_time: Math.floor(when.getTime() / 1000),
    action_source: 'system_generated',
    user_data: user,
    custom_data: custom,
  };
  if (lead.id) event.event_id = `${lead.id}-${lead.stage}`;

  const payload = { data: [event] };
  if (cfg.metaTestEventCode) payload.test_event_code = cfg.metaTestEventCode;
  return { payload, warnings };
}

/** Monta os dois envios de uma vez. Retorna o que vai, o que não vai e por quê. */
function buildConversions(lead, cfg = {}, now = new Date()) {
  const google = cfg.googleEnabled === false ? { skipped: issue('disabled', 'Google desativado na configuração.') } : buildGoogleConversion(lead, cfg, now);
  const meta = cfg.metaEnabled === false ? { skipped: issue('disabled', 'Meta desativada na configuração.') } : buildMetaEvent(lead, cfg, now);
  return {
    google: google.payload || null,
    meta: meta.payload || null,
    skipped: { google: google.skipped || null, meta: meta.skipped || null },
    warnings: [...(google.warnings || []).map((w) => ({ platform: 'google', ...w })), ...(meta.warnings || []).map((w) => ({ platform: 'meta', ...w }))],
  };
}

/**
 * Vários leads numa requisição só: o Google aceita até 2.000 conversões
 * e a Meta até 1.000 eventos por chamada.
 */
function buildConversionBatch(leads, cfg = {}, now = new Date()) {
  const google = [];
  const meta = [];
  const results = [];
  const warnings = [];
  let googleBase = null;
  let metaBase = null;
  for (const lead of leads.slice(0, 1000)) {
    const r = buildConversions(lead, cfg, now);
    if (r.google) { googleBase = googleBase || r.google; google.push(...r.google.conversions); }
    if (r.meta) { metaBase = metaBase || r.meta; meta.push(...r.meta.data); }
    warnings.push(...r.warnings.map((w) => ({ leadId: lead.id, ...w })));
    results.push({
      leadId: lead.id,
      stage: lead.stage,
      google: r.google ? 'queued' : r.skipped.google,
      meta: r.meta ? 'queued' : r.skipped.meta,
    });
  }
  return {
    google: google.length ? { ...googleBase, conversions: google } : null,
    meta: meta.length ? { ...metaBase, data: meta } : null,
    results,
    warnings,
    truncated: leads.length > 1000,
  };
}

module.exports = { buildConversions, buildConversionBatch, buildGoogleConversion, buildMetaEvent };
