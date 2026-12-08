import { beforeEach, describe, expect, test, vi } from "vitest";
import { POST as contagem } from "@/app/api/pecas/[id]/contagem/route";
import { PATCH as produto } from "@/app/api/produtos/[id]/route";
import { POST as novoProduto } from "@/app/api/produtos/route";
import { POST as responder } from "@/app/api/pendencias/[id]/route";
import { POST as desfazer } from "@/app/api/lancamentos/[id]/desfazer/route";
import { abrirPerguntas } from "@/lib/estoque/pendencias";
import { perguntaDeParecido } from "@/lib/estoque/textos";
import { criarServicoHabilidades } from "@/lib/habilidades/servico";
import { estoqueDe, habilidadesDe, reiniciarSessao, repoDe, sessaoFalsa, USUARIO_A, USUARIO_B } from "./helpers/sessao";

vi.mock("@/lib/auth/contexto", async (original) => ({
  ...(await original<typeof import("@/lib/auth/contexto")>()),
  contextoDaRequisicao: async () => (await import("./helpers/sessao")).contextoFalso(),
}));

const req = (corpo: unknown, method = "POST") =>
  new Request("http://localhost/api", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) });
const com = (id: string) => ({ params: Promise.resolve({ id }) }) as never;
const ligar = (usuario: string) => criarServicoHabilidades(habilidadesDe(usuario)).ligar("estoque", "menu");

beforeEach(async () => {
  reiniciarSessao();
  await ligar(USUARIO_A);
});

const blusa = () => estoqueDe(USUARIO_A).contar({ nome: "Blusa", nome_normalizado: "blusa", tamanho: "M", cor: null }, 5);

describe("rotas de produtos e estoque", () => {
  test("401 sem sessão e 403 com a função desligada", async () => {
    sessaoFalsa.userId = null;
    expect((await novoProduto(req({ nome: "Saia" }))).status).toBe(401);
    sessaoFalsa.userId = USUARIO_B;
    expect((await novoProduto(req({ nome: "Saia" }))).status).toBe(403);
  });

  test("adicionar na mão; nome repetido é 409", async () => {
    expect((await novoProduto(req({ nome: "Saias", preco_centavos: 6000 }))).status).toBe(200);
    expect((await novoProduto(req({ nome: "saia" }))).status).toBe(409);
  });

  test("contar, [−] [+] e outra conta não alcança a peça", async () => {
    const { peca_id } = await blusa();
    expect(await (await contagem(req({ contagem: 3 }), com(peca_id))).json()).toMatchObject({ contagem: 3 });
    expect(await (await contagem(req({ delta: 1 }), com(peca_id))).json()).toEqual({ contagem: 4 });
    await ligar(USUARIO_B);
    sessaoFalsa.userId = USUARIO_B;
    expect((await contagem(req({ contagem: 99 }), com(peca_id))).status).toBe(404);
    expect((await estoqueDe(USUARIO_A).listar())[0].pecas[0].contagem).toBe(4);
  });

  test("arquivar esconde sem apagar", async () => {
    const { produto_id } = await blusa();
    expect((await produto(req({ arquivado: true }, "PATCH"), com(produto_id))).status).toBe(200);
    expect((await estoqueDe(USUARIO_A).listar())[0].arquivado_em).not.toBeNull();
  });

  async function perguntaAberta() {
    const { produto_id } = await blusa();
    const [venda] = await repoDe(USUARIO_A).inserir([
      { tipo: "entrada", natureza: "venda", valor_centavos: 4500, descricao: "blusinha", forma_pagamento: "pix", pessoa: null, data: "2026-03-10" },
    ]);
    const parecido = {
      falado: "Blusinha",
      tamanho: "M",
      cor: null,
      quantidade: 1,
      preco_unit_centavos: 4500,
      candidato: { id: produto_id, nome: "Blusa" },
    };
    const [pergunta] = await abrirPerguntas(estoqueDe(USUARIO_A), [perguntaDeParecido(parecido, venda.id, 0, 1)]);
    return { pergunta, venda };
  }

  test("dois toques ao mesmo tempo baixam o estoque uma vez só", async () => {
    const { pergunta, venda } = await perguntaAberta();
    const toque = () => responder(req({ acao: "mesmo" }), com(pergunta.id));
    const respostas = await Promise.all([toque(), toque()]);
    expect(respostas.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await estoqueDe(USUARIO_A).listar())[0].pecas[0].contagem).toBe(4);
    expect(await estoqueDe(USUARIO_A).itensDe([venda.id])).toHaveLength(1);
  });

  test("outra conta não responde; ação de outro tipo é 400", async () => {
    const { pergunta } = await perguntaAberta();
    expect((await responder(req({ acao: "atualizar" }), com(pergunta.id))).status).toBe(400);
    await ligar(USUARIO_B);
    sessaoFalsa.userId = USUARIO_B;
    expect((await responder(req({ acao: "mesmo" }), com(pergunta.id))).status).toBe(404);
  });

  test("venda anulada: o botão recusa e não mexe nas peças", async () => {
    const { pergunta, venda } = await perguntaAberta();
    await desfazer(req({}), com(venda.id));
    const r = await responder(req({ acao: "mesmo" }), com(pergunta.id));
    expect(r.status).toBe(409);
    expect((await r.json()).desfecho).toMatch(/Não mudei nada/);
    expect((await estoqueDe(USUARIO_A).listar())[0].pecas[0].contagem).toBe(5);
  });

  test("responder pela pendência e anular devolve com eco", async () => {
    const { pergunta, venda } = await perguntaAberta();
    expect((await responder(req({ acao: "mesmo" }), com(pergunta.id))).status).toBe(200);
    const r = await (await desfazer(req({}), com(venda.id))).json();
    expect(r.pecas).toEqual(["Devolvi 1 Blusa M, ficam 5"]);
    expect(r.lancamento.itens).toBe("1 Blusa M");
  });
});
