# Parâmetros legais do MEI (tabela `parametros_mei`)

**Regra de ouro:** nenhum valor legal fica escrito no código. DAS, teto, salário
mínimo e dia de vencimento vêm SEMPRE de uma linha por ano da tabela
`public.parametros_mei` (migração `0013_mei_contas.sql`). Ano sem linha = o app
não mostra número nenhum: diz "Confira o valor no Portal do Empreendedor" com o
link oficial, no Resumo, na tela de contas, nos lembretes e nas respostas da IA
(o servidor barra a resposta que tiver valor em reais nesse caso).

> **Atualizar em janeiro de cada ano.** No dia 1º de janeiro o app passa a ler
> o ano novo. Se a linha não existir, o limite e o DAS somem da tela até ela ser
> cadastrada (o app continua funcionando, só sem esses números).

## Colunas

| coluna | o que é | onde conferir |
| --- | --- | --- |
| `ano` | ano-calendário | |
| `salario_minimo_centavos` | salário mínimo do ano | decreto do salário mínimo no Planalto |
| `das_comercio_centavos` | DAS mensal de quem vende produtos (INSS + ICMS) | notícia anual da Receita "Atualização de valores devidos" no Portal do Simples Nacional |
| `das_servicos_centavos` | DAS de quem presta serviços (INSS + ISS) | idem |
| `das_comercio_servicos_centavos` | DAS de quem faz os dois (INSS + ICMS + ISS) | idem |
| `das_dia_vencimento` | dia do mês em que vence o DAS (do mês seguinte ao da competência) | Portal do Empreendedor |
| `teto_anual_centavos` | limite de faturamento do ano | LC 123/2006, art. 18-A (e leis que a alterarem) |
| `teto_mensal_proporcional_centavos` | limite por mês, para quem abriu no ano | idem |
| `tolerancia_percentual` | excesso tolerado acima do teto (hoje, 20%) | idem |
| `fonte_url` | link principal da fonte (https) | |
| `fonte_descricao` | de onde veio cada número, em texto | |
| `conferido_em` | data em que alguém conferiu nas fontes | |

O DAS é 5% do salário mínimo (INSS) + R$ 1,00 de ICMS e/ou R$ 5,00 de ISS. Não
calcule: copie o valor publicado pela Receita.

## 2026 (já na migração 0013)

| | valor | fonte |
| --- | --- | --- |
| Salário mínimo | R$ 1.621,00 | [Decreto 12.797/2025](https://www.planalto.gov.br/ccivil_03/_ato2023-2026/2025/decreto/d12797.htm) |
| DAS comércio | R$ 82,05 | [Receita: valores devidos em 2026](https://www8.receita.fazenda.gov.br/simplesnacional/noticias/NoticiaCompleta.aspx?id=c3b2044c-ff97-432a-b33c-ecf2a3df6dc3) |
| DAS serviços | R$ 86,05 | idem |
| DAS comércio e serviços | R$ 87,05 | idem |
| Vencimento | dia 20 | [Portal do Empreendedor](https://www.gov.br/empresas-e-negocios/pt-br/empreendedor) |
| Teto anual | R$ 81.000,00 | [LC 123/2006, art. 18-A](https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm) |
| Teto por mês (proporcional) | R$ 6.750,00 | idem |
| Tolerância | 20% | idem |

Conferido em 13/12/2026.

## 2027 e 2028: NÃO cadastrados de propósito

A [LC 238/2026](https://www.planalto.gov.br/ccivil_03/LEIS/LCP/lcp238.htm)
(21/10/2026) muda o teto do MEI:

- **2027:** R$ 110.000,00 por ano (R$ 9.166,67 por mês de atividade);
- **a partir de 2028:** R$ 140.000,00 por ano (R$ 11.666,67 por mês).

A própria lei condiciona a mudança ao orçamento (art. 3º) e a regra dos 20% não
foi alterada. Por isso as linhas de 2027 e 2028 **não** estão na migração:
cadastre cada ano em janeiro, depois de conferir que a regra está valendo e com
o salário mínimo e o DAS novos publicados (o DAS de 2027 depende do salário
mínimo de 2027, que ainda não existe).

## Como cadastrar um ano novo

Só quem tem a chave de serviço (service_role) escreve nessa tabela: as pessoas
logadas só leem. No SQL Editor do Supabase (como `postgres`), ou numa migração
nova:

```sql
insert into public.parametros_mei (
  ano, salario_minimo_centavos,
  das_comercio_centavos, das_servicos_centavos, das_comercio_servicos_centavos, das_dia_vencimento,
  teto_anual_centavos, teto_mensal_proporcional_centavos, tolerancia_percentual,
  fonte_url, fonte_descricao, conferido_em
) values (
  2027, 0 /* salário mínimo em centavos */,
  0, 0, 0, 20,
  0, 0, 20,
  'https://… (notícia da Receita do ano)',
  'De onde veio cada número, com os links.',
  date '2027-01-05'
);
```

Antes de rodar:

1. Salário mínimo: decreto do ano no Planalto.
2. DAS: notícia "Atualização de valores devidos em AAAA" no Portal do Simples
   Nacional (Receita). Confira os três valores.
3. Vencimento: Portal do Empreendedor.
4. Teto e tolerância: LC 123/2006 art. 18-A atualizada (e a LC 238/2026).
5. `conferido_em` = o dia em que você conferiu. A tela mostra "valores
   conferidos em …".

Depois, abra o Resumo de uma conta com "MEI em dia" ligado e confira os números.
Para corrigir um valor errado, `update public.parametros_mei set … where ano = …`
(também só como service_role).
