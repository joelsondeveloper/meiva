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

const { rateLimitDesfazer } = await import("@/lib/rate-limit");
const { POST } = await import("@/app/api/lancamentos/[id]/desfazer/route");

const post = (id: string, ip = "1.2.3.4") =>
  POST(new Request(`http://localhost/api/lancamentos/${id}/desfazer`, { method: "POST", headers: { "x-forwarded-for": ip } }), {
    params: Promise.resolve({ id }),
  });

let id: string;

beforeEach(async () => {
  rateLimitDesfazer.limpar();
  reiniciarSessao();
  [{ id }] = await estado.repo.inserir([
    {
      tipo: "entrada",
      natureza: "venda",
      valor_centavos: 5000,
      descricao: "blusa",
      forma_pagamento: "pix",
      pessoa: null,
      data: "2026-03-10",
    },
  ]);
});

describe("POST /api/lancamentos/:id/desfazer", () => {
  test("200: anula e devolve o resumo; a segunda vez é inofensiva (200, nada muda)", async () => {
    const res = await post(id);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.lancamento).toMatchObject({ id, anulado_em: expect.any(String) });
    expect(body.resumo.saldoAcumulado).toBe(0);

    const segunda = await post(id);
    expect(segunda.status).toBe(200);
    expect((await segunda.json()).lancamento.anulado_em).toBe(body.lancamento.anulado_em);
  });

  test("404: id que não existe", async () => {
    expect((await post("00000000-0000-4000-8000-999999999999")).status).toBe(404);
  });

  test("400: id inválido", async () => {
    expect((await post("nao-e-uuid")).status).toBe(400);
  });

  test("429 em português depois de 30 em 10 minutos, por pessoa (não por IP)", async () => {
    for (let i = 0; i < 30; i++) expect((await post("nao-e-uuid")).status).toBe(400);

    const bloqueada = await post(id);
    expect(bloqueada.status).toBe(429);
    expect(bloqueada.headers.get("retry-after")).toMatch(/^\d+$/);
    expect((await bloqueada.json()).error).toMatch(/^Muitas requisições em pouco tempo/);
    expect(estado.repo.todos()[0].anulado_em).toBeNull();

    // Mesmo IP, outra pessoa: não está barrada (e o lançamento de A, para ela, não existe).
    sessaoFalsa.userId = USUARIO_B;
    expect((await post(id)).status).toBe(404);
    sessaoFalsa.userId = USUARIO_A;
    expect((await post(id, "5.6.7.8")).status).toBe(429);
  });

  test("401 sem sessão, sem tocar em nada", async () => {
    sessaoFalsa.userId = null;
    const res = await post(id);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Entre na sua conta para continuar." });
    expect(estado.repo.todos()[0].anulado_em).toBeNull();
  });

  test("B não anula o lançamento de A (404) e o de A continua valendo", async () => {
    sessaoFalsa.userId = USUARIO_B;
    expect((await post(id)).status).toBe(404);
    expect(estado.repo.todos()[0].anulado_em).toBeNull();
  });
});
