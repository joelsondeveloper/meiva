# Limite (teto) do MEI: como a MEIva calcula

> **Precisa de validação de um contador.** É uma estimativa pelo que a pessoa
> anota na MEIva, para ela acompanhar. Não substitui contador nem Receita, e a
> tela e a IA dizem isso.

Código: `src/lib/mei/teto.ts` (regra) e `faturamento_do_ano` (soma, no banco,
migração 0013). Todos os números vêm de `parametros_mei` do ano
([parametros.md](./parametros.md)). Sem a linha do ano, nada é mostrado.

## Faturamento do ano

Soma, no banco (função `security invoker`, então o RLS vale), das **vendas não
anuladas** do ano-calendário:

- conta: `natureza = 'venda'`, inclusive **fiado no dia da venda** (é receita
  do negócio, mesmo sem o dinheiro ter entrado);
- não conta: caixa inicial / dinheiro do dono (`aporte`), **recebimento de
  fiado** (já contado no dia da venda), retirada pessoal, despesas e qualquer
  lançamento anulado.

Suposição a validar: o teto do MEI é sobre a receita bruta (regime de
competência). Quem anota só pelo caixa pode ter diferenças.

## Limite

- CNPJ aberto antes do ano (ou sem CNPJ informado): **teto anual**.
- CNPJ aberto **no** ano: **proporcional**, meses desde o mês de abertura
  (inclusive) até dezembro × teto mensal. Ex.: aberto em 10/03 → 10 meses.
- CNPJ aberto depois do ano consultado: sem limite (não mostra).

## Faixas

Percentual = faturamento × 100 ÷ limite, arredondado para baixo.

| faixa | quando | texto |
| --- | --- | --- |
| normal | até 79% | "Dentro do limite." |
| atenção | de 80% até o limite | "Atenção: perto do limite." |
| passou | acima do limite, até limite + tolerância (20%) | "Passou do limite: converse com um contador." |
| passou muito | acima de limite + tolerância | "Passou mais de 20%: procure um contador logo." |

A IA responde "quanto falta pro limite?" com a mesma conta (ferramenta
`consultar_mei`), e o servidor confere que ela não inventou valor.

## O que não é considerado (a validar)

- Desenquadramento, regras de exclusão e o que fazer depois de passar do limite:
  o app só manda conversar com um contador.
- Atividades que não podem ser MEI, funcionário contratado, outras empresas.
- Mudanças da LC 238/2026 (teto de 2027 e 2028) só valem quando o ano for
  cadastrado em `parametros_mei`.
