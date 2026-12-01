import { beforeEach, describe, expect, test, vi } from "vitest";
import type { RepositorioMemoria } from "@/lib/agente/repositorio-memoria";

// Sessão e Supabase trocados por contas em memória (tests/helpers/sessao.ts).
vi.mock("@/lib/auth/contexto", async (original) => ({
  ...(await original<typeof import("@/lib/auth/contexto")>()),
  contextoDaRequisicao: async () => (await import("./helpers/sessao")).contextoFalso(),
}));
const { reiniciarSessao, repoDe, sessaoFalsa, USUARIO_A, USUARIO_B } = await import("./helpers/sessao");
const estado = {
  get repo(): RepositorioMemoria {
    return repoDe(USUARIO_A);
  },
};
vi.mock("@/lib/datas", async (original) => ({
  ...(await original<typeof import("@/lib/datas")>()),
  hojeBR: () => "2026-03-10",
}));

const { rateLimitCorrigir, rateLimitDesfazer, rateLimitRestaurar } = await import("@/lib/rate-limit");
const desfazer = await import("@/app/api/lancamentos/[id]/desfazer/route");
const restaurar = await import("@/app/api/lancamentos/[id]/restaurar/route");
const corrigir = await import("@/app/api/lancamentos/[id]/corrigir/route");
const listar = await import("@/app/api/lancamentos/route");

const pedido = (acao: string, id: string, corpo?: unknown, ip = "1.2.3.4") =>
  new Request(`http://localhost/api/lancamentos/${id}/${acao}`, {
    method: "POST",
    headers: { "x-forwarded-for": ip, "content-type": "application/json" },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

const postDesfazer = (id: string) => desfazer.POST(pedido("desfazer", id), ctx(id));
const postRestaurar = (id: string, ip?: string) => restaurar.POST(pedido("restaurar", id, undefined, ip), ctx(id));
const postCorrigir = (id: string, corpo: unknown, ip?: string) => corrigir.POST(pedido("corrigir", id, corpo, ip), ctx(id));

let id: string;

beforeEach(async () => {
  rateLimitDesfazer.limpar();
  rateLimitRestaurar.limpar();
  rateLimitCorrigir.limpar();
  reiniciarSessao();
  [{ id }] = await estado.repo.inserir([
    { tipo: "entrada", natureza: "venda", valor_centavos: 5000, descricao: "pudim", forma_pagamento: "pix", pessoa: null, data: "2026-03-10" },
  ]);
});

describe("POST /api/lancamentos/:id/restaurar", () => {
  test("200: volta a contar; restaurar de novo é inofensivo", async () => {
    await postDesfazer(id);
    const res = await postRestaurar(id);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.lancamento).toMatchObject({ id, anulado_em: null });
    expect(body.resumo.saldoAcumulado).toBe(5000);
    expect((await postRestaurar(id)).status).toBe(200);
  });

  test("400 id inválido · 404 não existe", async () => {
    expect((await postRestaurar("x")).status).toBe(400);
    expect((await postRestaurar("00000000-0000-4000-8000-999999999999")).status).toBe(404);
  });

  test("429 depois de 30 em 10 minutos, por pessoa", async () => {
    for (let i = 0; i < 30; i++) await postRestaurar("x");
    expect((await postRestaurar(id)).status).toBe(429);
    expect((await postRestaurar(id, "5.6.7.8")).status).toBe(429);
    sessaoFalsa.userId = USUARIO_B;
    expect((await postRestaurar("x")).status).toBe(400);
  });
});

describe("POST /api/lancamentos/:id/corrigir", () => {
  const valido = { valor_centavos: 6000, descricao: "pudim grande", forma_pagamento: "pix" };

  test("200: anula o antigo, cria o novo e devolve o resumo", async () => {
    const res = await postCorrigir(id, valido);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.anulado).toMatchObject({ id, anulado_em: expect.any(String) });
    expect(body.criado).toMatchObject({ valor_centavos: 6000, descricao: "pudim grande", anulado_em: null });
    expect(body.resumo.saldoAcumulado).toBe(6000);
  });

  test.each([
    ["valor em reais quebrado (não centavos)", { ...valido, valor_centavos: 49.9 }],
    ["valor zero", { ...valido, valor_centavos: 0 }],
    ["descrição vazia", { ...valido, descricao: "   " }],
    ["forma desconhecida", { ...valido, forma_pagamento: "boleto" }],
    ["sem corpo", undefined],
  ])("400: %s", async (_nome, corpo) => {
    expect((await postCorrigir(id, corpo)).status).toBe(400);
    expect(estado.repo.todos()).toHaveLength(1);
  });

  test("422 regra (fiado sem pessoa) e nada mudou · 409 anulado · 404 não existe", async () => {
    const regra = await postCorrigir(id, { ...valido, forma_pagamento: "fiado" });
    expect(regra.status).toBe(422);
    expect((await regra.json()).error).toBe("Para vender fiado, diga para quem.");
    expect((await postCorrigir(id, { valor_centavos: 5000, descricao: "pudim", forma_pagamento: "pix" })).status).toBe(422);

    await postDesfazer(id);
    expect((await postCorrigir(id, valido)).status).toBe(409);
    expect((await postCorrigir("00000000-0000-4000-8000-999999999999", valido)).status).toBe(404);
  });

  test("429 depois de 30 em 10 minutos, por pessoa", async () => {
    for (let i = 0; i < 30; i++) await postCorrigir("x", valido);
    expect((await postCorrigir(id, valido)).status).toBe(429);
    sessaoFalsa.userId = USUARIO_B;
    expect((await postCorrigir("x", valido)).status).toBe(400);
  });
});

describe("contas separadas", () => {
  const valido = { valor_centavos: 6000, descricao: "pudim grande", forma_pagamento: "pix" };

  test("sem sessão, toda rota de lançamentos responde 401 em JSON", async () => {
    sessaoFalsa.userId = null;
    for (const res of [
      await postDesfazer(id),
      await postRestaurar(id),
      await postCorrigir(id, valido),
      await listar.GET(new Request("http://localhost/api/lancamentos")),
    ]) {
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: "Entre na sua conta para continuar." });
    }
  });

  test("B não restaura nem corrige o lançamento de A: 404, e nada muda para A", async () => {
    await postDesfazer(id);
    sessaoFalsa.userId = USUARIO_B;
    expect((await postRestaurar(id)).status).toBe(404);
    expect((await postCorrigir(id, valido)).status).toBe(404);
    expect((await postDesfazer(id)).status).toBe(404);
    expect(repoDe(USUARIO_B).todos()).toEqual([]);
    const deA = estado.repo.todos();
    expect(deA).toHaveLength(1);
    expect(deA[0]).toMatchObject({ id, valor_centavos: 5000, anulado_em: expect.any(String) });
  });

  test("a lista de hoje e o resumo de B não mostram nada de A", async () => {
    await repoDe(USUARIO_B).inserir([
      { tipo: "saida", natureza: "despesa", valor_centavos: 700, descricao: "sacola", forma_pagamento: "pix", pessoa: null, data: "2026-03-10" },
    ]);
    sessaoFalsa.userId = USUARIO_B;
    const body = await (await listar.GET(new Request("http://localhost/api/lancamentos"))).json();
    expect(body.lancamentos.map((l: { descricao: string }) => l.descricao)).toEqual(["sacola"]);
    expect(body.resumo.dia.saldo).toBe(-700);
  });
});

describe("GET /api/lancamentos", () => {
  test("traz os anulados do dia, que não contam no resumo", async () => {
    await postDesfazer(id);
    const res = await listar.GET(new Request("http://localhost/api/lancamentos?data=2026-03-10"));
    const body = await res.json();
    expect(body.lancamentos).toHaveLength(1);
    expect(body.lancamentos[0].anulado_em).toEqual(expect.any(String));
    expect(body.resumo.dia.saldo).toBe(0);
  });
});
