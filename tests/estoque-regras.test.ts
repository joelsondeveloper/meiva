import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, test, vi } from "vitest";
import { RepositorioMemoria } from "@/lib/agente/repositorio-memoria";
import { anexarItens, comEstoque } from "@/lib/estoque/com-estoque";
import { filtrarProdutos, ordenarPecas, pecasVisiveis, situacao } from "@/lib/estoque/consultas";
import { procurarProduto, saoParecidos } from "@/lib/estoque/correspondencia";
import { aoContar, aoCorrigir, aoVender, aplicar, podeAjustar } from "@/lib/estoque/efeitos";
import { nomeDeProduto, normalizarCor, normalizarProduto, normalizarTamanho } from "@/lib/estoque/normalizacao";
import { RepositorioEstoqueMemoria } from "@/lib/estoque/repositorio-memoria";
import { criarRepositorioEstoqueSupabase } from "@/lib/estoque/repositorio-supabase";
import { avisoDeAcabando, perguntaDeContagem } from "@/lib/estoque/textos";
import { ErroNomeRepetido, type Peca, type ProdutoComPecas } from "@/lib/estoque/tipos";
import { planejarVenda } from "@/lib/estoque/venda";
import type { Lancamento } from "@/lib/interpreter/schema";

const peca = (extra: Partial<Peca> = {}): Peca => ({
  id: "pc1",
  produto_id: "p1",
  tamanho: "M",
  cor: null,
  preco_centavos: null,
  contagem: null,
  estoque_minimo: null,
  conferir: false,
  ...extra,
});

const produto = (nome: string, extra: Partial<ProdutoComPecas> = {}): ProdutoComPecas => ({
  id: `id-${nome}`,
  nome,
  nome_normalizado: normalizarProduto(nome),
  preco_centavos: 5000,
  custo_centavos: null,
  arquivado_em: null,
  criado_em: "2026-01-01T00:00:00.000Z",
  total: null,
  pecas: [],
  ...extra,
});

const venda = (valor: number): Lancamento => ({
  tipo: "entrada",
  natureza: "venda",
  valor_centavos: valor,
  descricao: "venda",
  forma_pagamento: "pix",
  pessoa: null,
  data: "2026-03-10",
});

describe("normalização", () => {
  test.each([
    ["blusas", "blusa"],
    ["  Calças  ", "calca"],
    ["BLUSA", "blusa"],
    ["jeans", "jeans"],
    ["calções", "calcao"],
  ])("produto %s -> %s", (entrada, saida) => expect(normalizarProduto(entrada)).toBe(saida));

  test("nome para a tela mantém o acento", () => expect(nomeDeProduto("calças")).toBe("Calça"));

  test.each([
    ["m", "M"],
    ["tam. gg", "GG"],
    ["38", "38"],
    ["tamanho único", "único"],
    ["", null],
  ])("tamanho %s", (entrada, saida) => expect(normalizarTamanho(entrada)).toBe(saida));

  test("cor em minúsculas", () => {
    expect(normalizarCor("Preta")).toBe("preto");
    expect(normalizarCor(" ")).toBeNull();
  });
});

describe("correspondência de produto", () => {
  const lista = [produto("Blusa"), produto("Calça"), produto("Saia", { arquivado_em: "2026-02-01T00:00:00.000Z" })];

  test("igual usa o mesmo", () => expect(procurarProduto("blusas", lista).tipo).toBe("igual"));
  test("parecido pergunta", () => {
    expect(procurarProduto("blusinha", lista)).toMatchObject({ tipo: "parecido", candidatos: [{ nome: "Blusa" }] });
  });
  test("diferente é novo", () => expect(procurarProduto("tênis", lista).tipo).toBe("novo"));
  test("arquivado não volta sozinho", () => expect(procurarProduto("saia", lista).tipo).toBe("novo"));
  test("palavras curtas diferentes não se misturam", () => expect(saoParecidos("saia", "calca")).toBe(false));
});

describe("preço", () => {
  const blusa = produto("Blusa");

  test("sem valor dito, usa o guardado", () => {
    const p = planejarVenda([{ produto: "blusas", quantidade: 2 }], null, [blusa]);
    expect(p).toMatchObject({ ok: true, valor_centavos: 10000, usados: [{ quantidade: 2, unit: 5000 }], precos: [] });
  });

  test("valor diferente: vale o dito e pergunta se atualiza", () => {
    const p = planejarVenda([{ produto: "blusa", quantidade: 1, preco_unit_centavos: 4500 }], null, [blusa]);
    expect(p).toMatchObject({ ok: true, valor_centavos: 4500, precos: [{ atual: 5000, novo: 4500, peca_id: null }] });
  });

  test("'por X' é o total e vira o unitário de cada peça", () => {
    const p = planejarVenda([{ produto: "saia", quantidade: 2 }], 9000, []);
    expect(p).toMatchObject({ ok: true, valor_centavos: 9000, itens: [{ preco_unit_centavos: 4500, preco_produto_novo: 4500 }] });
  });

  test("sem preço nenhum, não inventa", () => {
    expect(planejarVenda([{ produto: "saia", quantidade: 1 }], null, [])).toMatchObject({ ok: false, semPreco: ["Saia"] });
  });

  test("parecido fica de fora até responder", () => {
    const p = planejarVenda([{ produto: "blusinha", quantidade: 1 }], 4500, [blusa]);
    expect(p).toMatchObject({ ok: true, valor_centavos: 4500, itens: [], parecidos: [{ candidato: { nome: "Blusa" } }] });
  });
});

describe("peça repetida na frase", () => {
  test("vira um item só, e parecido pergunta uma vez", () => {
    const blusas = (quantidade: number) => ({ produto: "blusa", tamanho: "M", quantidade, preco_unit_centavos: 5000 });
    expect(planejarVenda([blusas(1), blusas(2)], null, [])).toMatchObject({ ok: true, valor_centavos: 15000, itens: [{ quantidade: 3 }] });
    const p = planejarVenda(
      [
        { produto: "blusinha", quantidade: 1, preco_unit_centavos: 4000 },
        { produto: "blusinhas", quantidade: 2, preco_unit_centavos: 4000 },
      ],
      null,
      [produto("Blusa")],
    );
    expect(p).toMatchObject({ ok: true, parecidos: [{ quantidade: 3 }] });
    expect(p.ok && p.parecidos).toHaveLength(1);
  });
});

describe("efeitos na contagem", () => {
  test("peça não contada só ganha histórico", () => {
    const passo = aoVender("a", null, 2);
    expect(passo.contado).toBe(false);
    expect(aplicar(null, false, passo)).toEqual({ contagem: null, conferir: false });
  });

  test("abaixo de zero aplica e marca para conferir", () => {
    expect(aplicar(2, false, aoVender("a", 2, 3))).toEqual({ contagem: -1, conferir: true });
  });

  test("informar acerta a contagem", () => {
    expect(aoContar("a", -1, 4)).toMatchObject({ tipo: "ajuste", quantidade: 5 });
    expect(aoContar("a", null, 4)).toMatchObject({ tipo: "contagem_inicial", quantidade: 4 });
  });

  test("corrigir mexe só na diferença", () => {
    const antes = [{ peca_id: "a", quantidade: 3, contada: true }];
    expect(aoCorrigir(antes, [{ peca_id: "a", quantidade: 4, contada: true }])).toMatchObject([{ quantidade: -1, contado: true }]);
    expect(aoCorrigir(antes, antes)).toEqual([]);
  });

  test("[−] não passa de zero", () => {
    expect(podeAjustar(0, -1)).toBe(false);
    expect(podeAjustar(null, 1)).toBe(false);
    expect(podeAjustar(0, 1)).toBe(true);
  });
});

describe("textos e consultas", () => {
  const efeito = {
    peca_id: "a",
    produto_id: "p",
    produto_nome: "Blusa",
    tamanho: "M",
    cor: null,
    preco_centavos: 5000,
    quantidade: -3,
    contada: true,
    antes: 2,
    contagem: -1,
    estoque_minimo: null,
    produto_criado: false,
    peca_criada: false,
    lancamento_id: "l",
  };

  test("pergunta da contagem negativa", () => {
    expect(perguntaDeContagem(efeito)?.texto).toBe("Você tinha 2 Blusa M e vendeu 3. Quantas tem agora?");
  });

  test("avisa o que está acabando só com mínimo definido", () => {
    expect(avisoDeAcabando({ ...efeito, contagem: 1 })).toBeNull();
    expect(avisoDeAcabando({ ...efeito, contagem: 1, estoque_minimo: 2 })).toMatch(/acabando/);
  });

  test("filtros e ordem das peças", () => {
    const lista = [
      produto("Calça", { pecas: [peca({ contagem: 1, estoque_minimo: 2 })] }),
      produto("Blusa", { pecas: [peca({ contagem: -1, conferir: true })] }),
      produto("Saia"),
    ];
    expect(filtrarProdutos(lista).map((p) => p.nome)).toEqual(["Blusa", "Calça", "Saia"]);
    expect(filtrarProdutos(lista, { filtro: "acabando" }).map((p) => p.nome)).toEqual(["Calça"]);
    expect(filtrarProdutos(lista, { filtro: "conferir" }).map((p) => p.nome)).toEqual(["Blusa"]);
    expect(filtrarProdutos(lista, { busca: "calc" }).map((p) => p.nome)).toEqual(["Calça"]);
    expect(situacao(lista[2]).total).toBeNull();
    expect(ordenarPecas([peca({ tamanho: "G" }), peca({ tamanho: "38" }), peca({ tamanho: "P" })]).map((p) => p.tamanho)).toEqual(["P", "G", "38"]);
    expect(pecasVisiveis(produto("X", { pecas: [peca({ tamanho: null }), peca({})] }))).toHaveLength(1);
  });
});

describe("repositório com estoque", () => {
  function montar() {
    const base = new RepositorioMemoria();
    const estoque = new RepositorioEstoqueMemoria(base);
    return { base, estoque, repo: comEstoque(base, estoque) };
  }

  async function blusaContada(m: ReturnType<typeof montar>, quantas: number) {
    const e = await m.estoque.contar({ nome: "Blusa", nome_normalizado: "blusa", tamanho: "M", cor: null }, quantas);
    return e.peca_id;
  }

  const contagem = async (m: ReturnType<typeof montar>) => (await m.estoque.listar())[0].pecas[0].contagem;

  /** A contagem é sempre a soma dos movimentos contados. */
  async function confere(m: ReturnType<typeof montar>, id: string) {
    const soma = (await m.estoque.movimentos([id], 100)).filter((x) => x.contado).reduce((s, x) => s + x.quantidade, 0);
    expect(soma).toBe(await contagem(m));
  }

  const vender = (m: ReturnType<typeof montar>, id: string, quantidade: number) =>
    m.estoque.registrarVendas([{ lancamento: venda(quantidade * 5000), itens: [{ peca_id: id, quantidade, preco_unit_centavos: 5000 }] }]);

  test("anular devolve, restaurar desconta de novo, corrigir ajusta a diferença", async () => {
    const m = montar();
    const id = await blusaContada(m, 10);
    const { criados } = await vender(m, id, 2);
    expect(await contagem(m)).toBe(8);

    await m.repo.anular(criados[0].id);
    expect(await contagem(m)).toBe(10);
    await m.repo.restaurar(criados[0].id);
    expect(await contagem(m)).toBe(8);

    const feito = await m.repo.substituir(criados[0].id, venda(15000));
    expect(feito).not.toBeNull();
    await confere(m, id);
    const [comItens] = await anexarItens(m.estoque, [feito!.criado]);
    expect(comItens.itens).toBe("2 Blusa M");
  });

  test("anular venda anotada antes de contar não inventa peças", async () => {
    const m = montar();
    const { criados } = await m.estoque.registrarVendas([
      { lancamento: venda(5000), itens: [{ nome: "Blusa", nome_normalizado: "blusa", tamanho: "M", cor: null, quantidade: 1, preco_unit_centavos: 5000 }] },
    ]);
    const id = await blusaContada(m, 4);
    await m.repo.anular(criados[0].id);
    expect(await contagem(m)).toBe(4);
    await confere(m, id);
  });

  test("venda que deixa negativo é salva; contar tira o conferir", async () => {
    const m = montar();
    const id = await blusaContada(m, 2);
    await vender(m, id, 3);
    expect((await m.estoque.listar())[0].pecas[0]).toMatchObject({ contagem: -1, conferir: true });
    await m.estoque.contar({ peca_id: id }, 5);
    expect((await m.estoque.listar())[0].pecas[0]).toMatchObject({ contagem: 5, conferir: false });
    await confere(m, id);
  });

  test("o total do produto vem pronto do repositório", async () => {
    const m = montar();
    await blusaContada(m, 3);
    await m.estoque.contar({ nome: "Blusa", nome_normalizado: "blusa", tamanho: "G", cor: null }, 4);
    await m.estoque.criarPeca({ nome: "Saia", nome_normalizado: "saia", tamanho: null, cor: null });
    const totais = Object.fromEntries((await m.estoque.listar()).map((p) => [p.nome, situacao(p).total]));
    expect(totais).toEqual({ Blusa: 7, Saia: null });
  });

  test("no Supabase, produtos e itens são lidos por funções do banco, sem somar linhas no app", async () => {
    const rpc = vi.fn(async () => ({ data: [], error: null }));
    const repo = criarRepositorioEstoqueSupabase({ rpc } as unknown as SupabaseClient, "u1");
    await repo.listar();
    await repo.itensDe(["l1", "l2"]);
    await repo.itensDe([]);
    expect(rpc.mock.calls).toEqual([
      ["estoque_produtos", {}],
      ["estoque_itens_de", { p_lancamentos: ["l1", "l2"] }],
    ]);
  });

  test("ligar duas vezes o mesmo item baixa o estoque uma vez só", async () => {
    const m = montar();
    const id = await blusaContada(m, 10);
    const [solta] = await m.base.inserir([venda(5000)]);
    const item = { peca_id: id, quantidade: 2, preco_unit_centavos: 2500 };
    const duas = await Promise.all([m.estoque.vincularItens(solta.id, [item]), m.estoque.vincularItens(solta.id, [item])]);
    expect(duas.map((r) => r!.efeitos.length).sort()).toEqual([0, 1]);
    expect(await contagem(m)).toBe(8);
    expect(await m.estoque.itensDe([solta.id])).toMatchObject([{ quantidade: 2 }]);
    await confere(m, id);
  });

  test("a mesma peça duas vezes na venda vira um item com a soma", async () => {
    const m = montar();
    const id = await blusaContada(m, 10);
    const { criados } = await m.estoque.registrarVendas([
      {
        lancamento: venda(10000),
        itens: [
          { peca_id: id, quantidade: 1, preco_unit_centavos: 4000 },
          { peca_id: id, quantidade: 2, preco_unit_centavos: 3000 },
        ],
      },
    ]);
    expect(await m.estoque.itensDe([criados[0].id])).toMatchObject([{ quantidade: 3, preco_unit_centavos: 3333 }]);
    expect(await contagem(m)).toBe(7);
    await m.repo.anular(criados[0].id);
    expect(await contagem(m)).toBe(10);
    await confere(m, id);
  });

  test("nome repetido entre ativos é recusado", async () => {
    const m = montar();
    await blusaContada(m, 1);
    const outra = await m.estoque.criarPeca({ nome: "Saia", nome_normalizado: "saia", tamanho: null, cor: null });
    await expect(m.estoque.atualizarProduto(outra.produto_id, { nome: "Blusa", nome_normalizado: "blusa" })).rejects.toBeInstanceOf(ErroNomeRepetido);
  });
});
