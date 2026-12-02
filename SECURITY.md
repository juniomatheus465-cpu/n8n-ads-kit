# Segurança

## Relatando uma vulnerabilidade

Não abra issue pública. Use **Security → Report a vulnerability** no GitHub deste repositório (aviso privado). Respondemos em até 7 dias.

## Boas práticas para quem usa o kit

- Credenciais ficam nas **credenciais do n8n**, nunca no node Configuração. A exceção é o developer token do Google Ads: não compartilhe um export do seu workflow com ele preenchido.
- No workflow 04, troque `webhookSecret` por um valor longo e aleatório. Com o valor padrão o webhook recusa tudo.
- Os dados pessoais enviados ao Google e à Meta saem com hash SHA-256, mas continuam sendo dados pessoais: tenha base legal (LGPD/GDPR) para enviá-los.
- Ao abrir issues, apague tokens, IDs de conta e dados de clientes de logs e prints.
