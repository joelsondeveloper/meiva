import { beforeEach, describe, expect, test, vi } from "vitest";
import { executarFerramenta } from "@/lib/agente/ferramentas";
import { RepositorioMemoria } from "@/lib/agente/repositorio-memoria";
import { escreveuComSucesso } from "@/lib/agente/confianca";
import { comEstoque } from "@/lib/estoque/com-estoque";
import {
  atencaoDoProduto,
  detalhesDoProduto,
  semHistorico,
  variacoesDoProduto,
} from "@/lib/estoque/consultas";
import { nomeDeProduto, normalizarProduto, trocarNomeNaDescricao } from "@/lib/estoque/normalizacao";
import { RepositorioEstoqueMemoria } from "@/lib/estoque/repositorio-memoria";
import { ErroNomeRepetido, type ProdutoComPecas } from "@/lib/estoque/tipos";
import { RepositorioHabilidadesMemoria } from "@/lib/habilidades/repositorio-memoria";
import { criarServicoHabilidades } from "@/lib/habilidades/servico";
import { hojeBR } from "@/lib/datas";

/**
 * BUG 3: nome errado vira produto novo. Caso real: "vendi 1 x burguer por 25"
 * criou "burguer"; "o nome do produto é x burguer" refez a venda e criou "X burguer",
 * deixando "burguer" órfão; depois de trocar para "Burguer com bacon", a descrição
 * continuou "Venda de burguer". As ferramentas rodam de verdade, em memória.
 */

const HOJE = hojeBR();
let base: RepositorioMemoria;
let estoque: RepositorioEstoqueMemoria;
let ctx: Parameters<typeof executarFerramenta>[2];

beforeEach(async () => {
  base = new RepositorioMemoria();
  estoque = new RepositorioEstoqueMemoria(base);
  const habilidades = new RepositorioHabilidadesMemoria("u1");
  const servico = criarServicoHabilidades(habilidades);
  await habilidades.salvarPerfil({ boas_vindas_concluida_em: "2026-03-01T12:00:00.000Z" });
  await servico.ligar("produtos", "pedido");
  await servico.ligar("estoque", "pedido");
  ctx = { repo: comEstoque(base, estoque), hoje: HOJE, habilidades: { servico, resposta: { sugeriu: false } }, estoque };
  vi.spyOn(console, "error").mockImplementation(() => {});
});

const rodar = async (nome: string, args: unknown) => (await executarFerramenta(nome, JSON.stringify(args), ctx)).resultado as Record<string, unknown>;
const vender = (descricao: string, itens: unknown[], valor?: number) =>
  rodar("registrar_lancamentos", { lancamentos: [{ natureza: "venda", descricao, forma_pagamento: "pix", data: HOJE, ...(valor ? { valor_centavos: valor } : {}), itens }] });
const ativos = async () => (await estoque.listar()).filter((p) => !p.arquivado_em);
const descricoes = () => base.todos().filter((l) => !l.anulado_em).map((l) => l.descricao);

describe("lanches com x são nome de produto", () => {
  test.each([
    ["x burguer", "X burguer"],
    ["X-burguer", "X-burguer"],
    ["x-burguer", "X-burguer"],
    ["X-salada", "X-salada"],
    ["X-tudo", "X-tudo"],
    ["x-bacon", "X-bacon"],
    ["X-burguers", "X-burguer"],
  ])("'%s' é o produto '%s'", (dito, nome) => {
    expect(nomeDeProduto(dito)).toBe(nome);
  });

  test("'x burguer' e 'X-burguer' são o MESMO produto (mesma chave)", () => {
    expect(normalizarProduto("x burguer")).toBe(normalizarProduto("X-burguer"));
    expect(normalizarProduto("x-salada")).toBe("x salada");
    expect(normalizarProduto("burguer")).not.toBe(normalizarProduto("x burguer"));
    expect(normalizarProduto("X-tudo")).not.toBe(normalizarProduto("X-bacon"));
  });

  test.each([
    ["2x burguer", "Burguer"],
    ["3x blusa", "Blusa"],
    ["2 x-salada", "X-salada"],
    ["2 x burguer", "X burguer"],
    ["blusa", "Blusa"],
  ])("'%s' tira a quantidade do nome: '%s'", (dito, nome) => {
    expect(nomeDeProduto(dito)).toBe(nome);
  });

  test("venda de 2 x-salada e depois 1 x salada: um produto só, 3 unidades", async () => {
    await vender("2 x-salada", [{ produto: "2 x-salada", quantidade: 2 }], 3000);
    await vender("1 x salada", [{ produto: "x salada", quantidade: 1 }], 1500);
    expect((await ativos()).map((p) => p.nome)).toEqual(["X-salada"]);
    expect((await ativos())[0].vendido_mes).toBe(3);
  });

  test("'2x burguer' (vezes) vende 2 unidades de Burguer, não de '2x burguer'", async () => {
    await vender("2 burguers", [{ produto: "2x burguer", quantidade: 2 }], 5000);
    expect((await ativos()).map((p) => p.nome)).toEqual(["Burguer"]);
  });
});

describe("trocarNomeNaDescricao", () => {
  test("troca a palavra inteira, sem diferenciar maiúscula", () => {
    expect(trocarNomeNaDescricao("Venda de burguer", "Burguer", "X burguer")).toBe("Venda de X burguer");
    expect(trocarNomeNaDescricao("1 BURGUER no pix", "Burguer", "Burguer com bacon")).toBe("1 Burguer com bacon no pix");
  });
  test("não mexe na descrição que não veio do nome antigo, nem no meio de outra palavra", () => {
    expect(trocarNomeNaDescricao("Lanche do João", "Burguer", "X burguer")).toBe("Lanche do João");
    expect(trocarNomeNaDescricao("3 blusas", "Blusa", "Blusa canelada")).toBe("3 blusas");
  });
  test("caracteres especiais no nome não quebram", () => {
    expect(trocarNomeNaDescricao("Venda de a+b", "a+b", "c$1")).toBe("Venda de c$1");
  });
});

describe("caso real: x burguer", () => {
  test("lido como multiplicação (criou 'burguer'): renomear corrige o produto e a descrição, sem produto órfão", async () => {
    await vender("Venda de burguer", [{ produto: "burguer", quantidade: 1 }], 2500);
    const vendaId = base.todos()[0].id;

    // "o nome do produto é x burguer"
    const r = await rodar("atualizar_produto", { produto: "burguer", novo_nome: "x burguer" });
    expect(r).toMatchObject({ renomeado: { de: "Burguer", para: "X burguer", descricoes: 1 } });
    expect(escreveuComSucesso("atualizar_produto", r)).toBe(true);

    expect((await ativos()).map((p) => p.nome)).toEqual(["X burguer"]);
    expect((await estoque.listar())).toHaveLength(1); // nenhum órfão
    expect(descricoes()).toEqual(["Venda de X burguer"]);
    expect(base.todos().map((l) => l.id)).toEqual([vendaId]); // a venda não foi refeita

    // "troca para Burguer com bacon": a descrição acompanha de novo
    await rodar("atualizar_produto", { produto: "x burguer", novo_nome: "Burguer com bacon" });
    expect((await ativos()).map((p) => p.nome)).toEqual(["Burguer com bacon"]);
    expect(descricoes()).toEqual(["Venda de Burguer com bacon"]);
    expect(base.todos()).toHaveLength(1);
  });

  test("lido certo desde o começo: 'vendi 1 x burguer por 25' cria 'X burguer'", async () => {
    await vender("Venda de x burguer", [{ produto: "x burguer", quantidade: 1 }], 2500);
    expect((await ativos()).map((p) => p.nome)).toEqual(["X burguer"]);
  });

  test("produto COM histórico: pergunta antes, nada muda; com a resposta 'em todas', renomeia tudo", async () => {
    await vender("Venda de burguer", [{ produto: "burguer", quantidade: 1 }], 2500);
    await vender("2 burguer", [{ produto: "burguer", quantidade: 2 }], 5000);

    const p = await rodar("atualizar_produto", { produto: "burguer", novo_nome: "X burguer" });
    expect(p.pergunte).toBe("Mudar o nome de 'Burguer' para 'X burguer' em todas as vendas, ou é outro produto?");
    expect(escreveuComSucesso("atualizar_produto", p)).toBe(false); // pergunta não conta como gravação
    expect((await ativos()).map((x) => x.nome)).toEqual(["Burguer"]);
    expect(descricoes()).toEqual(["Venda de burguer", "2 burguer"]);

    const r = await rodar("atualizar_produto", { produto: "burguer", novo_nome: "X burguer", em_todas_as_vendas: true });
    expect(r).toMatchObject({ renomeado: { para: "X burguer", descricoes: 2 } });
    expect(descricoes()).toEqual(["Venda de X burguer", "2 X burguer"]);
  });

  test("produto com contagem ou chegada também pergunta", async () => {
    await vender("Venda de burguer", [{ produto: "burguer", quantidade: 1 }], 2500);
    await rodar("informar_contagem", { itens: [{ produto: "burguer", quantidade: 9 }] });
    const p = await rodar("atualizar_produto", { produto: "burguer", novo_nome: "X burguer" });
    expect(p.pergunte).toMatch(/Mudar o nome de 'Burguer' para 'X burguer'/);
  });

  test("só mudar maiúscula ou hífen do mesmo nome renomeia sem pergunta", async () => {
    await vender("Venda de x burguer", [{ produto: "x burguer", quantidade: 1 }], 2500);
    await vender("outro x burguer", [{ produto: "x burguer", quantidade: 1 }], 2500);
    const r = await rodar("atualizar_produto", { produto: "x burguer", novo_nome: "X-burguer" });
    expect(r.pergunte).toBeUndefined(); // mesma chave: não é outro nome, só a forma de escrever
    expect((await ativos()).map((p) => p.nome)).toEqual(["X-burguer"]);
  });
});

describe("renomear para um nome que já existe", () => {
  async function doisProdutos() {
    await vender("Venda de burguer", [{ produto: "burguer", quantidade: 1 }], 2500);
    await vender("Venda de x burguer", [{ produto: "x burguer", quantidade: 1, e_produto_novo: true }], 3000);
  }

  test("pergunta 'Já existe 'X burguer'. Juntar os dois?' e não muda nada", async () => {
    await doisProdutos();
    const r = await rodar("atualizar_produto", { produto: "burguer", novo_nome: "X burguer" });
    expect(r.pergunte).toBe("Já existe 'X burguer'. Juntar os dois?");
    expect(r.erro).toBeUndefined();
    expect((await ativos()).map((p) => p.nome).sort()).toEqual(["Burguer", "X burguer"]);
  });

  test("o índice do banco (nome repetido) também vira a pergunta, nunca 'Falha interna'", async () => {
    await doisProdutos();
    const listar = estoque.listar.bind(estoque);
    // A lista que a ferramenta lê ainda não mostra o duplicado; o banco acusa na hora de gravar.
    const semDuplicado = async () => (await listar()).filter((p) => p.nome !== "X burguer");
    const spyListar = vi.spyOn(estoque, "listar").mockImplementationOnce(semDuplicado).mockImplementation(listar);
    vi.spyOn(estoque, "renomearProduto").mockRejectedValueOnce(new ErroNomeRepetido());
    const r = await rodar("atualizar_produto", { produto: "burguer", novo_nome: "X burguer", em_todas_as_vendas: true });
    expect(spyListar).toHaveBeenCalled();
    expect(r.pergunte).toBe("Já existe 'X burguer'. Juntar os dois?");
  });

  test("qualquer outra ferramenta que esbarre em nome repetido responde em português, não 'Falha interna'", async () => {
    vi.spyOn(estoque, "registrarVendas").mockRejectedValueOnce(new ErroNomeRepetido());
    const r = await vender("Venda de burguer", [{ produto: "burguer", quantidade: 1 }], 2500);
    expect(r.erro).toBe("Já existe um produto com esse nome. Nada foi alterado.");
    expect(String(r.instrucao)).toMatch(/Juntar os dois/);
  });

  test("juntar pede confirmação antes", async () => {
    await doisProdutos();
    const r = await rodar("juntar_produtos", { produto: "burguer", com: "x burguer", confirmado: false });
    expect(r.pergunte).toMatch(/^Juntar 'Burguer' em 'X burguer'\?/);
    expect(escreveuComSucesso("juntar_produtos", r)).toBe(false);
    expect((await ativos())).toHaveLength(2);
  });

  test("juntar move peças, itens e descrições para o que fica e arquiva o outro", async () => {
    await doisProdutos();
    const r = await rodar("juntar_produtos", { produto: "burguer", com: "x burguer", confirmado: true });
    expect(r).toMatchObject({ juntados: true, saiu: "Burguer", ficou: "X burguer", vendas_acertadas: 1, pecas_juntadas: 1 });
    expect(escreveuComSucesso("juntar_produtos", r)).toBe(true);

    const lista = await estoque.listar();
    expect(lista.find((p) => p.nome === "Burguer")?.arquivado_em).not.toBeNull();
    const fica = lista.find((p) => p.nome === "X burguer")!;
    expect(fica.arquivado_em).toBeNull();
    expect(fica.pecas).toHaveLength(1);
    expect(fica.vendido_mes).toBe(2); // as duas vendas
    expect(descricoes().sort()).toEqual(["Venda de X burguer", "Venda de x burguer"]); // a que já era do X burguer não é mexida
    // As duas vendas ficaram ligadas ao produto que ficou.
    const itens = await estoque.itensDe(base.todos().map((l) => l.id));
    expect(itens.map((i) => i.produto_nome)).toEqual(["X burguer", "X burguer"]);
  });

  test("juntar soma a contagem das peças iguais e leva as que só existem no outro; sem perder movimento", async () => {
    await rodar("informar_contagem", { itens: [{ produto: "burguer", tamanho: "M", quantidade: 4 }, { produto: "burguer", tamanho: "G", quantidade: 3 }] });
    await rodar("informar_contagem", { itens: [{ produto: "x burguer", tamanho: "M", quantidade: 5, e_produto_novo: true }] });
    await vender("Venda de burguer", [{ produto: "burguer", tamanho: "M", quantidade: 1, preco_unit_centavos: 2500 }]);

    await rodar("juntar_produtos", { produto: "burguer", com: "x burguer", confirmado: true });
    const fica = (await estoque.listar()).find((p) => p.nome === "X burguer")!;
    const M = fica.pecas.find((x) => x.tamanho === "M")!;
    const G = fica.pecas.find((x) => x.tamanho === "G")!;
    expect(M.contagem).toBe(8); // 4 - 1 vendida + 5
    expect(G.contagem).toBe(3);
    expect(fica.total).toBe(11);

    // A prova de sempre: contagem = soma dos movimentos contados, e nenhum movimento ficou órfão.
    const movimentos = await estoque.movimentos(fica.pecas.map((x) => x.id), 100);
    for (const peca of fica.pecas) {
      expect(movimentos.filter((m) => m.peca_id === peca.id && m.contado).reduce((s, m) => s + m.quantidade, 0)).toBe(peca.contagem);
    }
  });

  test("a mesma venda com as duas peças vira uma linha só (soma)", async () => {
    await vender("combo", [{ produto: "burguer", quantidade: 1, preco_unit_centavos: 2000 }, { produto: "x burguer", quantidade: 2, preco_unit_centavos: 3000, e_produto_novo: true }]);
    await rodar("juntar_produtos", { produto: "burguer", com: "x burguer", confirmado: true });
    const itens = await estoque.itensDe([base.todos()[0].id]);
    expect(itens).toHaveLength(1);
    expect(itens[0]).toMatchObject({ produto_nome: "X burguer", quantidade: 3, preco_unit_centavos: 2667 });
  });

  test("juntar fecha as perguntas abertas do produto que saiu", async () => {
    await doisProdutos();
    await rodar("juntar_produtos", { produto: "burguer", com: "x burguer", confirmado: true });
    expect(await estoque.pendenciasAbertas()).toEqual([]);
  });

  test("juntar um produto nele mesmo ou com nome que não existe: erro claro", async () => {
    await doisProdutos();
    expect((await rodar("juntar_produtos", { produto: "burguer", com: "burguer", confirmado: true })).erro).toMatch(/mesmo produto/);
    expect((await rodar("juntar_produtos", { produto: "burguer", com: "pizza", confirmado: true })).erro).toMatch(/Não há produto/);
  });
});

describe("trocar o produto da venda ('era outro produto')", () => {
  test("a descrição acompanha e o produto antigo, sem nenhuma venda, é arquivado e avisado", async () => {
    await vender("Venda de burguer", [{ produto: "burguer", quantidade: 1 }], 2500);
    const venda = base.todos()[0];
    const r = await rodar("vincular_produto", {
      lancamento_id: venda.id,
      trocar_de: "burguer",
      itens: [{ produto: "x burguer", quantidade: 1, e_produto_novo: true }],
    });
    expect(r).toMatchObject({ trocado: true, produto_arquivado: "Burguer", descricao_nova: "Venda de X burguer" });
    expect(String(r.instrucao_arquivo)).toMatch(/tirou 'Burguer' da lista/);
    expect((await ativos()).map((p) => p.nome)).toEqual(["X burguer"]);
    expect(descricoes()).toEqual(["Venda de X burguer"]);
  });

  test("produto antigo que ainda tem outra venda NÃO é arquivado", async () => {
    await vender("Venda de burguer", [{ produto: "burguer", quantidade: 1 }], 2500);
    await vender("mais um burguer", [{ produto: "burguer", quantidade: 1 }], 2500);
    const r = await rodar("vincular_produto", {
      lancamento_id: base.todos()[0].id,
      trocar_de: "burguer",
      itens: [{ produto: "x burguer", quantidade: 1, e_produto_novo: true }],
    });
    expect(r.produto_arquivado).toBeUndefined();
    expect((await ativos()).map((p) => p.nome).sort()).toEqual(["Burguer", "X burguer"]);
  });

  test("produto antigo com contagem ou chegada NÃO é arquivado", async () => {
    await rodar("informar_contagem", { itens: [{ produto: "burguer", quantidade: 6 }] });
    await vender("Venda de burguer", [{ produto: "burguer", quantidade: 1 }], 2500);
    const r = await rodar("vincular_produto", {
      lancamento_id: base.todos()[0].id,
      trocar_de: "burguer",
      itens: [{ produto: "x burguer", quantidade: 1, e_produto_novo: true }],
    });
    expect(r.produto_arquivado).toBeUndefined();
  });

  test("descrição que não veio do nome antigo fica como está", async () => {
    await vender("lanche do João", [{ produto: "burguer", quantidade: 1 }], 2500);
    await rodar("vincular_produto", {
      lancamento_id: base.todos()[0].id,
      trocar_de: "burguer",
      itens: [{ produto: "x burguer", quantidade: 1, e_produto_novo: true }],
    });
    expect(descricoes()).toEqual(["lanche do João"]);
  });
});

describe("semHistorico", () => {
  const produto = (extra: Partial<ProdutoComPecas> = {}): ProdutoComPecas => ({
    id: "p",
    nome: "Burguer",
    nome_normalizado: "burguer",
    preco_centavos: 2500,
    custo_centavos: null,
    arquivado_em: null,
    criado_em: "2026-12-01T12:00:00.000Z",
    total: null,
    pecas: [{ id: "x", produto_id: "p", tamanho: null, cor: null, preco_centavos: null, contagem: null, estoque_minimo: null, conferir: false }],
    ...extra,
  });
  const uso = (extra = {}) => ({ vendas_ativas: 1, primeira_venda_em: "2026-12-01T12:00:10.000Z", movimentos_proprios: 0, ...extra });

  test("nasceu na venda, sem mais nada: sem histórico", () => {
    expect(semHistorico(produto(), uso())).toBe(true);
    expect(semHistorico(produto(), uso({ vendas_ativas: 0, primeira_venda_em: null }))).toBe(true);
  });
  test("outra venda, movimento, contagem ou produto antigo: com histórico", () => {
    expect(semHistorico(produto(), uso({ vendas_ativas: 2 }))).toBe(false);
    expect(semHistorico(produto(), uso({ movimentos_proprios: 1 }))).toBe(false);
    expect(semHistorico(produto({ pecas: [{ ...produto().pecas[0], contagem: 3 }] }), uso())).toBe(false);
    expect(semHistorico(produto(), uso({ primeira_venda_em: "2026-12-05T12:00:00.000Z" }))).toBe(false);
  });
});

describe("vendas do mês (somadas no repositório, não no código da tela)", () => {
  test("conta só vendas válidas deste mês", async () => {
    const mesPassado = new Date(`${HOJE}T12:00:00Z`);
    mesPassado.setUTCMonth(mesPassado.getUTCMonth() - 2);
    await vender("3 camisetas", [{ produto: "camiseta", quantidade: 3 }], 9000);
    await rodar("registrar_lancamentos", {
      lancamentos: [{ natureza: "venda", descricao: "velha", forma_pagamento: "pix", data: mesPassado.toISOString().slice(0, 10), valor_centavos: 5000, itens: [{ produto: "camiseta", quantidade: 5 }] }],
    });
    await vender("anulada", [{ produto: "camiseta", quantidade: 7 }], 7000);
    await rodar("desfazer_lancamento", { id: base.todos().at(-1)!.id });

    expect((await estoque.listar())[0].vendido_mes).toBe(3);
  });
});

describe("a linha de cada produto na lista", () => {
  const peca = (id: string, tamanho: string | null, cor: string | null, contagem: number | null, extra = {}) => ({
    id, produto_id: "p", tamanho, cor, preco_centavos: null, contagem, estoque_minimo: null, conferir: false, ...extra,
  });
  const produto = (pecas: ProdutoComPecas["pecas"], extra: Partial<ProdutoComPecas> = {}): ProdutoComPecas => ({
    id: "p", nome: "Blusa", nome_normalizado: "blusa", preco_centavos: 5000, custo_centavos: null, arquivado_em: null,
    criado_em: "2026-12-01T12:00:00.000Z", total: null, vendido_mes: 4, pecas, ...extra,
  });

  test("segunda linha: tamanhos e depois cores", () => {
    const p = produto([peca("1", "G", "preta", 1), peca("2", "P", "azul", 1), peca("3", "M", "azul", 1)]);
    expect(variacoesDoProduto(p)).toBe("P · M · G · azul, preta");
    expect(variacoesDoProduto(produto([peca("1", null, null, null)]))).toBeNull();
    expect(variacoesDoProduto(produto([peca("1", null, "azul", null)]))).toBe("azul");
  });

  test("terceira linha com Estoque: total, atenção por extenso e vendas do mês", () => {
    const p = produto([peca("1", "M", null, 2, { estoque_minimo: 3 }), peca("2", "G", null, 6, { conferir: true })], { total: 8 });
    expect(atencaoDoProduto(p)).toEqual(["M: 2 (acabando)", "Conferir contagem"]);
    expect(detalhesDoProduto(p, true)).toEqual(["Tem 8 peças", "M: 2 (acabando)", "Conferir contagem", "vendeu 4 este mês"]);
  });

  test("com Estoque, sem contagem ainda", () => {
    expect(detalhesDoProduto(produto([peca("1", null, null, null)]), true)).toEqual(["Ainda não conto as peças", "vendeu 4 este mês"]);
  });

  test("sem Estoque: só 'vendeu N este mês'", () => {
    const p = produto([peca("1", "M", null, 2, { estoque_minimo: 3 })], { total: 2 });
    expect(detalhesDoProduto(p, false)).toEqual(["vendeu 4 este mês"]);
    expect(detalhesDoProduto(produto([], { vendido_mes: 0 }), false)).toEqual(["não vendeu este mês"]);
    expect(detalhesDoProduto(produto([], { vendido_mes: 1 }), false)).toEqual(["vendeu 1 este mês"]);
  });

  test("banco sem a migração (sem vendido_mes): a linha não inventa número", () => {
    const p = produto([], { vendido_mes: undefined, total: 3 });
    expect(detalhesDoProduto(p, false)).toEqual([]);
    expect(detalhesDoProduto(p, true)).toEqual(["Tem 3 peças"]);
  });
});
