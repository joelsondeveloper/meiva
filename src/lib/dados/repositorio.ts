import { RepositorioMemoria } from "@/lib/agente/repositorio-memoria";
import { hojeBR } from "@/lib/datas";
import type { Lancamento } from "@/lib/interpreter/schema";
import { repositorioSupabase } from "@/lib/lancamentos/repository";
import type { RepositorioLancamentos } from "@/lib/lancamentos/tipos";
import { somarDias } from "./periodo";

/**
 * Repositório usado pelas páginas Resumo e Fiados (server components) e pelas
 * rotas /api/lancamentos (listar, anular, restaurar, corrigir).
 *
 * Normalmente é o Supabase. Só em desenvolvimento, com MEIVA_DADOS_DEMO=1 (ou outro cenário),
 * usa um repositório em memória com dados fictícios: serve para tirar os
 * screenshots de docs/ sem expor dados reais. Em produção isso nunca liga.
 */
export function repositorioDasPaginas(): RepositorioLancamentos {
  const cenario = cenarioDemoAtivo();
  if (cenario) {
    demo ??= new RepositorioMemoria(dadosDemo(hojeBR(), cenario));
    return demo;
  }
  return repositorioSupabase;
}

/**
 * Cenário de dados fictícios pedido em MEIVA_DADOS_DEMO, ou null.
 * Em produção (NODE_ENV=production ou VERCEL_ENV=production) a variável é
 * sempre ignorada, mesmo que alguém a configure por engano na Vercel.
 */
export function cenarioDemoAtivo(
  env: Record<string, string | undefined> = process.env,
): CenarioDemo | null {
  if (env.NODE_ENV === "production" || env.VERCEL_ENV === "production") return null;
  const cenario = env.MEIVA_DADOS_DEMO;
  return cenario && Object.hasOwn(CENARIOS_DEMO, cenario) ? (cenario as CenarioDemo) : null;
}

let demo: RepositorioMemoria | undefined;

/**
 * Cenários dos screenshots. "1" é a semana padrão; os outros trocam só o dia
 * de hoje, para mostrar estados do Resumo (MEIVA_DADOS_DEMO=so-pix etc.).
 */
const CENARIOS_DEMO = {
  "1": "semana padrão (hoje: Pix, dinheiro e um fiado em aberto)",
  varias: "hoje: Pix, dinheiro, cartão e uma venda sem forma informada",
  "so-pix": "hoje: só vendas no Pix",
  "sem-entradas": "hoje: só um gasto, nenhuma entrada",
} as const;

type CenarioDemo = keyof typeof CENARIOS_DEMO;

/** Uma semana de uma doceria pequena, terminando em `hoje` (8 anotações hoje no cenário "1"). Nomes fictícios. */
export function dadosDemo(
  hoje: string,
  cenario: CenarioDemo = "1",
): (Lancamento & { created_at: string })[] {
  const dia = (n: number) => somarDias(hoje, -n);
  const l = (
    n: number,
    natureza: Lancamento["natureza"],
    valor: number,
    descricao: string,
    forma: Lancamento["forma_pagamento"],
    pessoa: string | null = null,
    hora = "10:00",
  ): Lancamento & { created_at: string } => ({
    natureza,
    tipo: natureza === "despesa" || natureza === "retirada_pessoal" ? "saida" : "entrada",
    valor_centavos: valor * 100,
    descricao,
    forma_pagamento: forma,
    data: dia(n),
    pessoa,
    // Brasília é UTC-3 o ano todo.
    created_at: new Date(`${dia(n)}T${hora}:00-03:00`).toISOString(),
  });

  const semana = [
    l(12, "aporte", 300, "troco para começar", "dinheiro"),
    l(9, "venda", 180, "encomenda de bolo de aniversário", "pix"),
    l(9, "despesa", 95, "farinha, açúcar e ovos", "dinheiro"),
    l(8, "venda", 60, "2 bolos de pote", "fiado", "Marta"),
    l(6, "venda", 120, "40 brigadeiros", "pix"),
    l(5, "venda", 80, "torta de limão", "fiado", "João"),
    l(4, "retirada_pessoal", 100, "mercado de casa", null),
    l(4, "venda", 75, "5 fatias de bolo", "cartao"),
    l(3, "venda", 25, "pudim pequeno", "fiado", "Dona Cida"),
    l(3, "despesa", 42, "embalagens", "pix"),
    l(2, "recebimento_fiado", 20, "Marta pagou parte", "pix", "Marta"),
    l(1, "venda", 90, "3 pudins", "dinheiro"),
    l(1, "despesa", 30, "conta de luz", "pix"),
    // Rosa: 7 fiados pequenos (a cobrança lista 5 e diz "e mais 2").
    l(11, "venda", 7, "café com bolo", "fiado", "Rosa Lima"),
    l(10, "venda", 5, "brigadeiro", "fiado", "Rosa Lima"),
    l(8, "venda", 6, "fatia de torta", "fiado", "Rosa Lima"),
    l(6, "venda", 4, "beijinho", "fiado", "Rosa Lima"),
    l(5, "venda", 8, "pudim pequeno", "fiado", "Rosa Lima"),
    l(3, "venda", 5, "brigadeiro", "fiado", "Rosa Lima"),
    l(1, "venda", 10, "bolo de pote", "fiado", "Rosa Lima"),
    // Paulo: comprou fiado e já pagou tudo (não aparece na lista, não recebe cobrança).
    l(7, "venda", 30, "bolo de fubá", "fiado", "Paulo"),
    l(2, "recebimento_fiado", 30, "Paulo pagou", "pix", "Paulo"),
    l(0, "venda", 50, "pudim", "pix", null, "08:12"),
    l(0, "venda", 36, "12 brigadeiros", "dinheiro", null, "09:05"),
    l(0, "despesa", 18, "leite condensado", "dinheiro", null, "09:40"),
    l(0, "venda", 45, "3 bolos de pote", "cartao", null, "10:20"),
    l(0, "despesa", 25, "gás", "pix", null, "11:02"),
    l(0, "venda", 12, "fatia de torta", "dinheiro", null, "11:48"),
    l(0, "venda", 24, "8 brigadeiros", "pix", null, "13:15"),
    l(0, "venda", 40, "bolo de cenoura", "fiado", "Marta", "14:30"),
  ];
  if (cenario === "1") return semana;

  const hojeDoCenario: Record<Exclude<CenarioDemo, "1">, (Lancamento & { created_at: string })[]> = {
    varias: [
      l(0, "venda", 50, "pudim", "pix"),
      l(0, "venda", 120, "bolo de chocolate", "pix"),
      l(0, "venda", 36, "12 brigadeiros", "dinheiro"),
      l(0, "venda", 45, "3 fatias de torta", "cartao"),
      l(0, "venda", 15, "brownie", null),
      l(0, "despesa", 18, "leite condensado", "dinheiro"),
    ],
    "so-pix": [l(0, "venda", 50, "pudim", "pix"), l(0, "venda", 80, "torta de limão", "pix")],
    "sem-entradas": [l(0, "despesa", 18, "leite condensado", "dinheiro")],
  };
  return [...semana.filter((x) => x.data !== hoje), ...hojeDoCenario[cenario]];
}
