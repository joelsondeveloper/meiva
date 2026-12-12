import { beforeEach, describe, expect, test, vi } from "vitest";
import type OpenAI from "openai";

/**
 * Mensagem repetida: o mesmo `chave` nunca grava duas vezes. Aqui roda o agente
 * de verdade (só a IA é falsa) com contas em memória, para provar o que fica no caixa.
 */

type Resposta = OpenAI.Chat.Completions.ChatCompletion;
const create = vi.fn();
vi.mock("@/lib/llm/openrouter", () => ({
  getOpenRouterClient: () => ({ chat: { completions: { create } } }),
  getOpenRouterModel: () => "teste/modelo",
}));
vi.mock("@/lib/auth/contexto", async (original) => ({
  ...(await original<typeof import("@/lib/auth/contexto")>()),
  contextoDaRequisicao: async () => (await import("./helpers/sessao")).contextoFalso(),
}));
const { reiniciarSessao, repoDe, estoqueDe, sessaoFalsa, contextoFalso, USUARIO_A, USUARIO_B } = await import("./helpers/sessao");
const { rateLimitInterpret } = await import("@/lib/rate-limit");
const { hojeBR } = await import("@/lib/datas");
const { POST } = await import("@/app/api/interpret/route");

const texto = (content: string) => ({ choices: [{ message: { role: "assistant", content }, finish_reason: "stop" }] }) as unknown as Resposta;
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

const CHAVE = "11111111-1111-4111-8111-111111111111";
const OUTRA = "22222222-2222-4222-8222-222222222222";
const user = (content: string) => ({ role: "user" as const, content });
const post = (mensagens: unknown[], chave?: string) =>
  POST(
    new Request("http://localhost/api/interpret", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mensagens, ...(chave ? { chave } : {}) }),
    }),
  );

const fila: (Resposta | Error)[] = [];
beforeEach(async () => {
  vi.resetAllMocks();
  fila.length = 0;
  create.mockImplementation(async () => {
    const r = fila.shift();
    if (!r) throw new Error("sem mais respostas");
    if (r instanceof Error) throw r;
    return r;
  });
  rateLimitInterpret.limpar();
  reiniciarSessao({ mensagens: 1000, audios: 30 });
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

const venda = (valor: number) => ({
  lancamentos: [{ natureza: "venda", valor_centavos: valor, descricao: "3 blusas", forma_pagamento: "pix", data: hojeBR() }],
});
const ativos = (userId = USUARIO_A) => repoDe(userId).todos().filter((l) => !l.anulado_em);

async function ligarEstoque() {
  const c = contextoFalso()!;
  await c.habilidades.ligar("produtos", "pedido");
  await c.habilidades.ligar("estoque", "pedido");
}

describe("mesma chave enviada duas vezes", () => {
  test("uma gravação só, a mesma resposta, sem chamar a IA nem gastar cota", async () => {
    reiniciarSessao({ mensagens: 1, audios: 30 }); // só dá para UMA chamada de verdade
    fila.push(chamar("registrar_lancamentos", venda(5000)), texto("Anotei: 3 blusas, R$ 50,00 no pix."));

    const a = await post([user("vendi 3 blusas por 50 reais")], CHAVE);
    expect(a.status).toBe(200);
    const corpoA = await a.json();
    expect(corpoA.resposta).toBe("Anotei: 3 blusas, R$ 50,00 no pix.");
    expect(corpoA.gravado).toHaveLength(1);

    const b = await post([user("vendi 3 blusas por 50 reais")], CHAVE);
    expect(b.status).toBe(200);
    const corpoB = await b.json();

    expect(create).toHaveBeenCalledTimes(2); // as 2 chamadas da primeira vez; nenhuma na segunda
    expect(ativos()).toHaveLength(1);
    expect(corpoB.resposta).toBe(corpoA.resposta);
    expect(corpoB.lancamentosCriados).toEqual(corpoA.lancamentosCriados);
    expect(corpoB.gravado).toEqual(corpoA.gravado);
    expect(corpoB.resumo).toBeDefined(); // o resumo vem atual, não o guardado
  });

  test("chave diferente é outra mensagem (outra venda igual é legítima)", async () => {
    fila.push(chamar("registrar_lancamentos", venda(5000)), texto("Anotei."), chamar("registrar_lancamentos", venda(5000)), texto("Anotei de novo."));
    await post([user("vendi 3 blusas por 50")], CHAVE);
    await post([user("vendi 3 blusas por 50")], OUTRA);
    expect(ativos()).toHaveLength(2);
  });

  test("a chave é por conta: a mesma chave de outra pessoa não devolve a resposta dela", async () => {
    fila.push(chamar("registrar_lancamentos", venda(5000)), texto("Anotei."), texto("Oi!"));
    await post([user("vendi 3 blusas por 50")], CHAVE);
    sessaoFalsa.userId = USUARIO_B;
    const r = await post([user("oi")], CHAVE);
    expect((await r.json()).resposta).toBe("Oi!");
    expect(ativos(USUARIO_B)).toHaveLength(0);
  });

  test("sem chave (tela antiga) continua funcionando, sem proteção", async () => {
    fila.push(texto("Oi!"), texto("Oi!"));
    expect((await post([user("oi")])).status).toBe(200);
    expect((await post([user("oi")])).status).toBe(200);
    expect(create).toHaveBeenCalledTimes(2);
  });

  test("400 se a chave não for um uuid", async () => {
    expect((await post([user("oi")], "abc")).status).toBe(400);
  });
});

describe("chave ainda em processamento", () => {
  test("409 com a frase pronta, sem chamar a IA e sem gastar a cota", async () => {
    await contextoFalso()!.mensagens.reservar(CHAVE); // a primeira ainda está rodando
    const r = await post([user("vendi 3 blusas por 50")], CHAVE);
    expect(r.status).toBe(409);
    expect((await r.json()).error).toBe("Ainda estou anotando a mensagem anterior. Espere um instante.");
    expect(create).not.toHaveBeenCalled();
  });

  test("passou de 90 s: a reserva morreu, retoma e processa", async () => {
    const t0 = Date.now();
    sessaoFalsa.relogioMensagens = () => t0;
    await contextoFalso()!.mensagens.reservar(CHAVE);

    sessaoFalsa.relogioMensagens = () => t0 + 89_000;
    expect((await post([user("oi")], CHAVE)).status).toBe(409);

    sessaoFalsa.relogioMensagens = () => t0 + 91_000;
    fila.push(texto("Oi!"));
    const r = await post([user("oi")], CHAVE);
    expect(r.status).toBe(200);
    expect((await r.json()).resposta).toBe("Oi!");
  });

  test("429 da cota libera a chave (tentar de novo depois funciona)", async () => {
    reiniciarSessao({ mensagens: 0, audios: 30 });
    expect((await post([user("oi")], CHAVE)).status).toBe(429);
    sessaoFalsa.cotas = (await import("@/lib/cotas")).criarCotasMemoria({ mensagens: 5, audios: 30 });
    fila.push(texto("Oi!"));
    expect((await post([user("oi")], CHAVE)).status).toBe(200);
  });
});

describe("a IA falha ou estoura o tempo", () => {
  test("antes de gravar qualquer coisa: 502 e a chave é liberada para reenviar", async () => {
    fila.push(new Error("timeout do modelo"));
    const r = await post([user("vendi 3 blusas por 50")], CHAVE);
    expect(r.status).toBe(502);
    expect(ativos()).toHaveLength(0);

    fila.push(chamar("registrar_lancamentos", venda(5000)), texto("Anotei."));
    expect((await post([user("vendi 3 blusas por 50")], CHAVE)).status).toBe(200);
    expect(ativos()).toHaveLength(1);
  });

  test("timeout DEPOIS de gravar entrada de estoque: 200 com 'Fiz isto...' e o reenvio não duplica", async () => {
    await ligarEstoque();
    fila.push(
      chamar("registrar_entrada_estoque", { data: hojeBR(), itens: [{ produto: "blusa", tamanho: "M", quantidade: 10 }] }),
      new Error("timeout do modelo"),
    );
    const a = await post([user("chegaram 10 blusas M")], CHAVE);
    expect(a.status).toBe(200);
    const corpoA = await a.json();
    expect(corpoA.resposta).toMatch(/^Fiz isto, mas não consegui terminar: entrada no estoque/);
    expect(corpoA.gravado[0]).toMatch(/^Gravado: entrada no estoque/);

    // A tela reenvia (a mesma mensagem, a mesma chave): não pode entrar mais 10.
    const b = await post([user("chegaram 10 blusas M")], CHAVE);
    expect(b.status).toBe(200);
    expect((await b.json()).resposta).toBe(corpoA.resposta);
    expect(create).toHaveBeenCalledTimes(2);

    // Uma entrada só: o reenvio não registrou as 10 peças de novo.
    const estoque = estoqueDe(USUARIO_A);
    const pecas = (await estoque.listar()).flatMap((p) => p.pecas.map((x) => x.id));
    const entradas = (await estoque.movimentos(pecas, 100)).filter((m) => m.tipo === "entrada");
    expect(entradas).toHaveLength(1);
    expect(entradas[0].quantidade).toBe(10);
  });

  test("timeout depois de gravar uma venda: 200 com o que foi gravado, nunca 502", async () => {
    fila.push(chamar("registrar_lancamentos", venda(5000)), new Error("timeout do modelo"));
    const r = await post([user("vendi 3 blusas por 50")], CHAVE);
    expect(r.status).toBe(200);
    const corpo = await r.json();
    expect(corpo.resposta).toMatch(/^Fiz isto, mas não consegui terminar: venda 3 blusas/);
    expect(corpo.lancamentosCriados).toHaveLength(1);
  });

  test("falha só depois de LER (nada gravado): 502, e o reenvio roda de novo", async () => {
    fila.push(chamar("listar_ultimos", {}), new Error("caiu"));
    expect((await post([user("o que anotei?")], CHAVE)).status).toBe(502);
    fila.push(texto("Nada ainda."));
    expect((await post([user("o que anotei?")], CHAVE)).status).toBe(200);
  });
});
