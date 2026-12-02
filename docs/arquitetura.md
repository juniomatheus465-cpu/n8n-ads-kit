# Arquitetura

## Por que tem um build

Code nodes do n8n não conseguem importar arquivos locais, e copiar a mesma função em quatro workflows vira bagunça rápido. Então:

```
src/lib/*.js      lógica pura, testável (datas, hash, normalização, regras, HTML)
src/nodes/*.js    o script de cada Code node; usa require('../lib/...')
scripts/build.js  monta os workflows e, em cada Code node, coloca só os módulos que ele usa
workflows/*.json  resultado, pronto para importar (commitado)
```

O empacotador ([`scripts/bundle.js`](../scripts/bundle.js)) tem cerca de 60 linhas e nenhuma dependência: troca cada `require('./x')` por um registro interno de módulos. O resultado roda em qualquer Code node, sem `NODE_FUNCTION_ALLOW_BUILTIN` nem `NODE_FUNCTION_ALLOW_EXTERNAL`.

**Nunca edite `workflows/*.json` à mão.** Edite `src/` ou `scripts/build.js` e rode `npm run build`. O CI falha se o JSON commitado for diferente do gerado.

## Módulos

| Arquivo | Responsabilidade |
|---------|------------------|
| `dates.js` | datas no fuso da conta, leitura de datas de CRM, formato do Google, janelas de cada workflow, GAQL |
| `normalize.js` | respostas do Google (`searchStream`) e da Meta (`/insights`) → uma linha por campanha por dia |
| `metrics.js` | somas, CPA/CTR/CPC/ROAS, agrupamentos |
| `report.js` | relatório diário e ritmo do orçamento |
| `alerts.js` | regras de alerta, deduplicação e mensagem |
| `leads.js` | lead de qualquer CRM → formato único; etapas; plataforma de origem |
| `funnel.js` | casamento lead ↔ campanha e funil por campanha |
| `conversions.js` | payloads do Google `uploadClickConversions` e da Meta Conversions API |
| `identity.js` / `sha256.js` | normalização de e-mail/telefone/nome e hash SHA-256 em JS puro |
| `i18n.js` / `format.js` / `html.js` | textos pt-BR/en, números e moeda, HTML de e-mail |
| `demo.js` | dados fictícios no formato real das APIs, com problemas plantados |

## Testes

```bash
npm test
```

- `test/lib.test.js`: hash comparado com o `crypto` do Node, fusos e horário de verão, formatos de data de CRM, telefones, normalização das APIs.
- `test/rules.test.js`: cada regra de alerta (dispara e não dispara), relatório, funil.
- `test/conversions.test.js`: payloads de Google e Meta, hash, deduplicação, casos recusados, lote.
- `test/workflows.test.js`: estrutura do JSON (conexões, referências `$('Nome')`, nenhum segredo) e **execução de cada Code node gerado** num sandbox `vm` isolado, sem `require`, `process` ou `Buffer`, como no n8n.

No CI, os workflows também são importados num n8n de verdade (`n8n import:workflow`).

## Adicionando uma regra de alerta

1. Em `src/lib/alerts.js`, dentro de `detectAlerts`, chame `add('minha_regra', 'warning', scope, data)`.
2. Em `src/lib/i18n.js`, crie `rule_minha_regra` em pt-BR e en.
3. Se tiver limite configurável, coloque o padrão em `DEFAULT_ALERT_RULES` e no `alertRules` do node Configuração em `scripts/build.js`.
4. Teste em `test/rules.test.js`: um caso que dispara e um que não dispara.
5. `npm test`.

## Adicionando uma plataforma

1. Um `fromX()` em `normalize.js` que devolve linhas no formato comum.
2. Um node HTTP Request em `addAdsPipeline` (`scripts/build.js`) e a leitura dele nos scripts de `src/nodes/`.
3. Dados de exemplo em `demo.js` e o nome em `i18n.js`.
