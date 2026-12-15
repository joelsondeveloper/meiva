/**
 * Modo de demonstração (MEIVA_DADOS_DEMO): dados fictícios em memória e SEM
 * login, só para tirar os screenshots de docs/ no computador.
 *
 * Só liga com as duas condições:
 *   * NODE_ENV === "development" (o `next dev`; build e testes nunca ligam);
 *   * fora da Vercel, ou no `vercel dev` (VERCEL_ENV ausente ou "development").
 * Em produção e nos previews da Vercel a variável é ignorada, mesmo que alguém
 * a configure por engano: senão, um preview ficaria aberto sem login.
 */

/**
 * Cenários dos screenshots. "1" é a semana padrão; os outros trocam só o dia
 * de hoje, para mostrar estados do Resumo (MEIVA_DADOS_DEMO=so-pix etc.).
 */
export const CENARIOS_DEMO = {
  "1": "semana padrão (hoje: Pix, dinheiro e um fiado em aberto)",
  varias: "hoje: Pix, dinheiro, cartão e uma venda sem forma informada",
  "so-pix": "hoje: só vendas no Pix",
  "sem-entradas": "hoje: só um gasto, nenhuma entrada",
  estoque: "loja de roupa com Produtos e Estoque ligados (uma peça para conferir e uma acabando)",
  mei: "MEI em dia e Contas do mês ligados: teto em 47%, aluguel vence hoje, internet atrasada",
  "mei-das": "como \"mei\", mas hoje é o dia do vencimento do DAS (aparece o cartão do DAS)",
  "mei-atencao": "como \"mei\", com o teto em 86% (atenção)",
  "mei-passou": "como \"mei\", com o teto em 107% (passou do limite)",
  "mei-muito": "como \"mei\", com o teto em 131% (passou mais de 20%)",
  "mei-sem-ano": "como \"mei\", mas sem os valores do ano cadastrados (nenhum número na tela)",
  novo: "conta nova: nada anotado, boas-vindas do primeiro acesso e nenhuma função extra ligada",
} as const;

export type CenarioDemo = keyof typeof CENARIOS_DEMO;

/** Id fixo da "pessoa" do modo demonstração (não existe no banco). */
export const USUARIO_DEMO = "00000000-0000-4000-8000-00000000de30";

/** Cenário pedido em MEIVA_DADOS_DEMO, ou null (o normal). */
export function cenarioDemoAtivo(
  env: Record<string, string | undefined> = process.env,
): CenarioDemo | null {
  if (env.NODE_ENV !== "development") return null;
  if (env.VERCEL_ENV && env.VERCEL_ENV !== "development") return null;
  const cenario = env.MEIVA_DADOS_DEMO;
  return cenario && Object.hasOwn(CENARIOS_DEMO, cenario) ? (cenario as CenarioDemo) : null;
}
