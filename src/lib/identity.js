'use strict';
// Normalização de dados pessoais antes do hash, seguindo as regras de cada plataforma.
// Google (Enhanced Conversions): https://developers.google.com/google-ads/api/docs/conversions/enhanced-conversions/leads
// Meta (Conversions API):        https://developers.facebook.com/docs/marketing-api/conversions-api/parameters/customer-information-parameters

const { sha256Hex } = require('./sha256');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function normalizeEmail(email, { platform } = {}) {
  if (!email) return null;
  let e = String(email).trim().toLowerCase();
  if (!EMAIL_RE.test(e)) return null;
  if (platform === 'google') {
    const at = e.lastIndexOf('@');
    const local = e.slice(0, at);
    const domain = e.slice(at + 1);
    // Google pede para tirar os pontos antes do @ em gmail.com e googlemail.com
    if (domain === 'gmail.com' || domain === 'googlemail.com') e = `${local.replace(/\./g, '')}@${domain}`;
  }
  return e;
}

/**
 * Telefone só com dígitos e código do país (ex.: 5511987654321).
 * Números brasileiros sem DDI (10 ou 11 dígitos) recebem 55 na frente.
 */
function normalizePhone(phone, defaultCountry = '55') {
  if (phone === null || phone === undefined || phone === '') return null;
  const raw = String(phone).trim();
  let d = raw.replace(/\D/g, '');
  if (!d) return null;
  const country = String(defaultCountry || '').replace(/\D/g, '');
  if (raw.startsWith('+')) {
    // já está no formato internacional
  } else if (d.startsWith('00')) {
    d = d.slice(2);
  } else if (country === '55') {
    d = d.replace(/^0+/, ''); // prefixo de longa distância (0 11 ...)
    if (d.length === 10 || d.length === 11) d = `55${d}`;
  } else if (country && !d.startsWith(country)) {
    d = country + d.replace(/^0+/, '');
  }
  return d.length >= 10 && d.length <= 15 ? d : null;
}

function stripAccents(s) {
  return String(s).normalize('NFD').replace(/[̀-ͯ]/g, '');
}

/** Nome para a Meta: minúsculo, sem pontuação e sem espaços. */
function normalizeName(name) {
  if (!name) return null;
  const n = String(name).trim().toLowerCase().replace(/[\s.,'"`´^~\-_()]/g, '');
  return n || null;
}

const hash = (v) => (v ? sha256Hex(v) : null);

/** fbc a partir do fbclid, no formato fb.1.<timestamp ms>.<fbclid>. */
function buildFbc(fbclid, clickTime) {
  if (!fbclid) return null;
  const ts = clickTime instanceof Date && !Number.isNaN(clickTime.getTime()) ? clickTime.getTime() : Date.now();
  return `fb.1.${ts}.${fbclid}`;
}

module.exports = { normalizeEmail, normalizePhone, normalizeName, stripAccents, hash, buildFbc };
