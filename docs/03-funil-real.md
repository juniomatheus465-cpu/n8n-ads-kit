# 03 · Funil real por campanha

As plataformas dizem quanto custa um **lead**. Este workflow mostra quanto custa um **MQL**, uma **venda** e qual o **ROAS real** de cada campanha, cruzando o gasto com a etapa em que cada lead está no seu CRM.

É onde aparece o problema mais caro do tráfego: a campanha com o lead mais barato quase sempre é a que menos qualifica.

Prévia: [`preview/03-funil-real.html`](preview/03-funil-real.html) e [`.txt`](preview/03-funil-real.txt).

## Ligando ao seu CRM

O workflow vem com um node **Leads do CRM** vazio. Troque pelo node do seu CRM:

| CRM | Node do n8n | Dica |
|-----|-------------|------|
| Pipedrive | Pipedrive → Deal → Get Many | o status `won` já é reconhecido como venda |
| HubSpot | HubSpot → Contact/Deal → Get Many | traga as propriedades de UTM e `hs_analytics_source` |
| RD Station CRM | HTTP Request na API de negociações + Edit Fields | mapeie `deal_stage.name` para `etapa` e a origem para `utm_source` |
| Kommo, Bitrix24, outros | HTTP Request na API do CRM + Edit Fields | renomeie para os campos da tabela abaixo |
| Google Sheets | Google Sheets → Get Rows | uma linha por lead |
| Qualquer banco | Postgres / MySQL | `SELECT` com uma linha por lead |

Regras para o node novo:

1. Mantenha o nome **Leads do CRM** (o node "Montar funil" procura por esse nome).
2. Em **Settings**, ligue **Always Output Data**.
3. Saia com **um item por lead**. Se o node devolver uma lista dentro de um item (`data`, `leads`, `results`, `items`, `deals`, `contacts`, `records`), ela é aberta automaticamente.

### Campos reconhecidos

Não precisa renomear nada: o kit procura os nomes mais comuns, em português e inglês, ignorando maiúsculas, acentos e espaços.

| Informação | Nomes aceitos |
|------------|---------------|
| Etapa | `stage`, `etapa`, `status`, `fase`, `event`, `pipeline_stage` |
| Valor da venda | `value`, `valor`, `amount`, `deal_value`, `revenue` (aceita `R$ 1.500,00`) |
| Data de criação | `created_at`, `criado_em`, `add_time`, `date`, `data` |
| Plataforma | `gclid`, `gbraid`, `wbraid` → Google · `fbclid`, `fbc` → Meta · senão `utm_source` |
| Campanha | `utm_campaign`, `campaign`, `campanha`, `campaign_id` |
| Contato | `email`, `telefone`, `phone`, `celular`, `whatsapp`, `nome`, `name` |

### Etapas do funil

Cada lead cai em uma de quatro etapas: `lead`, `mql`, `sql` ou `sale`. Os nomes do seu CRM são mapeados em `stageAliases`:

```js
stageAliases: {
  lead: ['novo', 'entrada'],
  mql: ['qualificado', 'lead qualificado'],
  sql: ['reuniao agendada', 'proposta'],
  sale: ['ganho', 'fechado ganho'],
},
```

O funil é cumulativo: um lead em `sale` também conta como `sql` e `mql`. Etapa não reconhecida conta como `lead`. Para medir bem, o CRM deve guardar a etapa **mais avançada** que o lead alcançou, mesmo se ele for perdido depois.

## Como o lead é ligado à campanha

1. **Plataforma:** gclid/gbraid/wbraid = Google; fbclid/fbc/lead_id da Meta = Meta; senão, pelo `utm_source` (google, facebook, instagram, ig, meta...).
2. **Campanha:** `utm_campaign` é comparado com o **ID** da campanha, depois com o **nome** (ignorando maiúsculas, acentos e pontuação), depois por nome **contido** (`pmax_catalogo_v2` acha "PMax | Catálogo").
3. Lead de uma plataforma sem campanha identificada vai para "(campanha não identificada)". Lead sem nada vai para "Outras origens".

**Dica de ouro:** use `{campaignid}` no `utm_campaign` do Google e `{{campaign.id}}` na Meta. Com ID, o casamento é exato mesmo se você renomear a campanha.

## O que o relatório aponta

- **Lead barato que não qualifica:** a campanha com menor custo por lead tem taxa de MQL abaixo da metade da média.
- **Menor custo por MQL:** onde vale colocar mais verba.
- **Gastou e não gerou MQL** no período.
- **Diferença de rastreamento:** a plataforma conta X conversões e o CRM registrou Y leads (diferença de 30% ou mais).
- **Leads sem origem:** mais de 15% chegaram sem gclid, fbclid ou UTM.

## Configuração

| Campo | Padrão | Para que serve |
|-------|--------|----------------|
| `lookbackDays` | `30` | dias analisados (completos, até ontem) |
| `funnelMinLeads` | `10` | mínimo de leads para comparar qualidade entre campanhas |
| `minSpend` | `50` | gasto mínimo para entrar em "gastou e não gerou MQL" |
| `stageAliases` | veja acima | nomes das etapas no seu CRM |

O resultado também sai em `rows` e `totals` no node "Montar funil", para você mandar para uma planilha ou banco.
