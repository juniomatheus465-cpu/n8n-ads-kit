# n8n-ads-kit

**Open source automations for paid media managers, ready to import into [n8n](https://n8n.io).**
Google Ads + Meta Ads: daily report, alerts, real funnel by campaign, and offline conversions from your CRM back to the ad platforms.

> 🇧🇷 The main documentation is in Portuguese: [README.md](README.md). Every workflow also supports English output (`language: 'en'`).

## What's inside

| # | Workflow | What it does | Runs |
|---|----------|--------------|------|
| 01 | Daily report | Yesterday's spend, conversions and CPA vs the previous 7-day average, by platform and campaign, with highlights and monthly budget pacing. HTML email + Telegram/WhatsApp. | Daily, 8am |
| 02 | Alerts | Only pings you when needed: CPA spike, spend without conversions, spend spike, campaign stopped delivering today, account conversions collapsed (broken tag/pixel), budget pacing. Never repeats an alert. | 9am, 12pm, 3pm, 6pm |
| 03 | Real funnel by campaign | Joins ad spend with your CRM: cost per **MQL**, per **sale** and **real ROAS** per campaign. Flags the "cheap lead that never qualifies". | Mondays, 8am |
| 04 | Offline conversions | Webhook your CRM calls when a lead becomes an MQL or a sale. Sends it to **Google Ads** (gclid + Enhanced Conversions for Leads) and the **Meta Conversions API**, with hashing, deduplication and test mode. | On CRM call |

## Try it in 2 minutes, no credentials

1. Download a file from [`workflows/`](workflows/).
2. In n8n: **Workflows → Import from File**.
3. Click **Test workflow**.

Every workflow ships with `demoMode: true`: it generates sample data in the exact API formats, with planted problems, so you see real output right away. Then set `language: 'en'` and your currency in the **Configuração** (configuration) node, add your credentials ([guide, in Portuguese](docs/credenciais.md)) and set `demoMode: false`.

## Under the hood

- Built-in n8n nodes only (HTTP Request, Code, IF, Schedule, Webhook). No community nodes.
- Official APIs: Google Ads API v26 and Meta Marketing API v26.0 (configurable).
- Dates in the ad account's time zone, not the server's.
- Pure JavaScript SHA-256, because n8n's Code node blocks `crypto` by default.
- Logic lives in small tested modules in [`src/lib/`](src/lib/); a zero-dependency build bundles only what each Code node needs into [`workflows/`](workflows/).

```bash
npm test         # builds the workflows and runs the tests (no npm install needed)
npm run preview  # renders docs/preview/ from the sample data
```

Tests cover the logic and also execute every generated Code node inside an isolated `vm` sandbox, like n8n does. CI imports all four workflows into a real n8n instance.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Issues and pull requests in English are welcome.

Not affiliated with Google, Meta or n8n. [MIT License](LICENSE).
