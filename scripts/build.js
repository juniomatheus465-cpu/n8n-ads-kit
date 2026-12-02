'use strict';
// Gera workflows/*.json a partir de src/. Rode: npm run build

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { bundle } = require('./bundle');

const ROOT = path.resolve(__dirname, '..');
const NODES = path.join(ROOT, 'src', 'nodes');
const OUT = path.join(ROOT, 'workflows');
const TIMEZONE = 'America/Sao_Paulo';

// ---------------------------------------------------------------- helpers

function uuid(seed) {
  const h = crypto.createHash('sha256').update(seed).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${(8 + (parseInt(h[16], 16) & 3)).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

const code = (entry, replacements) => bundle(path.join(NODES, entry), replacements);

class Workflow {
  constructor(slug, name) {
    this.slug = slug;
    this.name = name;
    this.nodes = [];
    this.connections = {};
  }

  add(name, type, typeVersion, position, parameters, extra = {}) {
    if (this.nodes.some((n) => n.name === name)) throw new Error(`Node duplicado: ${name}`);
    this.nodes.push({ parameters, id: uuid(`${this.slug}/${name}`), name, type, typeVersion, position, ...extra });
    return name;
  }

  connect(from, to, output = 0, input = 0) {
    const c = this.connections[from] || (this.connections[from] = { main: [] });
    while (c.main.length <= output) c.main.push([]);
    c.main[output].push({ node: to, type: 'main', index: input });
  }

  chain(...names) {
    for (let i = 0; i < names.length - 1; i++) this.connect(names[i], names[i + 1]);
  }

  toJSON() {
    return {
      name: this.name,
      nodes: this.nodes,
      connections: this.connections,
      pinData: {},
      settings: { executionOrder: 'v1', timezone: TIMEZONE, saveManualExecutions: true },
      active: false,
      meta: { templateCredsSetupCompleted: false },
      tags: [],
    };
  }
}

const N = {
  code: (wf, name, pos, jsCode, extra) => wf.add(name, 'n8n-nodes-base.code', 2, pos, { jsCode }, extra),
  sticky: (wf, name, pos, content, width = 420, height = 300, color = 7) =>
    wf.add(name, 'n8n-nodes-base.stickyNote', 1, pos, { content, height, width, color }),
  ifTrue: (wf, name, pos, leftValue) => wf.add(name, 'n8n-nodes-base.if', 2.2, pos, {
    conditions: {
      options: { caseSensitive: true, leftValue: '', typeValidation: 'strict', version: 2 },
      conditions: [{ id: uuid(`${wf.slug}/${name}/cond`), leftValue, rightValue: '', operator: { type: 'boolean', operation: 'true', singleValue: true } }],
      combinator: 'and',
    },
    options: {},
  }),
  schedule: (wf, name, pos, interval) => wf.add(name, 'n8n-nodes-base.scheduleTrigger', 1.2, pos, { rule: { interval: [interval] } }),
};

const CFG = "$('Configuração').first().json";
const PERIOD = "$('Período').first().json";

const httpDefaults = {
  executeOnce: true,
  alwaysOutputData: true,
  retryOnFail: true,
  maxTries: 3,
  waitBetweenTries: 3000,
  onError: 'continueRegularOutput',
};

// ---------------------------------------------------------------- configuração (o node que o usuário edita)

const CONFIG_HEADER = `// ⚙️ CONFIGURAÇÃO: o único node que você precisa editar.
// Primeira vez? Deixe demoMode: true e clique em "Test workflow" para ver o resultado com dados de exemplo.
// Guia completo: https://github.com/juniomatheus465-cpu/n8n-ads-kit`;

const CONFIG_ADS = `
    demoMode: true,                     // true = dados fictícios, não precisa de credenciais

    language: 'pt-BR',                  // 'pt-BR' ou 'en'
    timeZone: 'America/Sao_Paulo',      // fuso das contas de anúncio
    currency: 'BRL',                    // moeda das contas (Google e Meta na mesma moeda)

    // Google Ads. Não usa? Desative o node "Google Ads" (selecione e aperte D).
    googleCustomerId: '123-456-7890',   // ID da conta, no topo da tela do Google Ads
    googleLoginCustomerId: '',          // ID da MCC, se você acessa a conta por uma. Vazio = mesmo ID da conta
    googleDeveloperToken: 'SEU_DEVELOPER_TOKEN', // Google Ads > Ferramentas > Central de API
    googleApiVersion: 'v26',

    // Meta Ads. Não usa? Desative o node "Meta Ads" (selecione e aperte D).
    metaAdAccountId: 'act_1234567890',  // Gerenciador de Anúncios > ID da conta
    metaApiVersion: 'v26.0',
    metaConversionActions: ['lead'],    // o que conta como conversão. E-commerce: ['offsite_conversion.fb_pixel_purchase']
`;

const CONFIG_DELIVERY = `
    // Entrega. O e-mail vem ligado; Telegram e WhatsApp vêm desativados (ative o node para usar).
    emailTo: 'voce@empresa.com.br',
    emailFrom: 'relatorios@empresa.com.br',
    telegramChatId: '',                 // ID do chat ou grupo
    whatsappNumber: '',                 // ex.: 5511999999999 ou ID do grupo (Evolution API)
    evolutionApiUrl: 'https://sua-evolution-api.com.br',
    evolutionInstance: 'minha-instancia',
`;

const configCode = (body) => `${CONFIG_HEADER}
return [{
  json: {${body}  },
}];
`;

// ---------------------------------------------------------------- blocos comuns

/** Gatilho → Configuração → Período → Modo demo? → (demo | APIs [+ CRM]) → nó de processamento. */
function addAdsPipeline(wf, { trigger, kind, configBody, processName, processEntry, withLeads = false }) {
  const t = N.schedule(wf, trigger.name, [0, 300], trigger.interval);
  const cfg = N.code(wf, 'Configuração', [220, 300], configCode(configBody));
  const period = N.code(wf, 'Período', [440, 300], code('period.js', { '%KIND%': kind }));
  const isDemo = N.ifTrue(wf, 'Modo demo?', [660, 300], `={{ ${PERIOD}.demo }}`);
  const demo = N.code(wf, 'Dados de exemplo', [900, 120], code('demo-ads.js', { '%WITH_LEADS%': String(withLeads) }));

  let x = 900;
  const live = [];
  if (withLeads) {
    live.push(N.code(wf, 'Leads do CRM', [x, 460], LEADS_PLACEHOLDER, { alwaysOutputData: true }));
    x += 220;
  }
  live.push(wf.add('Google Ads', 'n8n-nodes-base.httpRequest', 4.2, [x, 460], {
    method: 'POST',
    url: `=https://googleads.googleapis.com/{{ ${PERIOD}.google.apiVersion }}/customers/{{ ${PERIOD}.google.customerId }}/googleAds:searchStream`,
    authentication: 'predefinedCredentialType',
    nodeCredentialType: 'googleAdsOAuth2Api',
    sendHeaders: true,
    headerParameters: {
      parameters: [
        { name: 'developer-token', value: `={{ ${CFG}.googleDeveloperToken }}` },
        { name: 'login-customer-id', value: `={{ ${PERIOD}.google.loginCustomerId }}` },
      ],
    },
    sendBody: true,
    specifyBody: 'json',
    jsonBody: `={{ JSON.stringify({ query: ${PERIOD}.gaql }) }}`,
    options: {},
  }, httpDefaults));
  x += 220;
  live.push(wf.add('Meta Ads', 'n8n-nodes-base.httpRequest', 4.2, [x, 460], {
    method: 'GET',
    url: `=https://graph.facebook.com/{{ ${PERIOD}.meta.apiVersion }}/{{ ${PERIOD}.meta.adAccountId }}/insights`,
    authentication: 'predefinedCredentialType',
    nodeCredentialType: 'facebookGraphApi',
    sendQuery: true,
    queryParameters: {
      parameters: [
        { name: 'level', value: 'campaign' },
        { name: 'time_increment', value: '1' },
        { name: 'time_range', value: `={{ ${PERIOD}.metaTimeRange }}` },
        { name: 'fields', value: 'campaign_id,campaign_name,objective,spend,impressions,clicks,actions,action_values' },
        { name: 'limit', value: '500' },
      ],
    },
    options: {
      pagination: {
        pagination: {
          paginationMode: 'updateAParameterInEachRequest',
          parameters: { parameters: [{ type: 'qs', name: 'after', value: '={{ $response.body.paging.cursors.after }}' }] },
          paginationCompleteWhen: 'other',
          completeExpression: '={{ !$response.body.paging || !$response.body.paging.next }}',
          limitPagesFetched: true,
          maxRequests: 40,
        },
      },
    },
  }, httpDefaults));
  x += 240;

  const proc = N.code(wf, processName, [x, 300], code(processEntry));
  wf.chain(t, cfg, period, isDemo);
  wf.connect(isDemo, demo, 0);
  wf.connect(isDemo, live[0], 1);
  wf.chain(...live, proc);
  wf.connect(demo, proc);
  return { proc, x };
}

function addDelivery(wf, from, x) {
  const email = wf.add('Enviar e-mail', 'n8n-nodes-base.emailSend', 2.1, [x + 240, 160], {
    fromEmail: `={{ ${CFG}.emailFrom }}`,
    toEmail: `={{ ${CFG}.emailTo }}`,
    subject: '={{ $json.subject }}',
    emailFormat: 'html',
    html: '={{ $json.html }}',
    options: { appendAttribution: false },
  });
  const telegram = wf.add('Enviar no Telegram', 'n8n-nodes-base.telegram', 1.2, [x + 240, 320], {
    chatId: `={{ ${CFG}.telegramChatId }}`,
    text: '={{ $json.text.slice(0, 4000) }}',
    additionalFields: { appendAttribution: false },
  }, { disabled: true });
  const whatsapp = wf.add('Enviar no WhatsApp', 'n8n-nodes-base.httpRequest', 4.2, [x + 240, 480], {
    method: 'POST',
    url: `={{ ${CFG}.evolutionApiUrl }}/message/sendText/{{ ${CFG}.evolutionInstance }}`,
    authentication: 'genericCredentialType',
    genericAuthType: 'httpHeaderAuth',
    sendBody: true,
    specifyBody: 'json',
    jsonBody: `={{ JSON.stringify({ number: ${CFG}.whatsappNumber, text: $json.text }) }}`,
    options: {},
  }, { disabled: true });
  for (const n of [email, telegram, whatsapp]) wf.connect(from, n);
}

const LEADS_PLACEHOLDER = `// 🔌 TROQUE ESTE NODE pelo node do seu CRM: Pipedrive, HubSpot, RD Station, Kommo,
// Google Sheets, Airtable, Postgres, HTTP Request... O que importa é sair um item por lead.
//
// O node "Montar funil" reconhece sozinho os campos mais comuns, em português ou inglês:
//   email · telefone/phone · etapa/stage/status · valor/value · criado_em/created_at
//   gclid · gbraid · wbraid · fbclid · utm_source · utm_campaign
// Etapas: veja stageAliases no node Configuração para mapear os nomes do seu funil.
//
// Ao trocar: mantenha o nome "Leads do CRM" e ligue "Always Output Data" em Settings.
// Enquanto não trocar, este node não devolve nenhum lead.
return [];
`;

// ---------------------------------------------------------------- 01 · relatório diário

function dailyReport() {
  const wf = new Workflow('01-relatorio-diario', 'Ads Kit · 01 · Relatório diário (Google Ads + Meta Ads)');
  const { proc, x } = addAdsPipeline(wf, {
    trigger: { name: 'Todo dia às 8h', interval: { field: 'days', triggerAtHour: 8 } },
    kind: 'daily',
    processName: 'Montar relatório',
    processEntry: 'daily-report.js',
    configBody: `${CONFIG_ADS}
    // Orçamento do mês por plataforma, para acompanhar o ritmo de gasto. 0 = não mostrar.
    monthlyBudget: { google: 0, meta: 0 },
    minSpend: 50,                       // campanhas abaixo disso não entram em "gastando sem converter"
    maxCampaigns: 12,                   // linhas na tabela de campanhas
${CONFIG_DELIVERY}`,
  });
  addDelivery(wf, proc, x);
  N.sticky(wf, 'Leia antes', [-40, -200], `## 📊 Relatório diário de mídia
Todo dia às 8h: investimento, conversões e CPA de **ontem** comparados com a **média dos 7 dias anteriores**, por plataforma e por campanha, mais o ritmo do orçamento do mês.

**Como começar**
1. Clique em **Test workflow**. Com \`demoMode: true\` ele usa dados de exemplo.
2. Abra **Montar relatório** e veja o resultado (aba HTML).
3. Crie as credenciais: Google Ads OAuth2, Facebook Graph API e SMTP.
4. Preencha **Configuração**, mude \`demoMode\` para \`false\` e ative o workflow.`, 640, 260, 4);
  return wf;
}

// ---------------------------------------------------------------- 02 · alertas

function alerts() {
  const wf = new Workflow('02-alertas', 'Ads Kit · 02 · Alertas de CPA, gasto, entrega e orçamento');
  const { proc, x } = addAdsPipeline(wf, {
    trigger: { name: '9h, 12h, 15h e 18h', interval: { field: 'cronExpression', expression: '0 9,12,15,18 * * *' } },
    kind: 'alerts',
    processName: 'Verificar alertas',
    processEntry: 'alerts.js',
    configBody: `${CONFIG_ADS}
    monthlyBudget: { google: 0, meta: 0 }, // orçamento do mês por plataforma. 0 = sem alerta de ritmo
    dedupe: true,                       // não repete o mesmo alerta (só em execuções de produção)

    // Regras. Ajuste à realidade da sua conta.
    alertRules: {
      minSpend: 50,                     // ignora campanhas que gastaram menos que isso
      cpaIncrease: 0.5,                 // CPA 50% acima da média de 7 dias = atenção
      cpaCritical: 1.0,                 // CPA 100% acima = crítico
      minBaselineConversions: 3,        // mínimo de conversões na semana para confiar na média
      zeroConvSpendFactor: 1.5,         // gastou 1,5x o CPA médio sem converter
      spendSpike: 1.0,                  // gasto 100% acima da média diária
      deliveryStopHour: 11,             // a partir de que hora checar campanha que parou de gastar
      conversionDrop: 0.8,              // conversões da conta caíram 80%: tag/pixel quebrado?
      minDailyConversions: 3,
      pacingOver: 0.1,                  // projeção do mês 10% acima do orçamento
      pacingUnder: 0.2,                 // projeção 20% abaixo do orçamento
      pacingMinDays: 3,
    },
${CONFIG_DELIVERY}`,
  });
  addDelivery(wf, proc, x);
  N.sticky(wf, 'Leia antes', [-40, -200], `## 🚨 Alertas de mídia paga
Roda 4 vezes por dia e só avisa quando algo precisa de atenção. Cada alerta é enviado uma vez.

- **CPA disparou** em relação à média de 7 dias
- **Gastou sem converter**
- **Gasto explodiu** (orçamento ou lance mexido)
- **Campanha parou de gastar hoje** (pagamento, reprovação)
- **Conversões da conta despencaram** (tag/pixel quebrado)
- **Orçamento do mês** vai estourar, já estourou ou vai sobrar

Teste com \`demoMode: true\`: os dados de exemplo já vêm com problemas plantados.`, 640, 300, 3);
  return wf;
}

// ---------------------------------------------------------------- 03 · funil real

function funnel() {
  const wf = new Workflow('03-funil-real', 'Ads Kit · 03 · Funil real por campanha (anúncios x CRM)');
  const { proc, x } = addAdsPipeline(wf, {
    trigger: { name: 'Segunda às 8h', interval: { field: 'weeks', weeksInterval: 1, triggerAtDay: [1], triggerAtHour: 8 } },
    kind: 'funnel',
    processName: 'Montar funil',
    processEntry: 'funnel.js',
    withLeads: true,
    configBody: `${CONFIG_ADS}
    lookbackDays: 30,                   // período analisado (dias completos até ontem)
    minSpend: 50,
    funnelMinLeads: 10,                 // mínimo de leads para comparar qualidade entre campanhas
    maxCampaigns: 15,

    // Como cada etapa se chama no SEU CRM. A comparação ignora maiúsculas e acentos.
    stageAliases: {
      lead: ['lead', 'novo', 'novo lead', 'entrada', 'contato', 'open'],
      mql: ['mql', 'qualificado', 'lead qualificado'],
      sql: ['sql', 'oportunidade', 'agendado', 'reuniao agendada', 'proposta', 'negociacao'],
      sale: ['venda', 'ganho', 'won', 'fechado ganho', 'cliente'],
    },
${CONFIG_DELIVERY}`,
  });
  addDelivery(wf, proc, x);
  N.sticky(wf, 'Leia antes', [-40, -200], `## 🧭 Funil real por campanha
O Google e a Meta dizem quanto custa um **lead**. Este workflow mostra quanto custa um **MQL**, uma **venda** e qual o **ROAS real**, cruzando o gasto de cada campanha com a etapa de cada lead no seu CRM.

**Como o lead é ligado à campanha:** gclid/fbclid definem a plataforma, \`utm_campaign\` (nome ou ID) define a campanha.

**Para usar dados reais:** troque o node **Leads do CRM** pelo node do seu CRM (veja as instruções dentro dele).`, 640, 260, 5);
  return wf;
}

// ---------------------------------------------------------------- 04 · conversões offline

function offlineConversions() {
  const wf = new Workflow('04-conversoes-offline', 'Ads Kit · 04 · Conversões offline (CRM → Google Ads + Meta CAPI)');
  const hook = wf.add('Webhook do CRM', 'n8n-nodes-base.webhook', 2, [0, 200], {
    httpMethod: 'POST',
    path: 'ads-kit/conversao',
    responseMode: 'responseNode',
    options: {},
  }, { webhookId: uuid('04/webhook') });
  const manual = wf.add('Testar com lead de exemplo', 'n8n-nodes-base.manualTrigger', 1, [0, 420], {});
  const sample = N.code(wf, 'Lead de exemplo', [220, 420], code('sample-lead.js'));
  const cfg = N.code(wf, 'Configuração', [440, 300], configCode(`
    language: 'pt-BR',
    timeZone: 'America/Sao_Paulo',      // fuso para datas que o CRM manda sem fuso
    currency: 'BRL',
    defaultCountryCode: '55',           // DDI usado quando o telefone vem sem ele
    countryIso: 'br',

    // Segurança: o CRM deve mandar este valor no header x-ads-kit-secret (ou ?secret=).
    // Enquanto for o valor padrão, o webhook recusa tudo.
    webhookSecret: 'TROQUE-ESTE-SEGREDO',

    // Google Ads: uploadClickConversions (gclid/gbraid/wbraid ou Enhanced Conversions for Leads)
    googleEnabled: true,
    googleCustomerId: '123-456-7890',
    googleLoginCustomerId: '',          // ID da MCC, se acessar por uma
    googleDeveloperToken: 'SEU_DEVELOPER_TOKEN',
    googleApiVersion: 'v26',
    googleValidateOnly: true,           // true = o Google só valida, não grava. Mude para false quando estiver tudo certo
    googleConsent: '',                  // 'GRANTED' se você coleta consentimento (obrigatório para usuários do EEE)
    // ID numérico da conversion action de cada etapa (Metas > Conversões > clique na ação > ctId na URL). Vazio = não envia
    googleConversionActions: { lead: '', mql: '', sql: '', sale: '' },

    // Meta: Conversions API (integração de leads do CRM)
    metaEnabled: true,
    metaPixelId: '123456789012345',     // ID do conjunto de dados (pixel) no Gerenciador de Eventos
    metaApiVersion: 'v26.0',
    metaTestEventCode: '',              // código da aba "Eventos de teste". Preencha para testar sem afetar a otimização
    metaEvents: { lead: 'Lead', mql: 'QualifiedLead', sql: '', sale: 'Purchase' }, // nome do evento de cada etapa. Vazio = não envia
    leadEventSource: 'n8n-ads-kit',     // nome do seu CRM, aparece na Meta

    // Nomes das etapas do seu funil (comparação ignora maiúsculas e acentos)
    stageAliases: {
      lead: ['lead', 'novo', 'novo lead', 'entrada'],
      mql: ['mql', 'qualificado', 'lead qualificado'],
      sql: ['sql', 'oportunidade', 'agendado', 'reuniao agendada', 'proposta'],
      sale: ['venda', 'ganho', 'won', 'fechado ganho', 'cliente'],
    },
`));
  const build = N.code(wf, 'Montar conversões', [660, 300], code('conversions.js'));
  const fromHook = N.ifTrue(wf, 'Veio do webhook?', [900, 100], '={{ $json.fromWebhook }}');
  const respond = wf.add('Responder ao CRM', 'n8n-nodes-base.respondToWebhook', 1.1, [1120, 80], {
    respondWith: 'json',
    responseBody: '={{ JSON.stringify($json.response) }}',
    options: { responseCode: '={{ $json.httpStatus }}' },
  });
  const BUILD = "$('Montar conversões').first().json";
  const toGoogle = N.ifTrue(wf, 'Enviar ao Google?', [900, 320], `={{ !!${BUILD}.google }}`);
  const googleSend = wf.add('Google Ads: enviar conversões', 'n8n-nodes-base.httpRequest', 4.2, [1120, 260], {
    method: 'POST',
    url: `=https://googleads.googleapis.com/{{ ${CFG}.googleApiVersion || 'v26' }}/customers/{{ String(${CFG}.googleCustomerId).replace(/\\D/g, '') }}:uploadClickConversions`,
    authentication: 'predefinedCredentialType',
    nodeCredentialType: 'googleAdsOAuth2Api',
    sendHeaders: true,
    headerParameters: {
      parameters: [
        { name: 'developer-token', value: `={{ ${CFG}.googleDeveloperToken }}` },
        { name: 'login-customer-id', value: `={{ String(${CFG}.googleLoginCustomerId || ${CFG}.googleCustomerId).replace(/\\D/g, '') }}` },
      ],
    },
    sendBody: true,
    specifyBody: 'json',
    jsonBody: `={{ JSON.stringify(${BUILD}.google) }}`,
    options: {},
  }, { ...httpDefaults, maxTries: 2 });
  const toMeta = N.ifTrue(wf, 'Enviar à Meta?', [1340, 340], `={{ !!${BUILD}.meta }}`);
  const metaSend = wf.add('Meta: enviar eventos', 'n8n-nodes-base.httpRequest', 4.2, [1560, 280], {
    method: 'POST',
    url: `=https://graph.facebook.com/{{ ${CFG}.metaApiVersion || 'v26.0' }}/{{ String(${CFG}.metaPixelId).replace(/\\D/g, '') }}/events`,
    authentication: 'predefinedCredentialType',
    nodeCredentialType: 'facebookGraphApi',
    sendBody: true,
    specifyBody: 'json',
    jsonBody: `={{ JSON.stringify(${BUILD}.meta) }}`,
    options: {},
  }, { ...httpDefaults, maxTries: 2 });
  const check = N.code(wf, 'Conferir envios', [1800, 360], code('check-sends.js'));

  wf.connect(hook, cfg);
  wf.chain(manual, sample, cfg, build);
  wf.connect(build, fromHook);
  wf.connect(fromHook, respond, 0);
  wf.connect(build, toGoogle);
  wf.connect(toGoogle, googleSend, 0);
  wf.connect(toGoogle, toMeta, 1);
  wf.connect(googleSend, toMeta);
  wf.connect(toMeta, metaSend, 0);
  wf.connect(toMeta, check, 1);
  wf.connect(metaSend, check);

  N.sticky(wf, 'Leia antes', [-40, -260], `## 🔁 Conversões offline: CRM → Google Ads + Meta
Quando um lead muda de etapa no CRM (virou MQL, agendou, comprou), o CRM chama este webhook e a conversão volta para as plataformas. Assim o algoritmo otimiza para **lead bom**, não para formulário preenchido.

**Testar sem risco:** clique em **Test workflow** (usa o lead de exemplo). Com \`googleValidateOnly: true\` o Google só valida, e com \`metaTestEventCode\` o evento cai na aba de teste da Meta.

**No CRM:** \`POST /webhook/ads-kit/conversao\` com header \`x-ads-kit-secret\` e o lead em JSON (exemplos em docs/04-conversoes-offline.md).`, 680, 280, 6);
  return wf;
}

// ---------------------------------------------------------------- build

function build() {
  if (!fs.existsSync(OUT)) fs.mkdirSync(OUT, { recursive: true });
  const workflows = [dailyReport(), alerts(), funnel(), offlineConversions()];
  for (const wf of workflows) {
    const file = path.join(OUT, `${wf.slug}.json`);
    fs.writeFileSync(file, `${JSON.stringify(wf.toJSON(), null, 2)}\n`);
    console.log(`✔ ${path.relative(ROOT, file)} (${wf.nodes.length} nodes)`);
  }
  return workflows;
}

if (require.main === module) build();

module.exports = { build, uuid };
