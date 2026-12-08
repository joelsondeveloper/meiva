import { beforeEach, describe, expect, test, vi } from "vitest";
import type OpenAI from "openai";
import { agente } from "@/lib/agente/agente";
import { executarFerramenta } from "@/lib/agente/ferramentas";
import { funcoesDeProdutos, retornoDaVenda } from "@/lib/agente/ferramentas-estoque";
import { type AcaoPendencia, DESFECHO_EXPIRADA, responderPendencia } from "@/lib/estoque/pendencias";
import { VALIDADE_PENDENCIA_MS } from "@/lib/estoque/tipos";
import { RepositorioMemoria } from "@/lib/agente/repositorio-memoria";
import { comEstoque } from "@/lib/estoque/com-estoque";
import { RepositorioEstoqueMemoria } from "@/lib/estoque/repositorio-memoria";
import { RepositorioHabilidadesMemoria } from "@/lib/habilidades/repositorio-memoria";
import { criarServicoHabilidades } from "@/lib/habilidades/servico";

/**
 * Frases do dia a dia. A IA é falsa: cada teste diz qual ferramenta ela chama
 * para a frase, e confere o que acontece no caixa, nas peças e na tela.
 */

const HOJE = "2026-03-10";
type Resposta = OpenAI.Chat.ChatCompletion;

const chamar = (nome: string, args: unknown) =>
  ({
    choices: [
      {
        message: {
          role: "assistant",
          content: null,
          tool_calls: [{ id: "c1", type: "function", function: { name: nome, arguments: JSON.stringify(args) } }],
        },
        finish_reason: "tool_calls",
      },
    ],
  }) as unknown as Resposta;
const texto = (t: string) => ({ choices: [{ message: { role: "assistant", content: t }, finish_reason: "stop" }] }) as unknown as Resposta;

let base: RepositorioMemoria;
let estoque: RepositorioEstoqueMemoria;
let servico: ReturnType<typeof criarServicoHabilidades>;
const repo = () => comEstoque(base, estoque);

beforeEach(async () => {
  base = new RepositorioMemoria();
  estoque = new RepositorioEstoqueMemoria(base);
  const habilidades = new RepositorioHabilidadesMemoria("u1");
  servico = criarServicoHabilidades(habilidades, { agora: () => new Date("2026-03-10T18:00:00.000Z") });
  await habilidades.salvarPerfil({ boas_vindas_concluida_em: "2026-03-01T12:00:00.000Z" });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

async function falar(frase: string, ferramenta: string, args: unknown) {
  const respostas = [chamar(ferramenta, args), texto("Anotado.")];
  const create = vi.fn(async () => respostas.shift()!);
  const saida = await agente({
    mensagens: [{ role: "user", content: frase }],
    dataReferencia: HOJE,
    model: "teste/modelo",
    repositorio: repo(),
    estoque,
    habilidades: servico,
    client: { chat: { completions: { create } } } as unknown as Pick<OpenAI, "chat">,
  });
  return { saida, resultado: saida.chamadas[0].resultado as Record<string, unknown> };
}

const venda = (itens: unknown[], extra: Record<string, unknown> = {}) => ({
  lancamentos: [{ natureza: "venda", descricao: "venda", forma_pagamento: "pix", data: HOJE, itens, ...extra }],
});
const blusasM = (quantidade: number, preco?: number) => ({
  produto: "blusa",
  tamanho: "M",
  quantidade,
  ...(preco ? { preco_unit_centavos: preco } : {}),
});
const ecos = (s: Awaited<ReturnType<typeof falar>>) => s.saida.estoque?.ecos.map((e) => e.texto.replace(/\s/g, " ")) ?? [];
const pecaDe = async (nome: string) => (await estoque.listar()).find((p) => p.nome === nome)!.pecas[0];

describe("com Produtos e preços e Estoque", () => {
  beforeEach(async () => {
    await servico.ligar("estoque", "pedido");
  });

  test("'vendi 2 blusas M a 50 no pix': cria o produto e ecoa 'Produto novo'", async () => {
    const r = await falar("vendi 2 blusas M a 50 no pix", "registrar_lancamentos", venda([blusasM(2, 5000)]));
    expect(r.saida.lancamentosCriados).toMatchObject([{ valor_centavos: 10000 }]);
    expect(ecos(r)).toContain("Produto novo: Blusa M, R$ 50,00");
    expect(await pecaDe("Blusa")).toMatchObject({ tamanho: "M", contagem: null });
  });

  test("'vendi 2 blusas' usa o preço guardado e baixa a contagem", async () => {
    await falar("tenho 10 blusas M", "informar_contagem", { itens: [blusasM(10)] });
    await falar("vendi 1 blusa M a 50", "registrar_lancamentos", venda([blusasM(1, 5000)]));
    const r = await falar("vendi 2 blusas M", "registrar_lancamentos", venda([blusasM(2)]));
    expect(r.saida.lancamentosCriados).toMatchObject([{ valor_centavos: 10000 }]);
    expect(ecos(r)).toContain("Tirei 2 Blusa M, ficam 7");
  });

  test("'vendi 1 blusinha a 45': anota a venda e pergunta se é o mesmo produto", async () => {
    await falar("vendi 1 blusa a 50", "registrar_lancamentos", venda([{ produto: "blusa", quantidade: 1, preco_unit_centavos: 5000 }]));
    const r = await falar(
      "vendi 1 blusinha a 45",
      "registrar_lancamentos",
      venda([{ produto: "blusinha", quantidade: 1, preco_unit_centavos: 4500 }]),
    );
    expect(r.saida.lancamentosCriados).toHaveLength(1);
    expect(r.saida.estoque?.perguntas).toMatchObject([{ tipo: "parecido", falado: "Blusinha", candidato: { nome: "Blusa" } }]);
    expect(await estoque.listar()).toHaveLength(1);
  });

  test("'chegaram 10 calças 38': entrada, sem dinheiro, e pergunta o que falta", async () => {
    await falar("tenho 2 calças 38", "informar_contagem", { itens: [{ produto: "calça", tamanho: "38", quantidade: 2 }] });
    const r = await falar("chegaram 10 calças 38", "registrar_entrada_estoque", {
      itens: [{ produto: "calças", tamanho: "38", quantidade: 10 }],
      data: HOJE,
    });
    expect(ecos(r)).toContain("Coloquei 10 Calça 38, ficam 12");
    expect(r.saida.lancamentosCriados).toHaveLength(0);
    expect(String(r.resultado.instrucao)).toMatch(/quanto pagou/);
  });

  test("entrada com valor pago vira saída no caixa", async () => {
    const r = await falar("comprei 10 blusas M por 200", "registrar_entrada_estoque", {
      itens: [blusasM(10)],
      valor_pago_centavos: 20000,
      data: HOJE,
    });
    expect(r.saida.lancamentosCriados).toMatchObject([{ tipo: "saida", valor_centavos: 20000 }]);
    expect((await pecaDe("Blusa")).contagem).toBeNull();
  });

  test("'quantas calças eu tenho?' responde por tamanho", async () => {
    await falar("tenho 4 calças 38", "informar_contagem", { itens: [{ produto: "calça", tamanho: "38", quantidade: 4 }] });
    const r = await falar("quantas calças eu tenho?", "consultar_estoque", { produto: "calças" });
    expect(r.resultado).toMatchObject({ produtos: [{ nome: "Calça", pecas: [{ tamanho_cor: "38", quantidade: 4 }] }] });
  });

  test("venda que deixa negativo é salva e pergunta com botões", async () => {
    await falar("tenho 2 blusas M", "informar_contagem", { itens: [blusasM(2)] });
    const r = await falar("vendi 3 blusas M a 50", "registrar_lancamentos", venda([blusasM(3, 5000)]));
    expect(r.saida.lancamentosCriados).toHaveLength(1);
    expect(r.saida.estoque?.perguntas).toMatchObject([
      { tipo: "contagem", texto: "Você tinha 2 Blusa M e vendeu 3. Quantas tem agora?", resposta: null },
    ]);
    expect(await pecaDe("Blusa")).toMatchObject({ contagem: -1, conferir: true });
  });

  test("anular a venda devolve as peças", async () => {
    await falar("tenho 8 blusas M", "informar_contagem", { itens: [blusasM(8)] });
    const feita = await falar("vendi 2 blusas M a 50", "registrar_lancamentos", venda([blusasM(2, 5000)]));
    const r = await falar("anula essa venda", "desfazer_lancamento", { id: feita.saida.lancamentosCriados[0].id });
    expect(ecos(r)).toContain("Devolvi 2 Blusa M, ficam 8");
    expect((await pecaDe("Blusa")).contagem).toBe(8);
  });
});

describe("funções desligadas", () => {
  test("sem Produtos e preços, a venda é como antes: sem itens", async () => {
    const r = await falar("vendi 2 blusas a 50", "registrar_lancamentos", venda([blusasM(2, 5000)], { valor_centavos: 10000 }));
    expect(r.saida.lancamentosCriados).toHaveLength(1);
    expect(await estoque.listar()).toHaveLength(0);
  });

  test("com Produtos sem Estoque, não conta peças", async () => {
    await servico.ligar("produtos", "pedido");
    const { resultado } = await executarFerramenta("informar_contagem", JSON.stringify({ itens: [blusasM(3)] }), {
      repo: repo(),
      estoque,
      hoje: HOJE,
      habilidades: { servico, resposta: { sugeriu: false } },
    });
    expect(resultado).toMatchObject({ erro: expect.stringMatching(/Estoque está desligada/) });
  });
});

describe("Estoque depende de Produtos e preços", () => {
  test("pedir o Estoque liga os dois", async () => {
    expect(await servico.ligar("estoque", "pedido")).toEqual({ jaEstava: false, junto: ["produtos"] });
    expect(await servico.ligada("produtos")).toBe(true);
  });

  test("desligar Produtos desliga os dois, e o cartão explica", async () => {
    await servico.ligar("estoque", "pedido");
    const v = await servico.visao();
    expect(v.habilidades.find((h) => h.id === "produtos")?.desligaJunto).toEqual(["Estoque"]);
    expect(v.habilidades.find((h) => h.id === "estoque")?.precisa).toBe("precisa de Produtos e preços");
    expect(await servico.itensDoCartao()).toContainEqual(expect.objectContaining({ id: "estoque", precisa: "precisa de Produtos e preços" }));
    await servico.desligar("produtos");
    expect(await servico.ligada("estoque")).toBe(false);
  });

  test("não sugere Estoque antes de Produtos", async () => {
    expect(await servico.sugerir("estoque", "perguntou quantas peças tem", false)).toMatchObject({ ok: false });
    await servico.ligar("produtos", "pedido");
    expect(await servico.sugerir("estoque", "perguntou quantas peças tem", false)).toMatchObject({ ok: true });
  });
});

describe("perguntas na tela são pendências do servidor", () => {
  beforeEach(async () => {
    await servico.ligar("estoque", "pedido");
  });

  const blusas = (quantidade: number, preco?: number) => ({
    produto: "blusa",
    quantidade,
    ...(preco ? { preco_unit_centavos: preco } : {}),
  });
  const contexto = () => ({ repo: repo(), estoque, hoje: HOJE, habilidades: { servico, resposta: { sugeriu: false } } });
  const itensDe = async (id: string) => (await estoque.itensDe([id])).map((i) => `${i.quantidade} ${i.produto_nome}`).sort();
  const precoDe = async (nome: string) => (await estoque.listar()).find((p) => p.nome === nome)!.preco_centavos;
  const limpo = (t: string | null | undefined) => t?.replace(/\s/g, " ");

  /** O mesmo caminho do botão no chat. */
  async function tocar(id: string, acao: AcaoPendencia) {
    const f = (await funcoesDeProdutos(contexto()))!;
    return responderPendencia(
      {
        repo: repo(),
        estoque,
        contando: f.contando,
        produtos: f.produtos,
        retorno: async (efeitos) => (await retornoDaVenda(efeitos, [], f)).estoque,
      },
      id,
      { acao },
      "botao",
    );
  }

  /** Blusa guardada a 25 (10 contadas) e uma venda de 3 a 50, com o cartão "Atualizar?". */
  async function vendaComPrecoDiferente() {
    await falar("vendi 1 blusa a 25", "registrar_lancamentos", venda([blusas(1, 2500)]));
    await falar("tenho 10 blusas", "informar_contagem", { itens: [blusas(10)] });
    const r = await falar("vendi 3 blusas a 50", "registrar_lancamentos", venda([blusas(3, 5000)]));
    const pergunta = r.saida.estoque!.perguntas.find((p) => p.tipo === "preco")!;
    return { pergunta, vendaId: r.saida.lancamentosCriados[0].id };
  }

  test("'era outro produto': troca o item, devolve a peça e o cartão antigo não vale mais", async () => {
    const { pergunta, vendaId } = await vendaComPrecoDiferente();
    const r = await falar("era outro produto, a blusa canelada", "resolver_pendencia", {
      pendencia_id: pergunta.id,
      resposta: "outro_produto",
      produto: "blusa canelada",
    });
    const nova = String(r.resultado.venda_id);
    expect(nova).not.toBe(vendaId);
    expect(await itensDe(nova)).toEqual(["3 Blusa canelada"]);
    expect((await pecaDe("Blusa")).contagem).toBe(10);
    expect(await precoDe("Blusa")).toBe(2500);
    expect(r.saida.pendencias).toContainEqual({
      id: pergunta.id,
      desfecho: "Respondido na conversa: era Blusa canelada, preço mantido",
    });
    expect(await tocar(pergunta.id, "atualizar")).toMatchObject({ ok: false, motivo: "fechada" });
    expect(await precoDe("Blusa")).toBe(2500);
  });

  test("mudar de assunto encerra sem mudar nada", async () => {
    const { pergunta } = await vendaComPrecoDiferente();
    const r = await falar("quantas blusas eu tenho?", "consultar_estoque", { produto: "blusa" });
    expect(r.saida.pendencias).toEqual([{ id: pergunta.id, desfecho: "A conversa seguiu: preço mantido" }]);
    expect(await tocar(pergunta.id, "atualizar")).toMatchObject({ ok: false });
    expect(await precoDe("Blusa")).toBe(2500);
  });

  test("'sim, atualiza' por texto aplica uma vez e diz o desfecho", async () => {
    const { pergunta } = await vendaComPrecoDiferente();
    const r = await falar("sim, atualiza", "resolver_pendencia", { pendencia_id: pergunta.id, resposta: "atualizar" });
    expect(await precoDe("Blusa")).toBe(5000);
    expect(limpo(r.saida.pendencias?.[0].desfecho)).toBe("Respondido na conversa: preço atualizado para R$ 50,00");
  });

  test("o botão vale uma vez só", async () => {
    const { pergunta } = await vendaComPrecoDiferente();
    expect(await tocar(pergunta.id, "atualizar")).toMatchObject({ ok: true });
    expect(await tocar(pergunta.id, "atualizar")).toMatchObject({ ok: false, motivo: "fechada" });
  });

  test("pergunta vencida é recusada", async () => {
    const { pergunta } = await vendaComPrecoDiferente();
    estoque.relogio = () => Date.now() + VALIDADE_PENDENCIA_MS + 1;
    expect(await tocar(pergunta.id, "atualizar")).toMatchObject({ ok: false, desfecho: DESFECHO_EXPIRADA });
    expect(await precoDe("Blusa")).toBe(2500);
  });

  test("preço mudado depois da pergunta: não sobrescreve", async () => {
    const { pergunta } = await vendaComPrecoDiferente();
    const [produto] = await estoque.listar();
    await estoque.atualizarProduto(produto.id, { preco_centavos: 3000 });
    expect(await tocar(pergunta.id, "atualizar")).toMatchObject({ ok: false, motivo: "mudou" });
    expect(await precoDe("Blusa")).toBe(3000);
  });

  test("desfazer a venda encerra a pergunta", async () => {
    const { pergunta, vendaId } = await vendaComPrecoDiferente();
    await executarFerramenta("desfazer_lancamento", JSON.stringify({ id: vendaId }), contexto());
    expect((await estoque.pendencia(pergunta.id))?.desfecho).toBe("Respondido na conversa: a venda foi desfeita");
  });

  test("ligar outro produto sem trocar não passa da quantidade dita", async () => {
    const { vendaId } = await vendaComPrecoDiferente();
    const { resultado } = await executarFerramenta(
      "vincular_produto",
      JSON.stringify({ lancamento_id: vendaId, itens: [{ produto: "blusa canelada", quantidade: 3, e_produto_novo: true, preco_unit_centavos: 5000 }] }),
      contexto(),
    );
    expect(resultado).toMatchObject({ erro: expect.stringMatching(/trocar_de/) });
    expect(await itensDe(vendaId)).toEqual(["3 Blusa"]);
  });

  test("trocar só parte das peças mantém o total", async () => {
    const { vendaId } = await vendaComPrecoDiferente();
    const r = await falar("uma delas era a canelada", "vincular_produto", {
      lancamento_id: vendaId,
      trocar_de: "blusa",
      itens: [{ produto: "blusa canelada", quantidade: 1, e_produto_novo: true }],
    });
    expect(await itensDe(String(r.resultado.venda_id))).toEqual(["1 Blusa canelada", "2 Blusa"]);
    expect((await pecaDe("Blusa")).contagem).toBe(8);
  });

  test("'é o mesmo' por texto junta ao produto parecido", async () => {
    await falar("vendi 1 blusa a 50", "registrar_lancamentos", venda([blusas(1, 5000)]));
    const feita = await falar(
      "vendi 1 blusinha a 45",
      "registrar_lancamentos",
      venda([{ produto: "blusinha", quantidade: 1, preco_unit_centavos: 4500 }]),
    );
    const [pergunta] = feita.saida.estoque!.perguntas;
    await falar("é o mesmo", "resolver_pendencia", { pendencia_id: pergunta.id, resposta: "mesmo" });
    expect(await itensDe(feita.saida.lancamentosCriados[0].id)).toEqual(["1 Blusa"]);
    expect(await tocar(pergunta.id, "novo")).toMatchObject({ ok: false, motivo: "fechada" });
    expect(await estoque.listar()).toHaveLength(1);
  });
});
