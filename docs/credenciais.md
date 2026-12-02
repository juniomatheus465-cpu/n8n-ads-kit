# Credenciais

Você só precisa das credenciais das plataformas que for usar. Para testar, nenhuma: todo workflow tem `demoMode: true`.

As credenciais ficam guardadas no n8n, nunca no JSON do workflow. Os workflows chegam sem nenhuma credencial; ao abrir cada node de API, escolha ou crie a sua.

## Google Ads

Você precisa de três coisas:

1. **Developer token.** Google Ads → Ferramentas → Configuração → **Central de API**. Precisa ser de uma conta de administrador (MCC). Para ler dados das suas próprias contas, o acesso **Explorer** ou **Basic** basta. O token vai no campo `googleDeveloperToken` do node Configuração.
2. **Cliente OAuth no Google Cloud.** Crie um projeto, ative a **Google Ads API** e crie uma credencial **OAuth client ID** do tipo *Web application*. Em *Authorized redirect URIs*, cole a URL que o n8n mostra na tela da credencial (algo como `https://seu-n8n.com/rest/oauth2-credential/callback`).
3. **Credencial no n8n.** Crie uma credencial **Google Ads OAuth2 API**, cole o Client ID e o Client Secret e clique em *Sign in with Google* com um usuário que tenha acesso à conta de anúncios.

> **Atenção ao modo de teste:** se a tela de consentimento OAuth do seu projeto estiver em modo *Testing*, o Google expira o acesso a cada 7 dias. Publique o app (pode ficar como "não verificado" para uso interno) para o acesso não expirar.

No node Configuração:

| Campo | O que é |
|-------|---------|
| `googleCustomerId` | ID da conta de anúncios (com ou sem traços) |
| `googleLoginCustomerId` | ID da MCC, se você acessa a conta por uma. Vazio = mesmo ID da conta |
| `googleDeveloperToken` | o token do passo 1 |
| `googleApiVersion` | `v26` (troque quando o Google desativar a versão; veja a [tabela de versões](https://developers.google.com/google-ads/api/docs/sunset-dates)) |

## Meta Ads

1. **Token de acesso.** O jeito mais estável é um **usuário do sistema** no Gerenciador de Negócios: Configurações do negócio → Usuários → Usuários do sistema → Adicionar → Gerar token, com acesso à conta de anúncios (e ao conjunto de dados/pixel, se for usar o workflow 04). Permissões:
   - workflows 01, 02 e 03: `ads_read`
   - workflow 04: `ads_management` (enviar eventos para o conjunto de dados)
2. **Credencial no n8n.** Crie uma credencial **Facebook Graph API** e cole o token.

No node Configuração:

| Campo | O que é |
|-------|---------|
| `metaAdAccountId` | ID da conta de anúncios (`act_123...` ou só os números) |
| `metaApiVersion` | `v26.0` |
| `metaConversionActions` | quais `action_type` contam como conversão. Padrão `['lead']`. E-commerce: `['offsite_conversion.fb_pixel_purchase']` |
| `metaPixelId` (04) | ID do conjunto de dados no Gerenciador de Eventos |

## Entrega

| Canal | Credencial no n8n | Campos no Configuração |
|-------|-------------------|------------------------|
| E-mail | **SMTP** (Gmail com senha de app, Brevo, Amazon SES, etc.) | `emailTo`, `emailFrom` |
| Telegram | **Telegram API** (token do @BotFather) | `telegramChatId` |
| WhatsApp | **Header Auth** com nome `apikey` e a chave da sua [Evolution API](https://github.com/EvolutionAPI/evolution-api) | `whatsappNumber`, `evolutionApiUrl`, `evolutionInstance` |

O e-mail vem ligado. Telegram e WhatsApp vêm desativados: selecione o node e aperte **D** para ativar. Para mandar o relatório a um grupo do WhatsApp, use o ID do grupo no lugar do número.

## Fuso horário

Os workflows usam `America/Sao_Paulo` para o agendamento e para as datas. Se sua conta de anúncios usa outro fuso, mude `timeZone` no node Configuração e o fuso do workflow em **Workflow settings → Timezone**.
