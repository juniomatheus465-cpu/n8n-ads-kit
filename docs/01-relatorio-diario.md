# 01 · Relatório diário

Todo dia às 8h chega um resumo de **ontem** comparado com a **média dos 7 dias anteriores**.

![fluxo](https://img.shields.io/badge/Gatilho-8h-blue) ![fluxo](https://img.shields.io/badge/Sa%C3%ADda-e--mail%20%7C%20Telegram%20%7C%20WhatsApp-green)

## O que vem no relatório

- **Investimento, conversões, CPA** e **ROAS** (ou cliques, se a conta não tem valor de conversão), cada um com a variação vs média de 7 dias.
- **Por plataforma**: Google Ads e Meta Ads lado a lado.
- **Campanhas** ordenadas por gasto, com o CPA de cada uma vs a média dela.
- **Destaques**: melhor CPA, pior CPA e campanhas gastando sem converter.
- **Ritmo do orçamento do mês**: quanto já foi, quanto vai fechar no ritmo atual e se estoura (só aparece se você preencher `monthlyBudget`).

Prévia com dados fictícios: [`preview/01-relatorio-diario.html`](preview/01-relatorio-diario.html) e [`.txt`](preview/01-relatorio-diario.txt).

## Configuração

Além das [credenciais](credenciais.md):

| Campo | Padrão | Para que serve |
|-------|--------|----------------|
| `monthlyBudget` | `{ google: 0, meta: 0 }` | orçamento do mês por plataforma. Aceita também `{ total: 50000 }` ou só um número |
| `minSpend` | `50` | gasto mínimo para uma campanha aparecer em "gastando sem converter" |
| `maxCampaigns` | `12` | linhas da tabela; o resto vira "Outras N campanhas" |
| `language` | `'pt-BR'` | `'pt-BR'` ou `'en'` |
| `currency` | `'BRL'` | moeda das contas (Google e Meta precisam estar na mesma) |

## Usar só Google ou só Meta

Selecione o node da plataforma que você não usa e aperte **D** para desativar. Ele passa a repassar os dados adiante e o relatório sai só com a outra.

## Como os números são calculados

- **Conversões do Google**: `metrics.conversions`, ou seja, as ações marcadas como **principais** na conta. Pode ter casas decimais por causa da atribuição baseada em dados.
- **Conversões da Meta**: soma dos `action_type` listados em `metaConversionActions`. Cuidado para não listar dois tipos que contam a mesma coisa (por exemplo `lead` já inclui `offsite_conversion.fb_pixel_lead`).
- **Média de 7 dias**: soma dos 7 dias antes de ontem dividida por 7. O CPA da média é gasto total ÷ conversões totais, não a média dos CPAs.
- **Projeção do mês**: gasto do mês até ontem ÷ dias passados × dias do mês.

## Problemas comuns

| Sintoma | Causa provável |
|---------|----------------|
| Aviso "Google Ads: não foi possível buscar os dados (…)" | credencial expirada, developer token sem acesso ou `googleLoginCustomerId` errado |
| `USER_PERMISSION_DENIED` | a conta está sob uma MCC: preencha `googleLoginCustomerId` com o ID dela |
| Meta com conversões zeradas | `metaConversionActions` não bate com o evento que você otimiza |
| Relatório chega com o dia errado | fuso: confira `timeZone` e o fuso do workflow |
