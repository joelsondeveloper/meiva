import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  executarFerramenta,
  type ContextoFerramentas,
} from "@/lib/agente/ferramentas";
import { hojeBR } from "@/lib/datas";
import { somarDias } from "@/lib/dados/periodo";
import { LINHAS_POR_PAGINA } from "@/lib/extrato/extrato";
import type { Lancamento } from "@/lib/interpreter/schema";

vi.mock("@/lib/auth/contexto", async (original) => ({
  ...(await original<typeof import("@/lib/auth/contexto")>()),
  contextoDaRequisicao: async () =>
    (await import("./helpers/sessao")).contextoFalso(),
}));

const {
  reiniciarSessao,
  sessaoFalsa,
  repoDe,
  habilidadesDe,
  contextoFalso,
  USUARIO_A,
  USUARIO_B,
} = await import("./helpers/sessao");
const rotaExtrato = await import("@/app/api/extrato/route");
const rotaCsv = await import("@/app/api/extrato/csv/route");

const HOJE = hojeBR();
const get = (rota: { GET: (r: Request) => Promise<Response> }, query = "") =>
  rota.GET(
    new Request(`http://localhost/api/extrato${query ? `?${query}` : ""}`),
  );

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

beforeEach(() => {
  reiniciarSessao();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("GET /api/extrato e /api/extrato/csv", () => {
  test("sem sessão: 401 nas duas", async () => {
    sessaoFalsa.userId = null;
    expect((await get(rotaExtrato)).status).toBe(401);
    expect((await get(rotaCsv)).status).toBe(401);
  });

  test("filtra, soma e separa as contas", async () => {
    await repoDe(USUARIO_A).inserir([
      venda({ valor_centavos: 5000 }),
      venda({
        tipo: "saida",
        natureza: "despesa",
        descricao: "gás",
        valor_centavos: 2000,
        forma_pagamento: "dinheiro",
      }),
      venda({
        descricao: "bolo",
        valor_centavos: 4000,
        forma_pagamento: "fiado",
        pessoa: "Marta",
      }),
    ]);
    await repoDe(USUARIO_B).inserir([
      venda({ descricao: "segredo da B", valor_centavos: 99900 }),
    ]);

    const tudo = await (await get(rotaExtrato)).json();
    expect(tudo.totais).toEqual({
      entrou: 5000,
      saiu: 2000,
      saldo: 3000,
      fiado: 4000,
      quantidade: 3,
    });
    expect(JSON.stringify(tudo)).not.toContain("segredo da B");

    const saiu = await (await get(rotaExtrato, "tipo=saiu")).json();
    expect(saiu.totais).toMatchObject({ entrou: 0, saiu: 2000, quantidade: 1 });
    const fiado = await (await get(rotaExtrato, "forma=fiado")).json();
    expect(
      fiado.dias[0].lancamentos.map((l: { descricao: string }) => l.descricao),
    ).toEqual(["bolo"]);

    const csv = await get(rotaCsv, "busca=gas");
    expect(csv.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(csv.headers.get("content-disposition")).toMatch(
      /^attachment; filename="meiva-extrato-.*\.csv"$/,
    );
    const bytes = new Uint8Array(await csv.arrayBuffer());
    // BOM do UTF-8 (sem ele o Excel estraga os acentos).
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const texto = new TextDecoder().decode(bytes);
    expect(texto).toContain(";gás;");
    expect(texto).not.toContain("pudim");
    expect(texto).not.toContain("segredo da B");
  });

  test("anulados aparecem (riscados) mas não somam", async () => {
    const [l] = await repoDe(USUARIO_A).inserir([
      venda({ valor_centavos: 5000 }),
    ]);
    await repoDe(USUARIO_A).anular(l.id);
    const r = await (await get(rotaExtrato)).json();
    expect(r.dias[0].lancamentos[0]).toMatchObject({
      id: l.id,
      anulado_em: expect.any(String),
    });
    expect(r.totais).toMatchObject({ entrou: 0, quantidade: 0 });
  });

  test("Carregar mais: dias inteiros, do mais novo para o mais antigo, até acabar", async () => {
    const dias = [0, 1, 2, 3].map((n) => somarDias(HOJE, -n));
    const porDia = Math.ceil(LINHAS_POR_PAGINA / 2);
    await repoDe(USUARIO_A).inserir(
      dias.flatMap((data) =>
        Array.from({ length: porDia }, () => venda({ data })),
      ),
    );

    const q = `periodo=datas&de=${dias[3]}&ate=${HOJE}`;
    const p1 = await (await get(rotaExtrato, q)).json();
    expect(p1.dias.map((d: { data: string }) => d.data)).toEqual([
      dias[0],
      dias[1],
    ]);
    expect(p1.proximo).toBe(dias[1]);
    expect(p1.totais.quantidade).toBe(porDia * 4);
    const p2 = await (
      await get(rotaExtrato, `${q}&antes=${p1.proximo}`)
    ).json();
    expect(p2.dias.map((d: { data: string }) => d.data)).toEqual([
      dias[2],
      dias[3],
    ]);
    expect(p2.proximo).toBeNull();
    // Cursor inválido é ignorado (volta ao começo), sem erro.
    expect((await get(rotaExtrato, `${q}&antes=ontem`)).status).toBe(200);
  });

  test("filtro inválido não dá erro: volta ao padrão", async () => {
    const r = await get(
      rotaExtrato,
      "periodo=xpto&tipo=1&forma=%3Cscript%3E&de=2026-99-99",
    );
    expect(r.status).toBe(200);
  });
});

describe("ferramenta consultar_movimentacoes", () => {
  const ctx = (): ContextoFerramentas => {
    const c = contextoFalso()!;
    return {
      repo: c.repo,
      hoje: HOJE,
      habilidades: { servico: c.habilidades, resposta: { sugeriu: false } },
    };
  };
  const exec = (args: unknown) =>
    executarFerramenta("consultar_movimentacoes", JSON.stringify(args), ctx());

  beforeEach(async () => {
    await repoDe(USUARIO_A).inserir([
      venda({ descricao: "bolo de cenoura", valor_centavos: 3000 }),
      venda({
        tipo: "saida",
        natureza: "despesa",
        descricao: "gás",
        valor_centavos: 12000,
        forma_pagamento: "pix",
      }),
      venda({
        tipo: "saida",
        natureza: "despesa",
        descricao: "luz",
        valor_centavos: 9000,
        forma_pagamento: "dinheiro",
      }),
    ]);
  });

  test("filtra por tipo e forma e devolve os totais", async () => {
    const r = await exec({
      de: somarDias(HOJE, -6),
      ate: HOJE,
      tipo: "saiu",
      formas: ["pix"],
    });
    expect(r.resultado).toMatchObject({
      totais: { saiu_centavos: 12000, entrou_centavos: 0, quantidade: 1 },
      movimentacoes: [expect.objectContaining({ descricao: "gás" })],
      extrato_ligado: false,
    });
    // Extrato desligado: sem botão.
    expect(r.efeitos.cartao).toBeUndefined();
  });

  test("com o Extrato ligado, a tela ganha o botão com os mesmos filtros", async () => {
    await habilidadesDe(USUARIO_A).salvar({
      habilidade: "extrato_completo",
      ligada: true,
      ligada_em: new Date().toISOString(),
      origem: "menu",
      recusas: 0,
      ultima_recusa_em: null,
      bloqueada_ate: null,
      ultima_sugestao_em: null,
      aba_aberta_em: null,
    });
    const r = await exec({
      de: somarDias(HOJE, -6),
      ate: HOJE,
      busca: "cenoura",
    });
    expect(r.resultado).toMatchObject({
      extrato_ligado: true,
      totais: { entrou_centavos: 3000 },
    });
    expect(r.efeitos.cartao).toEqual({
      tipo: "link",
      href: "/extrato?periodo=7dias&busca=cenoura",
      rotulo: "Ver no extrato",
    });
  });

  test("argumentos ruins voltam como erro para a IA", async () => {
    expect(
      (await exec({ de: HOJE, ate: somarDias(HOJE, -1) })).resultado,
    ).toMatchObject({ erro: expect.any(String) });
    expect(
      (await exec({ de: HOJE, ate: HOJE, formas: ["boleto"] })).resultado,
    ).toMatchObject({ erro: expect.any(String) });
  });
});
