import { beforeEach, describe, expect, test, vi } from "vitest";
import type { LancamentoSalvo } from "@/lib/lancamentos/tipos";
import type { ResumoCaixa } from "@/lib/lancamentos/saldo";

vi.mock("@/lib/agente/agente", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/agente/agente")>()),
  agente: vi.fn(),
}));
vi.mock("@/lib/lancamentos/resumo", () => ({ montarResumoCaixa: vi.fn() }));

// Sessão e Supabase trocados por contas em memória (tests/helpers/sessao.ts).
vi.mock("@/lib/auth/contexto", async (original) => ({
  ...(await original<typeof import("@/lib/auth/contexto")>()),
  contextoDaRequisicao: async () => (await import("./helpers/sessao")).contextoFalso(),
}));
const { reiniciarSessao, repoDe, sessaoFalsa, habilidadesDe, USUARIO_A, USUARIO_B } = await import("./helpers/sessao");

const { agente, ErroAgente } = await import("@/lib/agente/agente");
const { montarResumoCaixa } = await import("@/lib/lancamentos/resumo");
const { rateLimitInterpret } = await import("@/lib/rate-limit");
const { POST, maxDuration } = await import("@/app/api/interpret/route");

const mAgente = vi.mocked(agente);
const mResumo = vi.mocked(montarResumoCaixa);

const post = (body: unknown, ip = "1.2.3.4") =>
  POST(
    new Request("http://localhost/api/interpret", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": ip },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );

const salvo: LancamentoSalvo = {
  id: "00000000-0000-4000-8000-000000000001",
  tipo: "entrada",
  natureza: "venda",
  valor_centavos: 15000,
  descricao: "3 blusas",
  forma_pagamento: "pix",
  pessoa: null,
  data: "2026-11-23",
  created_at: "2026-11-23T13:00:00Z",
  anulado_em: null,
};

const resumo = { data: "2026-11-23", saldoAcumulado: 15000 } as ResumoCaixa;
const user = (content: string) => ({ role: "user" as const, content });

beforeEach(() => {
  vi.resetAllMocks();
  rateLimitInterpret.limpar();
  reiniciarSessao({ mensagens: 1000, audios: 30 });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("POST /api/interpret", () => {
  test("200: devolve resposta, resumo e criados", async () => {
    mAgente.mockResolvedValue({ resposta: "Registrei.", lancamentosCriados: [salvo], chamadas: [] });
    mResumo.mockResolvedValue(resumo);

    const res = await post({ mensagens: [user("vendi 3 blusas a 50 no pix")] });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ resposta: "Registrei.", resumo, lancamentosCriados: [salvo], cartao: null, habilidadesMudaram: false, respondidas: [], marcos: {} });
    expect(mAgente).toHaveBeenCalledWith({
      notas: [],
      mensagens: [user("vendi 3 blusas a 50 no pix")],
      repositorio: expect.objectContaining({ userId: USUARIO_A }),
      estoque: expect.anything(),
      habilidades: expect.anything(),
      mei: expect.anything(),
      contas: expect.anything(),
    });
  });

  test("manda só as últimas 10 mensagens", async () => {
    mAgente.mockResolvedValue({ resposta: "ok", lancamentosCriados: [], chamadas: [] });
    mResumo.mockResolvedValue(resumo);
    const mensagens = Array.from({ length: 13 }, (_, i) =>
      i % 2 === 0 ? user(`u${i}`) : { role: "assistant" as const, content: `a${i}` },
    );

    await post({ mensagens });
    expect(mAgente.mock.calls[0][0].mensagens).toEqual(mensagens.slice(-10));
  });

  test("notas: só as 8 mais recentes, aparadas, num campo à parte (não ocupam as vagas das mensagens)", async () => {
    mAgente.mockResolvedValue({ resposta: "ok", lancamentosCriados: [], chamadas: [] });
    mResumo.mockResolvedValue(resumo);
    const mensagens = [user("u1"), { role: "assistant" as const, content: "a1" }, user("u2")];
    const notas = [...Array.from({ length: 11 }, (_, i) => `Gravado: n${i}`), "  ", `  ${"x".repeat(600)}  `];

    expect((await post({ mensagens, notas })).status).toBe(200);
    const entrada = mAgente.mock.calls[0][0];
    expect(entrada.mensagens).toEqual(mensagens);
    expect(entrada.notas).toHaveLength(8);
    expect(entrada.notas?.slice(0, 7)).toEqual(Array.from({ length: 7 }, (_, i) => `Gravado: n${i + 4}`));
    expect(entrada.notas?.at(-1)).toHaveLength(500);
  });

  test("notas ausentes ou malformadas não derrubam a mensagem", async () => {
    mAgente.mockResolvedValue({ resposta: "ok", lancamentosCriados: [], chamadas: [] });
    mResumo.mockResolvedValue(resumo);
    expect((await post({ mensagens: [user("oi")] })).status).toBe(200);
    expect(mAgente.mock.calls[0][0].notas).toEqual([]);
    expect((await post({ mensagens: [user("oi")], notas: "não é lista" })).status).toBe(200);
    expect(mAgente.mock.calls[1][0].notas).toEqual([]);
  });

  test.each([
    ["sem mensagens", {}],
    ["lista vazia", { mensagens: [] }],
    ["mensagem vazia", { mensagens: [user("   ")] }],
    ["mensagem longa demais", { mensagens: [user("a".repeat(501))] }],
    ["role inválido", { mensagens: [{ role: "system", content: "x" }] }],
    ["última não é do usuário", { mensagens: [user("oi"), { role: "assistant", content: "olá" }] }],
    ["JSON inválido", "{oops"],
  ])("400: %s", async (_nome, body) => {
    const res = await post(body);
    expect(res.status).toBe(400);
    expect((await res.json()).error).toEqual(expect.any(String));
    expect(mAgente).not.toHaveBeenCalled();
  });

  test("502: agente lança erro (ex.: OpenRouter fora)", async () => {
    mAgente.mockRejectedValue(new Error("timeout do LLM"));
    const res = await post({ mensagens: [user("vendi 1 blusa a 50")] });
    expect(res.status).toBe(502);
  });

  test("502: ErroAgente sem nada gravado", async () => {
    mAgente.mockRejectedValue(new ErroAgente("caiu", [], []));
    expect((await post({ mensagens: [user("vendi 1 blusa a 50")] })).status).toBe(502);
  });

  test("200 com resposta fixa: agente falhou depois de gravar", async () => {
    mAgente.mockRejectedValue(new ErroAgente("caiu na 2ª chamada", [salvo], []));
    mResumo.mockResolvedValue(resumo);

    const res = await post({ mensagens: [user("vendi 3 blusas a 50 no pix")] });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      resposta: expect.stringMatching(/^Fiz isto, mas não consegui terminar: venda 3 blusas R\$\s150,00 no pix \(id 00000001\)\.$/),
      resumo,
      lancamentosCriados: [salvo],
      cartao: null, habilidadesMudaram: false, respondidas: [], marcos: {},
      gravado: [expect.stringMatching(/^Gravado: venda 3 blusas R\$\s150,00 no pix \(id 00000001\)$/)],
    });
  });

  test("maxDuration = 60", () => {
    expect(maxDuration).toBe(60);
  });

  test("500: falha ao montar o resumo", async () => {
    mAgente.mockResolvedValue({ resposta: "ok", lancamentosCriados: [], chamadas: [] });
    mResumo.mockRejectedValue(new Error("banco fora"));
    const res = await post({ mensagens: [user("vendi 1 blusa a 50")] });
    expect(res.status).toBe(500);
  });

  test("429 em português depois de 60 mensagens em 10 minutos, por pessoa (não por IP)", async () => {
    mAgente.mockResolvedValue({ resposta: "ok", lancamentosCriados: [], chamadas: [] });
    mResumo.mockResolvedValue(resumo);
    for (let i = 0; i < 60; i++) expect((await post({ mensagens: [user("oi")] })).status).toBe(200);

    const bloqueada = await post({ mensagens: [user("oi")] }, "5.6.7.8");
    expect(bloqueada.status).toBe(429);
    expect(bloqueada.headers.get("retry-after")).toMatch(/^\d+$/);
    expect((await bloqueada.json()).error).toMatch(/Muitas mensagens/);

    sessaoFalsa.userId = USUARIO_B;
    expect((await post({ mensagens: [user("oi")] })).status).toBe(200);
  });

  test("cota do dia: 429 \"Você chegou ao limite de hoje. Volta amanhã.\", só para quem estourou", async () => {
    reiniciarSessao({ mensagens: 2, audios: 30 });
    mAgente.mockResolvedValue({ resposta: "ok", lancamentosCriados: [], chamadas: [] });
    mResumo.mockResolvedValue(resumo);
    expect((await post({ mensagens: [user("oi")] })).status).toBe(200);
    expect((await post({ mensagens: [user("oi")] })).status).toBe(200);

    const bloqueada = await post({ mensagens: [user("oi")] });
    expect(bloqueada.status).toBe(429);
    expect(await bloqueada.json()).toEqual({ error: "Você chegou ao limite de hoje. Volta amanhã." });
    expect(Number(bloqueada.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(mAgente).toHaveBeenCalledTimes(2);

    sessaoFalsa.userId = USUARIO_B;
    expect((await post({ mensagens: [user("oi")] })).status).toBe(200);
  });

  test("mensagem inválida não gasta a cota do dia", async () => {
    reiniciarSessao({ mensagens: 1, audios: 30 });
    mAgente.mockResolvedValue({ resposta: "ok", lancamentosCriados: [], chamadas: [] });
    mResumo.mockResolvedValue(resumo);
    expect((await post({ mensagens: [] })).status).toBe(400);
    expect((await post({ mensagens: [user("oi")] })).status).toBe(200);
  });

  test("401 sem sessão, sem chamar a IA", async () => {
    sessaoFalsa.userId = null;
    const res = await post({ mensagens: [user("vendi 1 blusa a 50")] });
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Entre na sua conta para continuar." });
    expect(mAgente).not.toHaveBeenCalled();
  });

  test("o agente recebe o repositório da conta logada (B não grava no caixa de A)", async () => {
    mAgente.mockImplementation(async ({ repositorio }) => {
      const [criado] = await repositorio.inserir([
        { tipo: "entrada", natureza: "venda", valor_centavos: 900, descricao: "meia", forma_pagamento: "pix", pessoa: null, data: "2026-11-23" },
      ]);
      return { resposta: "ok", lancamentosCriados: [criado], chamadas: [] };
    });
    mResumo.mockResolvedValue(resumo);
    sessaoFalsa.userId = USUARIO_B;
    expect((await post({ mensagens: [user("vendi uma meia a 9")] })).status).toBe(200);
    expect(repoDe(USUARIO_B).todos()).toHaveLength(1);
    expect(repoDe(USUARIO_A).todos()).toHaveLength(0);
  });
});

describe("POST /api/interpret: habilidades, marcos e boas-vindas", () => {
  test("a primeira anotação conclui as boas-vindas e marca o marco da venda", async () => {
    mAgente.mockResolvedValue({
      resposta: "Anotei.",
      lancamentosCriados: [salvo],
      chamadas: [{ nome: "registrar_lancamentos", args: {}, resultado: { criados: [{ natureza: "venda" }] } }],
    });
    mResumo.mockResolvedValue(resumo);
    const body = await (await post({ mensagens: [user("vendi 2 blusas a 40 no pix")] })).json();
    expect(body.marcos).toEqual({ primeira_venda: expect.any(String) });
    expect((await habilidadesDe(USUARIO_A).lerPerfil())?.boas_vindas_concluida_em).toEqual(expect.any(String));
  });

  test("sugestão sem resposta vira ignorada na mensagem seguinte; 2 seguidas pausam o dia", async () => {
    mResumo.mockResolvedValue(resumo);
    mAgente.mockImplementation(async ({ habilidades }) => {
      const r = await habilidades!.sugerir("fiado", "anotou o fiado da Marta", false);
      return { resposta: "Quer ver os fiados?", lancamentosCriados: [], chamadas: [], cartao: r.ok ? { tipo: "sugestao", habilidade: "fiado", nome: "Fiados", frase: "", resposta: null } : null };
    });
    const primeira = await (await post({ mensagens: [user("a marta levou fiado")] })).json();
    expect(primeira.cartao).toMatchObject({ tipo: "sugestao" });
    await new Promise((r) => setTimeout(r, 5));
    const segunda = await (await post({ mensagens: [user("vendi uma saia")] })).json();
    // A 1ª ficou sem resposta (ignorada) e por isso a 2ª não pôde ser feita nesta mensagem.
    expect(segunda.cartao).toBeNull();
    expect(habilidadesDe(USUARIO_A).registro().map((s) => s.resposta)).toEqual(["ignorou"]);

    await new Promise((r) => setTimeout(r, 5));
    await post({ mensagens: [user("e mais uma")] }); // sugere de novo (nada pendente)
    await new Promise((r) => setTimeout(r, 5));
    await post({ mensagens: [user("outra coisa")] }); // ignorou a 2ª: pausa
    const perfil = await habilidadesDe(USUARIO_A).lerPerfil();
    expect(perfil).toMatchObject({ ignoradas_seguidas: 2, sugestoes_pausadas_em: expect.any(String) });
  });
});
