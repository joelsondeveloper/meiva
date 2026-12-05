import { beforeEach, describe, expect, test, vi } from "vitest";
import { POST as contagem } from "@/app/api/pecas/[id]/contagem/route";
import { PATCH as produto } from "@/app/api/produtos/[id]/route";
import { POST as novoProduto } from "@/app/api/produtos/route";
import { POST as vincular } from "@/app/api/estoque/vincular/route";
import { POST as desfazer } from "@/app/api/lancamentos/[id]/desfazer/route";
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

  test("dois pedidos ao mesmo tempo para ligar o mesmo item baixam o estoque uma vez só", async () => {
    const { produto_id } = await blusa();
    const [venda] = await repoDe(USUARIO_A).inserir([
      { tipo: "entrada", natureza: "venda", valor_centavos: 4500, descricao: "blusinha", forma_pagamento: "pix", pessoa: null, data: "2026-03-10" },
    ]);
    const corpo = { lancamentoId: venda.id, produtoId: produto_id, nome: "Blusa", tamanho: "M", cor: null, quantidade: 1, precoUnit: 4500 };
    const respostas = await Promise.all([vincular(req(corpo)), vincular(req(corpo))]);
    expect(respostas.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await estoqueDe(USUARIO_A).listar())[0].pecas[0].contagem).toBe(4);
    expect(await estoqueDe(USUARIO_A).itensDe([venda.id])).toHaveLength(1);
  });

  test("ligar venda ao produto parecido só uma vez; anular devolve com eco", async () => {
    const { produto_id } = await blusa();
    const [venda] = await repoDe(USUARIO_A).inserir([
      { tipo: "entrada", natureza: "venda", valor_centavos: 4500, descricao: "blusinha", forma_pagamento: "pix", pessoa: null, data: "2026-03-10" },
    ]);
    const corpo = { lancamentoId: venda.id, produtoId: produto_id, nome: "Blusa", tamanho: "M", cor: null, quantidade: 1, precoUnit: 4500 };
    expect((await vincular(req(corpo))).status).toBe(200);
    expect((await vincular(req(corpo))).status).toBe(409);
    const r = await (await desfazer(req({}), com(venda.id))).json();
    expect(r.pecas).toEqual(["Devolvi 1 Blusa M, ficam 5"]);
    expect(r.lancamento.itens).toBe("1 Blusa M");
  });
});
