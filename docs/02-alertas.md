# 02 · Alertas

Roda às 9h, 12h, 15h e 18h e **só manda mensagem quando algo precisa de atenção**. Cada alerta é enviado uma vez: o n8n guarda o que já foi avisado (`$getWorkflowStaticData`), então você não recebe o mesmo problema quatro vezes no dia.

Prévia: [`preview/02-alertas.html`](preview/02-alertas.html) e [`.txt`](preview/02-alertas.txt).

## Regras

| Regra | Dispara quando | Gravidade |
|-------|----------------|-----------|
| **CPA disparou** | CPA de ontem ≥ média de 7 dias × (1 + `cpaIncrease`) | atenção; crítico se ≥ × (1 + `cpaCritical`) |
| **Gastou sem converter** | 0 conversões ontem, gasto ≥ `zeroConvSpendFactor` × CPA médio, e a campanha costuma converter | atenção |
| **Gasto explodiu** | gasto de ontem ≥ média diária × (1 + `spendSpike`) | atenção |
| **Parou de gastar hoje** | depois de `deliveryStopHour`, campanha que gastou ontem está zerada hoje e não está pausada | crítico |
| **Conversões da conta despencaram** | conversões de ontem caíram `conversionDrop` ou mais vs a média, na plataforma inteira. Normalmente é tag, pixel ou formulário quebrado | crítico |
| **Orçamento estourado** | gasto do mês ≥ `monthlyBudget` | crítico |
| **Vai estourar** | projeção do mês > orçamento × (1 + `pacingOver`) | atenção |
| **Vai sobrar** | projeção < orçamento × (1 − `pacingUnder`), a partir do 5º dia | info |
| **Falha na API** | não conseguiu buscar dados de uma plataforma | crítico |

Campanhas que gastaram menos que `minSpend` são ignoradas, para não alertar ruído. CPA só é comparado quando a campanha teve pelo menos `minBaselineConversions` conversões na semana.

As regras de ritmo do orçamento avisam uma vez por mês; as outras, uma vez por dia por campanha.

## Ajustando

Todos os limites estão em `alertRules` no node Configuração, com comentário em cada linha. Exemplos:

```js
alertRules: {
  minSpend: 200,       // conta grande: ignore campanhas que gastam menos de R$ 200/dia
  cpaIncrease: 0.3,    // mais sensível: avisa com CPA 30% acima
  deliveryStopHour: 10,
}
```

Para ver todos os alertas de novo (sem deduplicação) enquanto testa, use `dedupe: false`. No modo demo a deduplicação fica sempre desligada.

## Limitações conhecidas

- A Meta não informa no `/insights` se a campanha foi pausada de propósito. Se você pausar uma campanha da Meta que gastou ontem, pode receber um alerta "parou de gastar hoje" naquele dia (só um).
- Os dados de hoje das plataformas têm atraso de algumas horas. Por isso a regra "parou de gastar" só roda a partir de `deliveryStopHour`.
