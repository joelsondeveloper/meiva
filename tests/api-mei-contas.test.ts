import { beforeEach, describe, expect, test, vi } from "vitest";
import { POST as consultar, DELETE as apagar } from "@/app/api/mei/cnpj/route";
import { POST as confirmar } from "@/app/api/mei/cnpj/confirmar/route";
import { POST as lembretes } from "@/app/api/contas/lembretes/route";
import { POST as responder } from "@/app/api/contas/lembretes/[id]/route";
import { POST as conta } from "@/app/api/contas/[id]/route";
import { criarServicoHabilidades } from "@/lib/habilidades/servico";
import { limparCacheConsulta } from "@/lib/mei/consulta";
import { rateLimitCnpj, rateLimitHabilidades } from "@/lib/rate-limit";
import { contasDe, contextoFalso, habilidadesDe, meiDe, reiniciarSessao, repoDe, sessaoFalsa, USUARIO_A, USUARIO_B } from "./helpers/sessao";
import { PARAMETROS_2026 } from "./fixtures/parametros-mei";

vi.mock("@/lib/auth/contexto", async (original) => ({
  ...(await original<typeof import("@/lib/auth/contexto")>()),
  contextoDaRequisicao: async () => (await import("./helpers/sessao")).contextoFalso(),
}));

const MEI = "48273159000106";
const req = (corpo?: unknown, method = "POST") =>
  new Request("http://localhost/api", {
    method,
    headers: { "Content-Type": "application/json" },
    ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
  });
const com = (id: string) => ({ params: Promise.resolve({ id }) }) as never;

/** Resposta da BrasilAPI com dados que nunca podem ser guardados. */
const brasilApi = {
  cnpj: MEI,
  razao_social: "CIDA DOCES LTDA",
  cnae_fiscal: 4721104,
  cnae_fiscal_descricao: "Comércio varejista de doces",
  data_inicio_atividade: "2019-03-11",
  opcao_pelo_mei: true,
  data_opcao_pelo_mei: "2019-03-11",
  logradouro: "RUA SECRETA",
  email: "cida@exemplo.com",
  ddd_telefone_1: "1199999999",
  qsa: [{ nome_socio: "MARIA SOCIA" }],
};

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  reiniciarSessao();
  sessaoFalsa.parametros = [PARAMETROS_2026];
  sessaoFalsa.agora = () => new Date("2026-12-05T15:00:00.000Z");
  rateLimitCnpj.limpar();
  rateLimitHabilidades.limpar();
  limparCacheConsulta();
  fetchMock = vi.fn(async () => new Response(JSON.stringify(brasilApi), { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
});

describe("CNPJ pelas rotas", () => {
  test("sem sessão: 401 e nenhuma consulta", async () => {
    sessaoFalsa.userId = null;
    expect((await consultar(req({ cnpj: MEI }))).status).toBe(401);
    expect((await confirmar(req({ cnpj: MEI }))).status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test("consulta mostra só o necessário e não guarda nada", async () => {
    const r = await (await consultar(req({ cnpj: "48.273.159/0001-06" }))).json();
    expect(r).toMatchObject({ ok: true, empresa: { nomeEmpresarial: "CIDA DOCES LTDA", meiOptante: true, atividadeTipo: "comercio" } });
    expect(JSON.stringify(r)).not.toMatch(/SECRETA|SOCIA|cida@|1199999999/);
    expect((await meiDe(USUARIO_A).lerCampos()).cnpj).toBeNull();
  });

  test("falha na consulta: mensagem simples, sem travar", async () => {
    fetchMock.mockImplementation(async () => new Response("", { status: 503 }));
    expect(await (await consultar(req({ cnpj: MEI }))).json()).toEqual({
      ok: false,
      motivo: "indisponivel",
      mensagem: "Não consegui consultar agora. Quer tentar depois?",
    });
  });

  test("limite baixo de consultas por pessoa", async () => {
    for (let i = 0; i < 10; i++) expect((await consultar(req({ cnpj: MEI }))).status).toBe(200);
    expect((await consultar(req({ cnpj: MEI }))).status).toBe(429);
  });

  test("Sim: guarda SÓ os campos permitidos, liga MEI em dia e cria o DAS", async () => {
    expect((await confirmar(req({ cnpj: MEI }))).status).toBe(200);
    const campos = await meiDe(USUARIO_A).lerCampos();
    expect(campos).toEqual({
      cnpj: MEI,
      mei_optante: true,
      mei_desde: "2019-03-11",
      data_abertura: "2019-03-11",
      atividade_tipo: "comercio",
      cnpj_conferido_em: expect.any(String),
    });
    expect(await criarServicoHabilidades(habilidadesDe(USUARIO_A)).ligada("mei")).toBe(true);
    expect((await contasDe(USUARIO_A).listar()).map((c) => c.tipo)).toEqual(["das"]);
    // Nem o nome da empresa fica guardado.
    expect(JSON.stringify(campos)).not.toContain("CIDA");
  });

  test("não é MEI: guarda que não é, não liga nada", async () => {
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ ...brasilApi, opcao_pelo_mei: false }), { status: 200 }));
    expect((await confirmar(req({ cnpj: MEI }))).status).toBe(200);
    expect(await meiDe(USUARIO_A).lerCampos()).toMatchObject({ mei_optante: false });
    expect(await criarServicoHabilidades(habilidadesDe(USUARIO_A)).ligada("mei")).toBe(false);
  });

  test("apagar o CNPJ limpa tudo o que veio dele", async () => {
    await confirmar(req({ cnpj: MEI }));
    expect((await apagar(req(undefined, "DELETE"))).status).toBe(200);
    expect(await meiDe(USUARIO_A).lerCampos()).toMatchObject({ cnpj: null, mei_optante: null, data_abertura: null });
  });
});

describe("contas pelas rotas", () => {
  async function ligarContas() {
    await criarServicoHabilidades(habilidadesDe(USUARIO_A)).ligar("contas", "menu");
    const ctx = contextoFalso()!;
    sessaoFalsa.agora = () => new Date("2026-11-10T15:00:00.000Z");
    const c = await ctx.contas.cadastrar({ nome: "Aluguel", valor: 80000, dia: 5, forma: "pix" });
    sessaoFalsa.agora = () => new Date("2026-12-05T15:00:00.000Z");
    return c;
  }

  test("função desligada: 403; lembretes vazios", async () => {
    expect((await conta(req({ acao: "encerrar" }), com("00000000-0000-4000-8000-000000000001"))).status).toBe(403);
    expect(await (await lembretes()).json()).toEqual({ lembretes: [] });
  });

  test("lembrete de hoje: Paguei anota uma vez; tocar de novo dá 409", async () => {
    await ligarContas();
    const { lembretes: [l] } = await (await lembretes()).json();
    expect(l.dados.texto.replace(/\s/g, " ")).toBe("Hoje vence aluguel, R$ 800,00. Já pagou?");
    const r1 = await responder(req({ acao: "paguei" }), com(l.id));
    expect(r1.status).toBe(200);
    expect((await r1.json()).lancamento).toMatchObject({ valor_centavos: 80000, tipo: "saida" });
    expect((await responder(req({ acao: "paguei" }), com(l.id))).status).toBe(409);
    expect((await repoDe(USUARIO_A).listar()).filter((x) => x.tipo === "saida")).toHaveLength(1);
  });

  test("conta de outra pessoa não é achada", async () => {
    const c = await ligarContas();
    sessaoFalsa.userId = USUARIO_B;
    await criarServicoHabilidades(habilidadesDe(USUARIO_B)).ligar("contas", "menu");
    expect((await conta(req({ acao: "pagar" }), com(c.id))).status).toBe(404);
  });
});
