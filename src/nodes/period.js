// Calcula as datas da consulta no fuso da conta e já monta a query do Google e o período da Meta.
const { computePeriod } = require('../lib/dates');

const cfg = $('Configuração').first().json;
const period = computePeriod('%KIND%', { timeZone: cfg.timeZone, lookbackDays: cfg.lookbackDays });
const digits = (v) => String(v || '').replace(/\D/g, '');
const googleCustomerId = digits(cfg.googleCustomerId);
const metaAccount = String(cfg.metaAdAccountId || '').trim();

period.demo = cfg.demoMode === true;
period.google = {
  customerId: googleCustomerId,
  loginCustomerId: digits(cfg.googleLoginCustomerId) || googleCustomerId,
  apiVersion: cfg.googleApiVersion || 'v26',
};
period.meta = {
  adAccountId: metaAccount.startsWith('act_') ? metaAccount : `act_${digits(metaAccount)}`,
  apiVersion: cfg.metaApiVersion || 'v26.0',
};
return [{ json: period }];
