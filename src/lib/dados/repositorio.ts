import { RepositorioMemoria } from "@/lib/agente/repositorio-memoria";
import { RepositorioHabilidadesMemoria } from "@/lib/habilidades/repositorio-memoria";
import { RepositorioEstoqueMemoria } from "@/lib/estoque/repositorio-memoria";
import { hojeBR } from "@/lib/datas";
import type { Lancamento } from "@/lib/interpreter/schema";
import { type CenarioDemo, USUARIO_DEMO } from "./modo-demo";
import { somarDias } from "./periodo";

export { cenarioDemoAtivo } from "./modo-demo";

/**
 * Guardado em globalThis, e não numa variável do módulo: no `next dev` as
 * rotas da API e as páginas podem carregar cópias separadas deste arquivo, e
 * cada uma teria seus próprios dados de demonstração.
 */
const global = globalThis as typeof globalThis & {
  __meivaDemo?: RepositorioMemoria;
  __meivaHabilidadesDemo?: RepositorioHabilidadesMemoria;
  __meivaEstoqueDemo?: Promise<RepositorioEstoqueMemoria>;
};

/**
 * Repositório em memória com a semana fictícia do modo demonstração
 * (MEIVA_DADOS_DEMO, só em `next dev`; ver ./modo-demo.ts). Um só por
 * processo: anular e corrigir nos screenshots continuam valendo até reiniciar.
 */
export function repositorioDemo(cenario: CenarioDemo): RepositorioMemoria {
  global.__meivaDemo ??= new RepositorioMemoria(dadosDemo(hojeBR(), cenario), { userId: USUARIO_DEMO });
  return global.__meivaDemo;
}

/** Produtos e estoque do modo demonstração (vazio fora do cenário "estoque"). */
export function estoqueDemo(cenario: CenarioDemo): Promise<RepositorioEstoqueMemoria> {
  global.__meivaEstoqueDemo ??= montarEstoqueDemo(cenario);
  return global.__meivaEstoqueDemo;
}

async function montarEstoqueDemo(cenario: CenarioDemo) {
  const estoque = new RepositorioEstoqueMemoria(repositorioDemo(cenario), undefined, () => new Date().toISOString());
  if (cenario !== "estoque") return estoque;
  const peca = (nome: string, tamanho: string | null, preco: number) => ({
    nome,
    nome_normalizado: nome.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase(),
    tamanho,
    cor: null,
    preco_produto_novo: preco,
  });
  const blusaM = await estoque.contar(peca("Blusa", "M", 5000), 2);
  const blusaG = await estoque.contar(peca("Blusa", "G", 5000), 6);
  const calca38 = await estoque.contar(peca("Calça", "38", 9000), 4);
  const calca40 = await estoque.contar(peca("Calça", "40", 9000), 5);
  await estoque.criarPeca(peca("Saia", null, 6000));
  await estoque.atualizarPeca(blusaG.peca_id, { estoque_minimo: 2 });
  await estoque.atualizarPeca(calca38.peca_id, { estoque_minimo: 3 });
  await estoque.atualizarPeca(calca40.peca_id, { estoque_minimo: 2 });
  await estoque.atualizarProduto(blusaM.produto_id, { custo_centavos: 2800 });
  await estoque.entrada([{ peca_id: blusaG.peca_id, quantidade: 4 }], "entrada", null);
  const venda = (pecaId: string, quantidade: number, unit: number, descricao: string) => ({
    lancamento: {
      tipo: "entrada" as const,
      natureza: "venda" as const,
      valor_centavos: quantidade * unit,
      descricao,
      forma_pagamento: "pix" as const,
      pessoa: null,
      data: hojeBR(),
    },
    itens: [{ peca_id: pecaId, quantidade, preco_unit_centavos: unit }],
  });
  await estoque.registrarVendas([venda(calca38.peca_id, 2, 9000, "2 calças 38")]);
  await estoque.registrarVendas([venda(blusaM.peca_id, 3, 5000, "3 blusas M")]);
  return estoque;
}

/**
 * Habilidades do modo demonstração. Cenário "novo": conta que acabou de
 * entrar (boas-vindas e nada ligado). Os outros: quem já usa, com os Fiados
 * ligados e um marco feito (para o cartão de marcos aparecer).
 */
export function habilidadesDemo(cenario: CenarioDemo): RepositorioHabilidadesMemoria {
  if (global.__meivaHabilidadesDemo) return global.__meivaHabilidadesDemo;
  const habilidades = new RepositorioHabilidadesMemoria(USUARIO_DEMO);
  global.__meivaHabilidadesDemo = habilidades;
  if (cenario !== "novo") {
    const antes = "2026-11-20T12:00:00.000Z";
    void habilidades.salvarPerfil({
      nome: "Cida",
      segmento: "Doces",
      boas_vindas_concluida_em: antes,
      boas_vindas_passo: 6,
      marcos: { primeira_venda: antes },
    });
    void habilidades.salvar({
      habilidade: "fiado",
      ligada: true,
      ligada_em: antes,
      origem: "migracao",
      recusas: 0,
      ultima_recusa_em: null,
      bloqueada_ate: null,
      ultima_sugestao_em: null,
      aba_aberta_em: antes,
    });
  }
  if (cenario.startsWith("mei")) {
    for (const habilidade of ["mei", "contas"] as const) {
      void habilidades.salvar({
        habilidade,
        ligada: true,
        ligada_em: "2026-11-20T12:00:00.000Z",
        origem: "menu",
        recusas: 0,
        ultima_recusa_em: null,
        bloqueada_ate: null,
        ultima_sugestao_em: null,
        aba_aberta_em: null,
      });
    }
  }
  if (cenario === "estoque") {
    void habilidades.salvarPerfil({ segmento: "Roupas", marcos: { escondido: true } });
    for (const habilidade of ["produtos", "estoque"] as const) {
      void habilidades.salvar({
        habilidade,
        ligada: true,
        ligada_em: "2026-11-20T12:00:00.000Z",
        origem: "menu",
        recusas: 0,
        ultima_recusa_em: null,
        bloqueada_ate: null,
        ultima_sugestao_em: null,
        aba_aberta_em: habilidade === "produtos" ? null : "2026-11-20T12:00:00.000Z",
      });
    }
  }
  return habilidades;
}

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
  if (cenario === "1" || cenario.startsWith("mei")) return semana;
  if (cenario === "novo") return [];
  if (cenario === "estoque") return semana.filter((x) => x.data !== hoje);

  const hojeDoCenario: Record<Exclude<CenarioDemo, "1" | "novo" | "estoque" | `mei${string}`>, (Lancamento & { created_at: string })[]> = {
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
  return [...semana.filter((x) => x.data !== hoje), ...hojeDoCenario[cenario as keyof typeof hojeDoCenario]];
}
