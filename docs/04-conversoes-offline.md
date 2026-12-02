# 04 · Conversões offline (CRM → Google Ads + Meta)

Quando um lead muda de etapa no CRM (virou MQL, agendou reunião, comprou), o CRM chama este webhook e a conversão volta para o Google Ads e para a Meta. Assim o algoritmo aprende quem vira cliente e passa a buscar **lead bom**, não só formulário preenchido.

```
CRM ──POST──▶ Webhook ─▶ Montar conversões ─┬─▶ Responder ao CRM
                                             ├─▶ Google Ads: uploadClickConversions
                                             └─▶ Meta: Conversions API ─▶ Conferir envios
```

## O que o workflow cuida por você

- **Hash SHA-256** de e-mail, telefone, nome e ID, com a normalização que cada plataforma exige (os pontos do Gmail só para o Google, telefone com DDI 55, nomes sem acento quebrado).
- **Data no formato do Google** (`2026-12-02 15:00:00-03:00`), no fuso da conta.
- **Deduplicação:** `orderId` no Google e `event_id` na Meta (`<id do lead>-<etapa>`). Se o CRM mandar o mesmo evento duas vezes, ele não conta em dobro.
- **gclid, gbraid ou wbraid** no Google; sem nenhum deles, envia por e-mail/telefone (Enhanced Conversions for Leads).
- **fbc** montado a partir do `fbclid` e `lead_id` dos formulários nativos da Meta.
- **Lotes:** até 1.000 leads por requisição, numa chamada por plataforma.
- **Falha parcial do Google vira erro**: o Google responde 200 mesmo quando recusa uma conversão; o node "Conferir envios" transforma isso em erro de execução no n8n.

## Passo a passo

1. **Importe** `workflows/04-conversoes-offline.json`.
2. **Teste sem credencial nenhuma:** clique em **Test workflow**. Ele usa o lead de exemplo e mostra, no node "Montar conversões", exatamente o que seria enviado.
3. **Google Ads:** crie uma ação de conversão do tipo **Importar → CRM / cliques** para cada etapa que quer enviar (ex.: "MQL", "Venda"). Abra a ação; o número depois de `ctId=` na URL é o ID. Preencha `googleConversionActions`, por exemplo `{ mql: '123456789', sale: '987654321' }`.
4. **Meta:** no Gerenciador de Eventos, use o conjunto de dados (pixel) da conta. Preencha `metaPixelId` e, em `metaEvents`, o nome do evento de cada etapa.
5. **Modo seguro primeiro:** deixe `googleValidateOnly: true` (o Google valida sem gravar) e preencha `metaTestEventCode` com o código da aba **Eventos de teste**. Rode o teste e confira.
6. **Segredo:** troque `webhookSecret` por um valor longo e aleatório. Enquanto for o padrão, o webhook recusa tudo (HTTP 503).
7. **Ative** o workflow, mude `googleValidateOnly` para `false`, apague `metaTestEventCode` e configure o CRM.

## Como o CRM chama

`POST https://seu-n8n.com/webhook/ads-kit/conversao` com o header `x-ads-kit-secret: <seu segredo>` (ou `?secret=` na URL, se o CRM não deixar mandar header).

```bash
curl -X POST "https://seu-n8n.com/webhook/ads-kit/conversao" \
  -H "Content-Type: application/json" \
  -H "x-ads-kit-secret: SEU_SEGREDO" \
  -d '{
    "event": "mql",
    "lead_id": "12345",
    "occurred_at": "2026-12-02T15:00:00-03:00",
    "email": "maria@example.com",
    "phone": "(11) 98765-4321",
    "name": "Maria Silva",
    "gclid": "EAIaIQobChMI...",
    "fbclid": "IwAR...",
    "value": 1500
  }'
```

Também aceita uma lista `[ {...}, {...} ]` ou `{ "leads": [ ... ] }`, e os mesmos nomes de campo do [workflow 03](03-funil-real.md#campos-reconhecidos) (etapa, telefone, valor...).

| Campo | Obrigatório | Observação |
|-------|-------------|------------|
| `event` ou `etapa` | sim | mapeado por `stageAliases` para `lead`, `mql`, `sql` ou `sale` |
| `lead_id` | recomendado | ID no CRM; vira `orderId`, `event_id` e `external_id` |
| `occurred_at` | recomendado | quando a etapa mudou. Sem fuso = fuso da conta. Sem data = agora |
| `email`, `phone` | recomendado | quanto mais dados, maior a correspondência |
| `gclid` / `gbraid` / `wbraid` | para o Google | capture na landing page e guarde no CRM |
| `fbclid` ou `fbc`, `fbp`, `meta_lead_id` | para a Meta | `meta_lead_id` para leads de formulário nativo |
| `click_at` | opcional | data do clique, para montar o `fbc` corretamente |
| `value`, `currency` | opcional | valor da venda (aceita `R$ 1.500,00`) |

Resposta:

```json
{
  "ok": true,
  "received": 1,
  "google": { "queued": 1, "validateOnly": true },
  "meta": { "queued": 1, "testEventCode": "TEST12345" },
  "results": [{ "leadId": "12345", "stage": "mql", "google": "queued", "meta": "queued" }],
  "warnings": []
}
```

Quando um lead não pode ir para uma plataforma, `results` diz por quê (`no_conversion_action`, `no_identifier`, `event_too_old`...).

Exemplo completo do que é enviado: [`preview/04-conversoes-offline.json`](preview/04-conversoes-offline.json).

## Regras das plataformas que valem lembrar

- **Google:** o clique precisa ter até 90 dias, e a conversão tem que ser posterior ao clique. Para enviar sem gclid, ative **Enhanced Conversions for Leads** na conta. Se seus usuários estão no Espaço Econômico Europeu, preencha `googleConsent`.
- **Meta:** eventos com mais de 7 dias são recusados. Mande a mudança de etapa assim que ela acontecer, não num lote semanal.
- **Privacidade:** você é responsável por ter base legal (LGPD) para enviar dados de clientes às plataformas. Os dados pessoais saem sempre com hash, mas mesmo assim são dados pessoais.
