# n8n-ads-kit

**Automações open source para gestores de tráfego, prontas para importar no [n8n](https://n8n.io).**
Google Ads + Meta Ads: relatório diário, alertas, funil real por campanha e conversões offline do CRM de volta para as plataformas.

[![Licença MIT](https://img.shields.io/badge/licença-MIT-blue.svg)](LICENSE)
![Node 18+](https://img.shields.io/badge/node-18%2B-brightgreen)
![Dependências: zero](https://img.shields.io/badge/dependências-0-brightgreen)
![Status: beta](https://img.shields.io/badge/status-beta-orange)
[![CI](https://github.com/juniomatheus465-cpu/n8n-ads-kit/actions/workflows/ci.yml/badge.svg)](https://github.com/juniomatheus465-cpu/n8n-ads-kit/actions/workflows/ci.yml)

> 🇺🇸 [Read in English](README.en.md)

---

## Por que existe

Quem gerencia tráfego passa as manhãs abrindo o Google Ads e o Gerenciador de Anúncios para ver se algo quebrou, e descobre tarde demais que o pixel parou, que o cartão foi recusado ou que a campanha "barata" só traz lead ruim.

Este kit faz esse trabalho sozinho, dentro do seu n8n, sem mensalidade e sem mandar seus dados para terceiros.

## O que vem no kit

| # | Workflow | O que faz | Quando roda |
|---|----------|-----------|-------------|
| 01 | [**Relatório diário**](docs/01-relatorio-diario.md) | Investimento, conversões e CPA de ontem vs média dos 7 dias anteriores, por plataforma e campanha, com destaques e ritmo do orçamento do mês. E-mail em HTML + Telegram/WhatsApp. | Todo dia, 8h |
| 02 | [**Alertas**](docs/02-alertas.md) | Avisa só quando precisa: CPA disparou, gastou sem converter, gasto explodiu, campanha parou de gastar hoje, conversões da conta despencaram (tag/pixel quebrado), orçamento vai estourar. Não repete alerta. | 9h, 12h, 15h, 18h |
| 03 | [**Funil real por campanha**](docs/03-funil-real.md) | Cruza o gasto com o CRM: custo por **MQL**, por **venda** e **ROAS real** de cada campanha. Aponta o "lead barato que não qualifica". | Segunda, 8h |
| 04 | [**Conversões offline**](docs/04-conversoes-offline.md) | Webhook que o CRM chama quando o lead vira MQL ou venda. Envia para o **Google Ads** (gclid + Enhanced Conversions) e para a **Meta Conversions API**, com hash, deduplicação e modo de teste. | Quando o CRM chamar |

### Exemplo: o que chega no seu WhatsApp

```
📊 Relatório de mídia paga · ter., 01/12

Investimento: R$ 1.430,47 (▲ 9% vs méd. 7d)
Conversões: 36 (▼ 15% vs méd. 7d)
CPA: R$ 39,74 (▲ 29% vs méd. 7d)

• Google Ads: R$ 907,21 · 16 conv · CPA R$ 56,70
• Meta Ads: R$ 523,26 · 20 conv · CPA R$ 26,16

🏆 Melhor CPA: Leads | Formulário nativo | Aberto (Meta Ads): R$ 14,86
⚠️ Pior CPA: Pesquisa | Genérica | Fundo de funil (Google Ads): R$ 86,08
💸 Gastando sem converter: Conversão | Remarketing 30d (Meta Ads): R$ 126,51
```

```
🚨 3 alerta(s) de mídia, 1 crítico(s)

🔴 Leads | Lookalike 1% clientes (Meta Ads): não gastou nada hoje até agora, e ontem gastou R$ 183,70.
   Verifique pagamento, anúncios reprovados e orçamento.
🟠 Pesquisa | Concorrentes (Google Ads): CPA de ontem foi R$ 127,60, 79% acima da média de 7 dias (R$ 71,25).
🟠 Conversão | Remarketing 30d (Meta Ads): gastou R$ 134,28 ontem sem nenhuma conversão.
```

```
🧭 Funil real 02/11 a 01/12: 1.375 leads, 380 MQL, custo por MQL R$ 102,95

💡 Leads | Formulário nativo | Aberto (Meta Ads): tem o lead mais barato (R$ 15,04),
   mas só 10% viram MQL (média 28%). É lead barato que não qualifica.
💡 Pesquisa | Marca (Google Ads) tem o menor custo por MQL: R$ 37,44.
```

Os e-mails em HTML estão em [`docs/preview/`](docs/preview/) (dados fictícios).

## Comece em 2 minutos, sem credencial nenhuma

1. Baixe um arquivo da pasta [`workflows/`](workflows/).
2. No n8n: **Workflows → Import from File**.
3. Clique em **Test workflow**.

Todo workflow vem com `demoMode: true`. Ele gera dados de exemplo no mesmo formato das APIs, já com problemas plantados (uma campanha que parou, um CPA que disparou, um lead barato que não qualifica), e você vê o resultado na hora.

Para usar com as suas contas, siga o [guia de credenciais](docs/credenciais.md), preencha o node **Configuração** e mude `demoMode` para `false`. É o único node que você precisa editar.

## Como funciona por dentro

```mermaid
flowchart LR
  A[Gatilho] --> B[Configuração]
  B --> C[Período]
  C --> D{Modo demo?}
  D -- sim --> E[Dados de exemplo]
  D -- não --> F[Google Ads API] --> G[Meta Marketing API]
  E --> H[Montar relatório / alertas / funil]
  G --> H
  H --> I[E-mail]
  H --> J[Telegram]
  H --> K[WhatsApp]
```

- **Só nodes nativos do n8n.** Nada de node da comunidade para instalar: HTTP Request, Code, IF, Schedule, Webhook.
- **APIs oficiais e atuais:** Google Ads API v26 (`googleAds:searchStream`, `uploadClickConversions`) e Meta Marketing API v26.0 (`/insights`, Conversions API). A versão fica no node Configuração.
- **Datas no fuso da conta**, não do servidor. "Ontem" é ontem em São Paulo, mesmo se o n8n rodar em UTC.
- **Hash SHA-256 em JavaScript puro**, porque o Code node do n8n bloqueia o módulo `crypto` por padrão.
- **Falha não derruba o relatório:** se uma API cair, o relatório sai com um aviso, e no workflow de alertas a falha vira alerta.

A lógica fica em [`src/lib/`](src/lib/), em módulos pequenos e testados. Um build sem dependências ([`scripts/build.js`](scripts/build.js)) coloca dentro de cada Code node só o código que ele usa e gera os JSON de [`workflows/`](workflows/). Detalhes em [docs/arquitetura.md](docs/arquitetura.md).

## Desenvolvimento

```bash
git clone https://github.com/juniomatheus465-cpu/n8n-ads-kit.git && cd n8n-ads-kit
npm test          # gera os workflows e roda os testes
npm run preview   # gera docs/preview/ com os dados de exemplo
```

Sem `npm install`: o projeto não tem dependências. Precisa de Node 18 ou mais novo.

Os testes cobrem a lógica (hash, datas, fusos, normalização das APIs, regras de alerta, funil, payloads de conversão) e também **executam o código de cada Code node gerado** num sandbox isolado, como o do n8n. No CI, os 4 workflows também são importados num n8n de verdade.

## Roadmap

Ideias abertas para quem quiser contribuir (boas para hackathon e primeira contribuição):

- [ ] Exemplos prontos de **Leads do CRM** para Pipedrive, RD Station CRM, HubSpot, Kommo e Google Sheets
- [ ] Exportar o resumo diário para **Google Sheets** (histórico e Looker Studio)
- [ ] **TikTok Ads** e **LinkedIn Ads** no relatório e nos alertas
- [ ] Alerta de **anúncio reprovado** e de **cartão recusado** direto da API
- [ ] **Resumo em linguagem natural** com um LLM (opcional) no fim do relatório
- [ ] Envio para **Slack** e **Discord**
- [ ] Comparação com a **mesma semana do mês anterior**
- [ ] Mais idiomas além de pt-BR e inglês

Abra uma issue antes de começar algo grande, para alinharmos.

## Contribuindo

Veja [CONTRIBUTING.md](CONTRIBUTING.md). Toda mudança de lógica vem com teste, e os workflows são sempre gerados pelo build, nunca editados à mão.

## Aviso

Projeto independente, sem ligação com Google, Meta ou n8n. Use por sua conta: confira os números com as plataformas antes de tomar decisões de verba, e teste o envio de conversões com `googleValidateOnly` e `metaTestEventCode` antes de ligar em produção.

## Licença

[MIT](LICENSE)
