# Changelog

Formato baseado em [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/). Versões seguem [SemVer](https://semver.org/lang/pt-BR/).

## [0.1.0] - 2026-12-02

Primeira versão pública (beta).

### Adicionado
- Workflow 01: relatório diário Google Ads + Meta Ads (e-mail HTML, Telegram, WhatsApp via Evolution API), com comparação vs média de 7 dias, destaques e ritmo do orçamento.
- Workflow 02: alertas de CPA, gasto sem conversão, pico de gasto, campanha que parou de entregar, queda de conversões da conta e ritmo do orçamento, com deduplicação.
- Workflow 03: funil real por campanha (custo por MQL, por venda e ROAS real) cruzando gasto e CRM.
- Workflow 04: conversões offline do CRM para Google Ads (`uploadClickConversions`) e Meta Conversions API, com hash, deduplicação, lote e modo de teste.
- Modo demonstração em todos os workflows, sem credenciais.
- Textos em pt-BR e inglês.
- Build sem dependências, testes com execução dos Code nodes em sandbox e CI com importação num n8n real.
