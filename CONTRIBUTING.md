# Contribuindo

Obrigado por querer ajudar! Issues e pull requests em português ou inglês são bem-vindos.

## Antes de começar

- **Bug:** abra uma issue com o template de bug. Diga a versão do n8n, qual workflow e o que apareceu na execução (sem tokens nem dados de clientes).
- **Ideia grande** (nova plataforma, novo workflow): abra uma issue antes, para alinharmos o desenho.
- **Primeira contribuição?** Procure issues com a etiqueta `good first issue` ou um item do Roadmap no README.

## Ambiente

Só precisa de Node 18 ou mais novo. Não há dependências para instalar.

```bash
npm test          # gera os workflows e roda todos os testes
npm run preview   # gera docs/preview/ com os dados de exemplo
```

## Regras do projeto

1. **Nunca edite `workflows/*.json` à mão.** A lógica fica em `src/lib/`, o script de cada Code node em `src/nodes/` e a montagem dos workflows em `scripts/build.js`. Rode `npm run build` e commite o JSON gerado junto.
2. **Toda mudança de lógica vem com teste.** Uma regra nova precisa de um caso que dispara e um que não dispara.
3. **Zero dependências** em `src/`. O código roda dentro do Code node do n8n, sem `require` de pacotes nem de módulos do Node.
4. **Textos para o usuário vão em `src/lib/i18n.js`**, em pt-BR e en.
5. **Nada de dados reais.** Nenhum token, ID de conta, e-mail ou nome de cliente em código, teste, issue ou print. Use `example.com` e IDs inventados.
6. **Só nodes nativos do n8n** nos workflows.

## Pull request

- Uma mudança por PR, com descrição do que muda e como testou.
- `npm test` passando (o CI roda nas versões 18, 20 e 22 do Node e importa os workflows num n8n de verdade).
- Se mudou algo que o usuário vê, atualize o guia em `docs/` e o `CHANGELOG.md`.

Ao contribuir, você concorda que seu código seja publicado sob a [licença MIT](LICENSE) e com o [código de conduta](CODE_OF_CONDUCT.md).
