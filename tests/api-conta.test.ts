import { beforeEach, describe, expect, test, vi } from "vitest";
import { executarFerramenta } from "@/lib/agente/ferramentas";
import { fraseDoQueSeraApagado } from "@/lib/conta/textos";
import { hojeBR } from "@/lib/datas";
import { somarDias } from "@/lib/dados/periodo";
import { mostrarBoasVindas } from "@/lib/habilidades/boas-vindas";
import { ehLinkDoCartao, LINK_SEUS_DADOS } from "@/lib/habilidades/cartao";
import type { Lancamento } from "@/lib/interpreter/schema";
import { rateLimitApagarConta, rateLimitZerar } from "@/lib/rate-limit";

vi.mock("@/lib/auth/contexto", async (original) => ({
  ...(await original<typeof import("@/lib/auth/contexto")>()),
  contextoDaRequisicao: async () => (await import("./helpers/sessao")).contextoFalso(),
}));

const { reiniciarSessao, sessaoFalsa, repoDe, habilidadesDe, USUARIO_A, USUARIO_B } = await import("./helpers/sessao");
const rotaResumo = await import("@/app/api/conta/route");
const rotaCsv = await import("@/app/api/conta/csv/route");
const rotaZerar = await import("@/app/api/conta/zerar/route");
const rotaApagar = await import("@/app/api/conta/apagar/route");
const rotaPerfil = await import("@/app/api/perfil/route");

const HOJE = hojeBR();
const venda = (p: Partial<Lancamento> = {}): Lancamento => ({
  tipo: "entrada",
  natureza: "venda",
  valor_centavos: 1000,
  descricao: "pudim",
  forma_pagamento: "pix",
  pessoa: null,
  data: HOJE,
  ...p,
});

type Rota = { POST: (r: Request) => Promise<Response> };
const post = (rota: Rota, corpo: unknown = { confirmo: true }) =>
  rota.POST(
    new Request("http://localhost/api/conta/x", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: typeof corpo === "string" ? corpo : JSON.stringify(corpo),
    }),
  );

/** Duas contas com anotações, perfil concluído, função ligada e sugestão. */
async function popular() {
  for (const id of [USUARIO_A, USUARIO_B]) {
    await repoDe(id).inserir([venda(), venda({ forma_pagamento: "fiado", pessoa: "Marta" })]);
    const h = habilidadesDe(id);
    await h.salvarPerfil({ nome: "Cida", boas_vindas_concluida_em: "2026-11-01T00:00:00.000Z", boas_vindas_passo: 5 });
    await h.salvar({
      habilidade: "fiado",
      ligada: true,
      ligada_em: null,
      origem: "menu",
      recusas: 0,
      ultima_recusa_em: null,
      bloqueada_ate: null,
      ultima_sugestao_em: null,
      aba_aberta_em: null,
    });
    await h.registrarSugestao("extrato_completo", "2026-11-01T00:00:00.000Z");
  }
}

const dadosDe = async (id: string) => ({
  lancamentos: (await repoDe(id).listar({ incluirAnulados: true })).length,
  perfil: await habilidadesDe(id).lerPerfil(),
  habilidades: (await habilidadesDe(id).listar()).length,
  sugestoes: habilidadesDe(id).registro().length,
});

const VAZIO = { lancamentos: 0, perfil: null, habilidades: 0, sugestoes: 0 };

beforeEach(async () => {
  reiniciarSessao();
  rateLimitZerar.limpar();
  rateLimitApagarConta.limpar();
  vi.spyOn(console, "error").mockImplementation(() => {});
  await popular();
});

describe("rotas da conta", () => {
  test("sem sessão: 401 nas quatro, e nada some", async () => {
    sessaoFalsa.userId = null;
    expect((await rotaResumo.GET()).status).toBe(401);
    expect((await rotaCsv.GET()).status).toBe(401);
    expect((await post(rotaZerar)).status).toBe(401);
    expect((await post(rotaApagar)).status).toBe(401);
    expect((await dadosDe(USUARIO_A)).lancamentos).toBe(2);
  });

  test.each([
    ["com user_id de outra pessoa", { confirmo: true, user_id: USUARIO_B }],
    ["com userId", { confirmo: true, userId: USUARIO_B }],
    ["sem confirmação", {}],
    ["confirmação falsa", { confirmo: false }],
    ["texto que não é JSON", "apaga"],
    ["vazio", ""],
  ])("recusa o pedido %s (400) e não apaga nada de ninguém", async (_nome, corpo) => {
    expect((await post(rotaZerar, corpo)).status).toBe(400);
    expect((await post(rotaApagar, corpo)).status).toBe(400);
    expect((await dadosDe(USUARIO_A)).lancamentos).toBe(2);
    expect((await dadosDe(USUARIO_B)).lancamentos).toBe(2);
    expect(sessaoFalsa.userId).toBe(USUARIO_A);
  });

  test("zerar apaga só a conta da sessão, mantém o login e deixa as boas-vindas pendentes", async () => {
    const antesB = await dadosDe(USUARIO_B);
    const res = await post(rotaZerar);
    expect(res.status).toBe(200);
    expect(await dadosDe(USUARIO_A)).toEqual(VAZIO);
    expect(await dadosDe(USUARIO_B)).toEqual(antesB);
    expect(sessaoFalsa.userId).toBe(USUARIO_A);

    const visao = await (await rotaPerfil.GET(new Request("http://localhost/api/perfil"))).json();
    expect(mostrarBoasVindas(visao.perfil)).toBe(true);
    expect(visao.perfil.boas_vindas_passo).toBe(1);
    expect(visao.habilidades.find((h: { id: string }) => h.id === "fiado").ligada).toBe(false);
  });

  test("zerar não renova a cota do dia", async () => {
    reiniciarSessao({ mensagens: 1, audios: 1 });
    const a = sessaoFalsa.cotas.paraUsuario(USUARIO_A);
    await a.consumir("mensagens");
    await a.consumir("audios");
    expect((await post(rotaZerar)).status).toBe(200);
    expect((await a.consumir("mensagens")).ok).toBe(false);
    expect((await a.consumir("audios")).ok).toBe(false);
  });

  // Limitação conhecida: no banco o uso_diario some por cascade junto com a conta.
  test("apagar a conta leva junto o uso do dia, só o dela", async () => {
    reiniciarSessao({ mensagens: 1, audios: 1 });
    const a = sessaoFalsa.cotas.paraUsuario(USUARIO_A);
    const b = sessaoFalsa.cotas.paraUsuario(USUARIO_B);
    await a.consumir("mensagens");
    await b.consumir("mensagens");
    await post(rotaApagar);
    expect((await a.consumir("mensagens")).ok).toBe(true);
    expect((await b.consumir("mensagens")).ok).toBe(false);
  });

  test("apagar tira tudo, encerra a sessão e não toca na outra conta", async () => {
    const antesB = await dadosDe(USUARIO_B);
    expect((await post(rotaApagar)).status).toBe(200);
    expect(sessaoFalsa.userId).toBeNull();
    expect((await rotaResumo.GET()).status).toBe(401);
    expect(await dadosDe(USUARIO_A)).toEqual(VAZIO);
    expect(await dadosDe(USUARIO_B)).toEqual(antesB);
  });

  test("limite baixo: 3 por hora por pessoa", async () => {
    for (let i = 0; i < 3; i++) expect((await post(rotaZerar)).status).toBe(200);
    const quarta = await post(rotaZerar);
    expect(quarta.status).toBe(429);
    expect(quarta.headers.get("retry-after")).toBeTruthy();
    sessaoFalsa.userId = USUARIO_B;
    expect((await post(rotaZerar)).status).toBe(200);
  });

  test("resumo conta tudo o que será apagado; fiado anulado não conta como fiado", async () => {
    const repo = repoDe(USUARIO_A);
    const [fiado] = await repo.inserir([venda({ forma_pagamento: "fiado", pessoa: "João" })]);
    await repo.anular(fiado.id);
    expect(await (await rotaResumo.GET()).json()).toEqual({ anotacoes: 3, fiados: 1, produtos: 0 });
  });

  test("CSV traz tudo, de qualquer data, só da própria conta", async () => {
    await repoDe(USUARIO_A).inserir([venda({ descricao: "muito antigo", data: somarDias(HOJE, -900) })]);
    await repoDe(USUARIO_B).inserir([venda({ descricao: "segredo da B" })]);
    const res = await rotaCsv.GET();
    expect(res.headers.get("content-disposition")).toContain("meiva-meus-dados-");
    const csv = await res.text();
    expect(csv).toContain("muito antigo");
    expect(csv).not.toContain("segredo da B");
  });
});

describe("pelo chat", () => {
  test("onde_apagar_dados não apaga nada e mostra o link para Seus dados", async () => {
    const repo = repoDe(USUARIO_A);
    const r = await executarFerramenta("onde_apagar_dados", "{}", { repo, hoje: HOJE });
    expect(r.resultado).toMatchObject({ apagou: false, onde: "Mais > Seus dados" });
    expect(r.efeitos.cartao).toEqual({ tipo: "link", href: LINK_SEUS_DADOS, rotulo: "Abrir Seus dados" });
    expect(await dadosDe(USUARIO_A)).toMatchObject({ lancamentos: 2, habilidades: 1 });
  });

  test("o cartão aceita só os links do app", () => {
    expect(ehLinkDoCartao(LINK_SEUS_DADOS)).toBe(true);
    expect(ehLinkDoCartao("/extrato?tipo=saiu")).toBe(true);
    expect(ehLinkDoCartao("/ferramentas#outra")).toBe(false);
    expect(ehLinkDoCartao("https://exemplo.com/ferramentas#seus-dados")).toBe(false);
    expect(ehLinkDoCartao("/api/conta/apagar")).toBe(false);
  });
});

describe("frase da primeira tela", () => {
  test("com números, no singular e no plural", () => {
    expect(fraseDoQueSeraApagado({ anotacoes: 128, fiados: 12, produtos: 30 })).toBe(
      "Vou apagar 128 anotações, 12 fiados e 30 produtos.",
    );
    expect(fraseDoQueSeraApagado({ anotacoes: 1, fiados: 1, produtos: 0 })).toBe("Vou apagar 1 anotação e 1 fiado.");
    expect(fraseDoQueSeraApagado({ anotacoes: 0, fiados: 0, produtos: 0 })).toMatch(/ainda não tem anotações/);
    expect(fraseDoQueSeraApagado(null)).not.toMatch(/\d/);
  });
});
