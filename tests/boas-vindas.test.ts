import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  avancarBoasVindas,
  concluirPelaAnotacao,
  lerRespostaFiado,
  lerRespostaMei,
  limparNome,
  limparSegmento,
  mostrarBoasVindas,
  primeiroNome,
  ROTEIRO,
} from "@/lib/habilidades/boas-vindas";
import { marcosCompletos, marcosDasChamadas, marcosFeitos } from "@/lib/habilidades/marcos";
import { PERFIL_NOVO, type Perfil } from "@/lib/habilidades/tipos";

vi.mock("@/lib/auth/contexto", async (original) => ({
  ...(await original<typeof import("@/lib/auth/contexto")>()),
  contextoDaRequisicao: async () => (await import("./helpers/sessao")).contextoFalso(),
}));
const { reiniciarSessao, sessaoFalsa, habilidadesDe, USUARIO_A, USUARIO_B } = await import("./helpers/sessao");
const { rateLimitHabilidades } = await import("@/lib/rate-limit");
const rotaBoasVindas = await import("@/app/api/boas-vindas/route");
const rotaPerfil = await import("@/app/api/perfil/route");
const rotaHabilidade = await import("@/app/api/habilidades/[id]/route");
const rotaAberta = await import("@/app/api/habilidades/[id]/aberta/route");
const rotaSugestoes = await import("@/app/api/sugestoes/route");
const rotaPreferencias = await import("@/app/api/preferencias/route");
const { fingirNaoPronta } = await import("./helpers/catalogo");

const T = "2026-03-10T18:00:00.000Z";
const perfil = (p: Partial<Perfil> = {}): Perfil => ({ ...PERFIL_NOVO, ...p });

describe("textos das boas-vindas", () => {
  test("nome falado ou escrito", () => {
    expect(limparNome("Meu nome é ana paula.")).toBe("Ana Paula");
    expect(limparNome("oi, me chamo Maria da Silva")).toBe("Maria da Silva");
    expect(limparNome("  joão ")).toBe("João");
    expect(primeiroNome("Maria da Silva")).toBe("Maria");
  });

  test("o que vende", () => {
    expect(limparSegmento("eu vendo roupa feminina")).toBe("Roupa feminina");
    expect(limparSegmento("Comida")).toBe("Comida");
  });

  test("resposta ao fiado em texto ou voz", () => {
    expect(lerRespostaFiado("Sim")).toBe("sim");
    expect(lerRespostaFiado("vendo sim, bastante")).toBe("sim");
    expect(lerRespostaFiado("às vezes")).toBe("as_vezes");
    expect(lerRespostaFiado("de vez em quando")).toBe("as_vezes");
    expect(lerRespostaFiado("não")).toBe("nao");
    expect(lerRespostaFiado("nunca vendo fiado")).toBe("nao");
    expect(lerRespostaFiado("banana")).toBeNull();
  });
});

describe("passos das boas-vindas", () => {
  test("caminho completo: 1 → 2 → 3 → 4 → 5", () => {
    let p = perfil();
    expect(mostrarBoasVindas(p)).toBe(true);
    const r1 = avancarBoasVindas(p, { acao: "entendi" }, T);
    expect(r1).toEqual({ campos: { boas_vindas_passo: 2 }, ligarFiado: false });
    p = { ...p, ...("campos" in r1 ? r1.campos : {}) };
    const r2 = avancarBoasVindas(p, { acao: "nome", nome: "me chamo ana" }, T);
    expect(r2).toEqual({ campos: { nome: "Ana", boas_vindas_passo: 3 }, ligarFiado: false });
    p = { ...p, ...("campos" in r2 ? r2.campos : {}) };
    const r3 = avancarBoasVindas(p, { acao: "segmento", segmento: "Roupas" }, T);
    p = { ...p, ...("campos" in r3 ? r3.campos : {}) };
    expect(p.boas_vindas_passo).toBe(4);
    expect(avancarBoasVindas(p, { acao: "fiado", resposta: "as_vezes" }, T)).toEqual({
      campos: { boas_vindas_passo: 5 },
      ligarFiado: true,
    });
    expect(avancarBoasVindas(p, { acao: "fiado", resposta: "nao" }, T)).toMatchObject({ ligarFiado: false });
  });

  test("passo do CNPJ (5): Não tenho MEI e Depois seguem para o teste (6), sem ligar nada", () => {
    const p = perfil({ boas_vindas_passo: 5 });
    expect(avancarBoasVindas(p, { acao: "mei", resposta: "nao_tenho" }, T)).toEqual({ campos: { boas_vindas_passo: 6 }, ligarFiado: false });
    expect(avancarBoasVindas(p, { acao: "mei", resposta: "depois" }, T)).toEqual({ campos: { boas_vindas_passo: 6 }, ligarFiado: false });
    // Antes da hora é recusado; depois, toque duplo não muda nada.
    expect(avancarBoasVindas(perfil({ boas_vindas_passo: 4 }), { acao: "mei", resposta: "depois" }, T)).toMatchObject({ erro: expect.any(String) });
    expect(avancarBoasVindas(perfil({ boas_vindas_passo: 6 }), { acao: "mei", resposta: "depois" }, T)).toEqual({ campos: {}, ligarFiado: false });
  });

  test("resposta ao passo do CNPJ em texto ou voz", () => {
    expect(lerRespostaMei("não tenho")).toBe("nao_tenho");
    expect(lerRespostaMei("depois")).toBe("depois");
    expect(lerRespostaMei("banana")).toBeNull();
  });

  test("toque duplo num passo que já passou não muda nada; passo futuro é recusado", () => {
    expect(avancarBoasVindas(perfil({ boas_vindas_passo: 3 }), { acao: "entendi" }, T)).toEqual({ campos: {}, ligarFiado: false });
    expect(avancarBoasVindas(perfil(), { acao: "fiado", resposta: "sim" }, T)).toMatchObject({ erro: expect.any(String) });
  });

  test("pular conclui em qualquer passo; depois de concluídas nunca se repetem", () => {
    expect(avancarBoasVindas(perfil({ boas_vindas_passo: 2 }), { acao: "pular" }, T)).toEqual({
      campos: { boas_vindas_concluida_em: T, boas_vindas_passo: 6 },
      ligarFiado: false,
    });
    const feita = perfil({ boas_vindas_concluida_em: T, boas_vindas_passo: 6 });
    expect(mostrarBoasVindas(feita)).toBe(false);
    expect(avancarBoasVindas(feita, { acao: "entendi" }, T)).toEqual({ campos: {}, ligarFiado: false });
    expect(avancarBoasVindas(feita, { acao: "pular" }, T)).toEqual({ campos: {}, ligarFiado: false });
  });

  test("a primeira anotação confirmada conclui", () => {
    expect(concluirPelaAnotacao(perfil({ boas_vindas_passo: 6 }), true, T)).toEqual({ boas_vindas_concluida_em: T, boas_vindas_passo: 6 });
    expect(concluirPelaAnotacao(perfil({ boas_vindas_passo: 6 }), false, T)).toBeNull();
    expect(concluirPelaAnotacao(perfil({ boas_vindas_concluida_em: T }), true, T)).toBeNull();
  });
});

describe("marcos", () => {
  const registrar = (natureza: string) => ({
    nome: "registrar_lancamentos",
    resultado: { criados: [{ natureza, valor_centavos: 100 }] },
  });

  test("marcam sozinhos pelo uso real, uma vez só", () => {
    const m1 = marcosDasChamadas({}, [registrar("venda")], T);
    expect(m1).toEqual({ primeira_venda: T });
    expect(marcosDasChamadas(m1!, [registrar("venda")], "2026-03-11T00:00:00.000Z")).toBeNull();
    const m2 = marcosDasChamadas(m1!, [registrar("despesa"), { nome: "consultar_resumo", resultado: { saldo: 1 } }], T);
    expect(marcosFeitos(m2!)).toBe(3);
    expect(marcosCompletos(m2!)).toBe(true);
  });

  test("ferramenta com erro não marca", () => {
    expect(marcosDasChamadas({}, [{ nome: "consultar_resumo", resultado: { erro: "x" } }], T)).toBeNull();
    expect(marcosDasChamadas({}, [{ nome: "registrar_lancamentos", resultado: { erro: "x" } }], T)).toBeNull();
  });
});

// --- rotas ----------------------------------------------------------------

const post = (url: string, corpo?: unknown) =>
  new Request(`http://localhost${url}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  });
const boasVindas = (corpo: unknown) => rotaBoasVindas.POST(post("/api/boas-vindas", corpo));
const params = (id: string) => ({ params: Promise.resolve({ id }) });

beforeEach(() => {
  reiniciarSessao();
  rateLimitHabilidades.limpar();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("rotas de boas-vindas e habilidades", () => {
  test("todas exigem sessão (401)", async () => {
    sessaoFalsa.userId = null;
    const respostas = await Promise.all([
      rotaPerfil.GET(new Request("http://localhost/api/perfil")),
      boasVindas({ acao: "entendi" }),
      rotaHabilidade.POST(post("/api/habilidades/fiado", { acao: "ligar" }), params("fiado")),
      rotaAberta.POST(post("/api/habilidades/fiado/aberta"), params("fiado")),
      rotaSugestoes.POST(post("/api/sugestoes", { habilidade: "fiado", aceitou: true })),
      rotaPreferencias.POST(post("/api/preferencias", { sugestoes: false })),
    ]);
    expect(respostas.map((r) => r.status)).toEqual([401, 401, 401, 401, 401, 401]);
  });

  test("passos pela API, retomando de onde parou, com o fiado ligado no Sim", async () => {
    expect((await (await rotaPerfil.GET(new Request("http://localhost/api/perfil"))).json()).perfil.boas_vindas_passo).toBe(1);
    await boasVindas({ acao: "entendi" });
    await boasVindas({ acao: "nome", nome: "Ana" });
    // "Fechou o app" aqui: o perfil guarda o passo.
    const meio = await (await rotaPerfil.GET(new Request("http://localhost/api/perfil"))).json();
    expect(meio.perfil).toMatchObject({ nome: "Ana", boas_vindas_passo: 3, boas_vindas_concluida_em: null });
    await boasVindas({ acao: "segmento", segmento: "Roupas" });
    const fim = await (await boasVindas({ acao: "fiado", resposta: "sim" })).json();
    expect(fim.perfil).toMatchObject({ segmento: "Roupas", boas_vindas_passo: 5 });
    expect(fim.habilidades[0]).toMatchObject({ id: "fiado", ligada: true, novo: true });
    expect((await habilidadesDe(USUARIO_A).listar())[0]).toMatchObject({ origem: "boas_vindas" });
  });

  test("fora de ordem: 400 com mensagem; pular conclui e não repete", async () => {
    const r = await boasVindas({ acao: "fiado", resposta: "sim" });
    expect(r.status).toBe(400);
    expect((await r.json()).error).toBe("Responda a pergunta de agora primeiro.");
    const pulou = await (await boasVindas({ acao: "pular" })).json();
    expect(pulou.perfil.boas_vindas_concluida_em).not.toBeNull();
    const depois = await (await boasVindas({ acao: "entendi" })).json();
    expect(depois.perfil.boas_vindas_passo).toBe(6);
  });

  test("ligar e desligar pelo menu; o selo some ao abrir a aba", async () => {
    const ligado = await (await rotaHabilidade.POST(post("/api/habilidades/fiado", { acao: "ligar" }), params("fiado"))).json();
    expect(ligado.habilidades[0]).toMatchObject({ ligada: true, novo: true });
    const aberta = await (await rotaAberta.POST(post("/api/habilidades/fiado/aberta"), params("fiado"))).json();
    expect(aberta.habilidades[0]).toMatchObject({ novo: false });
    const desligado = await (await rotaHabilidade.POST(post("/api/habilidades/fiado", { acao: "desligar" }), params("fiado"))).json();
    expect(desligado.habilidades[0]).toMatchObject({ ligada: false });
    expect((await habilidadesDe(USUARIO_A).listar())[0]).toMatchObject({ origem: "menu" });
    expect((await rotaHabilidade.POST(post("/api/habilidades/agenda", { acao: "ligar" }), params("agenda"))).status).toBe(404);
    const desfazer = fingirNaoPronta("extrato_completo");
    try {
      expect((await rotaHabilidade.POST(post("/api/habilidades/extrato_completo", { acao: "ligar" }), params("extrato_completo"))).status).toBe(404);
    } finally {
      desfazer();
    }
    expect((await rotaHabilidade.POST(post("/api/habilidades/fiado", { acao: "apagar" }), params("fiado"))).status).toBe(400);
  });

  test("botões do cartão de sugestão e preferências", async () => {
    const sim = await (await rotaSugestoes.POST(post("/api/sugestoes", { habilidade: "fiado", aceitou: true }))).json();
    expect(sim.habilidades[0]).toMatchObject({ ligada: true });
    const prefs = await (await rotaPreferencias.POST(post("/api/preferencias", { sugestoes: false, marcosEscondidos: true }))).json();
    expect(prefs.perfil).toMatchObject({ sugestoes_ligadas: false, marcos: { escondido: true } });
    expect((await rotaPreferencias.POST(post("/api/preferencias", {}))).status).toBe(400);
  });

  test("cada conta mexe só no que é dela", async () => {
    await rotaHabilidade.POST(post("/api/habilidades/fiado", { acao: "ligar" }), params("fiado"));
    sessaoFalsa.userId = USUARIO_B;
    const b = await (await rotaPerfil.GET(new Request("http://localhost/api/perfil"))).json();
    expect(b.habilidades[0]).toMatchObject({ ligada: false });
    expect(await habilidadesDe(USUARIO_B).listar()).toEqual([]);
  });
});

describe("texto do Fiados ligado", () => {
  test("serve para celular e computador (não cita lado da tela)", () => {
    expect(ROTEIRO.fiadoLigadoAba).toBe("A aba Fiados apareceu junto com as outras abas.");
    expect(ROTEIRO.fiadoLigadoAba).not.toMatch(/esquerda|direita|embaixo/i);
  });
});
