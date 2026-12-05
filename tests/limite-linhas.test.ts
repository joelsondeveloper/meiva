import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { executarFerramenta, type ContextoFerramentas } from "@/lib/agente/ferramentas";
import { hojeBR } from "@/lib/datas";
import { somarDias } from "@/lib/dados/periodo";
import { agruparPorDia, montarExtrato, trocarNosDias } from "@/lib/extrato/extrato";
import { lerFiltros } from "@/lib/extrato/filtros";
import { montarMensagemCobranca } from "@/lib/fiados/cobranca";
import type { Lancamento } from "@/lib/interpreter/schema";
import { lerEmLotes, TAMANHO_DO_LOTE } from "@/lib/lancamentos/lotes";
import { criarRepositorioSupabase, RepositoryError } from "@/lib/lancamentos/repository";
import { resumoDoDia } from "@/lib/lancamentos/resumo";

/**
 * O corte de 1000 linhas: com mais lançamentos que isso, as somas continuam
 * certas e as listas continuam completas. O repositório em memória tem o mesmo
 * contrato do Supabase; as somas do banco são testadas em supabase/tests/somas.sql.
 */

vi.mock("@/lib/auth/contexto", async (original) => ({
  ...(await original<typeof import("@/lib/auth/contexto")>()),
  contextoDaRequisicao: async () => (await import("./helpers/sessao")).contextoFalso(),
}));

const { reiniciarSessao, repoDe, contextoFalso, USUARIO_A, USUARIO_B } = await import("./helpers/sessao");
const rotaCsv = await import("@/app/api/extrato/csv/route");

const HOJE = hojeBR();
const ONTEM = somarDias(HOJE, -1);

const lancamento = (p: Partial<Lancamento> = {}): Lancamento => ({
  tipo: "entrada",
  natureza: "venda",
  valor_centavos: 100,
  descricao: "pudim",
  forma_pagamento: "pix",
  pessoa: null,
  data: ONTEM,
  ...p,
});
const vezes = (n: number, p: Partial<Lancamento> = {}) => Array.from({ length: n }, () => lancamento(p));
const despesa: Partial<Lancamento> = { tipo: "saida", natureza: "despesa", forma_pagamento: "dinheiro" };

/**
 * Conta A, em ordem de anotação: 1200 vendas e 1100 gastos ontem, 1050 fiados
 * da Marta, e por último (o que o corte perdia) o que foi anotado hoje.
 */
async function anotarMuito() {
  const a = repoDe(USUARIO_A);
  await a.inserir(vezes(1200));
  await a.inserir(vezes(1100, { ...despesa, descricao: "sacolas", valor_centavos: 30 }));
  await a.inserir(vezes(1050, { descricao: "brigadeiro", forma_pagamento: "fiado", pessoa: "Dona Márta", valor_centavos: 10 }));
  await a.inserir([
    lancamento({ natureza: "recebimento_fiado", pessoa: "Marta", valor_centavos: 3005, data: HOJE, descricao: "pagou" }),
    lancamento({ descricao: "bolo de cenoura", valor_centavos: 2500, forma_pagamento: "cartao", data: HOJE }),
  ]);
  const [anulado] = await a.inserir([lancamento({ valor_centavos: 999_999, data: HOJE })]);
  await a.anular(anulado.id);
  await repoDe(USUARIO_B).inserir(vezes(1500, { descricao: "pudim de B", valor_centavos: 77, data: HOJE }));
}

const CAIXA = 120_000 + 3005 + 2500 - 33_000;
const DEVE = 10_500 - 3005;

const ctx = (): ContextoFerramentas => ({ repo: contextoFalso()!.repo, hoje: HOJE });
const exec = (nome: string, args: unknown) => executarFerramenta(nome, JSON.stringify(args), ctx());
const filtros = (query = "") => lerFiltros(new URLSearchParams(`periodo=datas&de=${ONTEM}&ate=${HOJE}&${query}`), HOJE);

beforeEach(async () => {
  reiniciarSessao();
  await anotarMuito();
});

describe("mais de 1000 lançamentos", () => {
  test("saldo, dia, a receber e a lista de hoje", async () => {
    const { resumo, lancamentos } = await resumoDoDia(repoDe(USUARIO_A), HOJE);
    expect(resumo.saldoAcumulado).toBe(CAIXA);
    expect(resumo.dia).toMatchObject({ entradas: 5505, saidas: 0, saldo: 5505 });
    expect(resumo.aReceber).toEqual({ total: DEVE, porPessoa: [{ pessoa: "Marta", valor_centavos: DEVE }] });
    expect(lancamentos).toHaveLength(3);
  });

  test("totais do Resumo por período e por forma", async () => {
    const s = await repoDe(USUARIO_A).somarPeriodo(ONTEM, HOJE);
    expect(s.resumo).toMatchObject({ entradas: 125_505, saidas: 33_000, vendasFiado: 10_500, recebimentosFiado: 3005 });
    expect(s.quantidade).toBe(3352);
    expect(s.porForma).toEqual({ pix: 123_005, dinheiro: 0, cartao: 2500, outro: 0, sem_forma: 0 });
  });

  test("fiados: conta cada compra, o histórico vem inteiro e a cobrança fecha", async () => {
    const repo = repoDe(USUARIO_A);
    const [marta] = (await repo.aReceber()).porPessoa;
    expect(marta).toEqual({ chave: "marta", pessoa: "Marta", valor_centavos: DEVE, compras: 1050 });
    expect(await repo.listarFiadosDaPessoa("marta")).toHaveLength(1051);
    const conta = await repo.contaEmAberto("marta");
    // 3005 pagos quitam 300 compras e 5 centavos da seguinte.
    expect(conta).toMatchObject({ total: DEVE, quantidade: 750, abatido: 5, desde: ONTEM });
    expect(conta.recentes).toHaveLength(5);
    expect(montarMensagemCobranca({ pessoa: marta.pessoa, conta, hoje: HOJE })).toContain("e mais 745 compras");
  });

  test("extrato: totais do filtro inteiro, totais do dia e o dia sem partir", async () => {
    const p1 = await montarExtrato(repoDe(USUARIO_A), filtros());
    expect(p1.totais).toEqual({ entrou: 125_505, saiu: 33_000, saldo: 92_505, fiado: 10_500, quantidade: 3352 });
    expect(p1.dias.map((d) => d.data)).toEqual([HOJE, ONTEM]);
    expect(p1.dias[0].totais).toMatchObject({ entrou: 5505, quantidade: 2 });
    expect(p1.dias[1].totais).toMatchObject({ entrou: 120_000, saiu: 33_000, fiado: 10_500 });
    expect(p1.dias[1].lancamentos).toHaveLength(3350);

    const marta = await montarExtrato(repoDe(USUARIO_A), filtros("busca=marta&forma=fiado"));
    expect(marta.totais).toMatchObject({ fiado: 10_500, saldo: 0, quantidade: 1050 });
  });

  test("CSV sai completo, com o rodapé de tudo", async () => {
    const res = await rotaCsv.GET(new Request(`http://localhost/api/extrato/csv?periodo=datas&de=${ONTEM}&ate=${HOJE}`));
    const linhas = (await res.text()).trimEnd().split("\r\n");
    // Cabeçalho + 3353 anotações (com a anulada) + rodapé.
    expect(linhas).toHaveLength(3355);
    expect(linhas.some((l) => l.includes(";bolo de cenoura;"))).toBe(true);
    expect(linhas.at(-1)).toBe(";;Total (sem anuladas);;;;1255,05;330,00;105,00;");
  });

  test("ferramentas da Conversa: resumo, devedores e movimentações", async () => {
    expect((await exec("consultar_resumo", { de: ONTEM, ate: HOJE })).resultado).toMatchObject({
      quantidade_lancamentos: 3352,
      saldo: 92_505,
      a_receber: { total: DEVE },
    });
    expect((await exec("buscar_devedores", {})).resultado).toEqual({
      devedores: [{ pessoa: "Marta", valor_centavos: DEVE }],
      total: DEVE,
    });
    const r = (await exec("consultar_movimentacoes", { de: ONTEM, ate: HOJE })).resultado as {
      movimentacoes: { descricao: string }[];
    };
    expect(r).toMatchObject({ totais: { quantidade: 3352, saldo_centavos: 92_505 }, mais_antigas_fora_da_lista: 3337 });
    expect(r.movimentacoes).toHaveLength(15);
    expect(r.movimentacoes[0].descricao).toBe("bolo de cenoura");
  });
});

describe("acerto dos totais na tela, sem somar o dia de novo", () => {
  test("anular muda a linha e os totais só daquele dia", async () => {
    const repo = repoDe(USUARIO_A);
    const todos = await repo.listarExtrato(filtros());
    const dias = agruparPorDia(todos);
    const bolo = todos.find((l) => l.descricao === "bolo de cenoura")!;
    const novos = trocarNosDias(dias, [bolo], [(await repo.anular(bolo.id))!]);
    expect(novos[0].totais).toMatchObject({ entrou: 3005, quantidade: 1 });
    expect(novos[0].lancamentos.map((l) => l.id)).toEqual(dias[0].lancamentos.map((l) => l.id));
    expect(novos[1]).toBe(dias[1]);
  });
});

describe("leitura em lotes", () => {
  const linhas = Array.from({ length: 2345 }, (_, i) => ({ id: String(i) }));

  test("lê tudo, mesmo se o projeto cortar abaixo do lote", async () => {
    for (const maximo of [TAMANHO_DO_LOTE, 400]) {
      const lidas = await lerEmLotes(async (de, ate) => linhas.slice(de, Math.min(ate + 1, de + maximo)));
      expect(lidas).toHaveLength(2345);
    }
  });

  test("linha repetida entre lotes entra uma vez", async () => {
    const lotes = [[{ id: "1" }, { id: "2" }], [{ id: "2" }, { id: "3" }], []];
    expect(await lerEmLotes(async () => lotes.shift()!)).toEqual([{ id: "1" }, { id: "2" }, { id: "3" }]);
  });
});

describe("repositório do Supabase", () => {
  type Chamada = { funcao: string; args: Record<string, unknown> };

  /** Cliente falso que, como a Data API, nunca devolve mais de 1000 linhas. */
  function clienteFalso(total: number, resposta: { data: unknown; error: { message: string } | null }) {
    const chamadas: Chamada[] = [];
    const linhas = Array.from({ length: total }, (_, i) => ({ id: String(i) }));
    const consulta = () => {
      let faixa: [number, number] = [0, Number.MAX_SAFE_INTEGER];
      const q: Record<string, unknown> = {
        then: (ok: (v: unknown) => unknown) =>
          Promise.resolve({ data: linhas.slice(faixa[0], Math.min(faixa[1] + 1, faixa[0] + 1000)), error: null }).then(ok),
      };
      for (const m of ["select", "eq", "is", "gte", "lte", "order"]) q[m] = () => q;
      q.range = (de: number, ate: number) => ((faixa = [de, ate]), q);
      q.limit = (n: number) => ((faixa = [0, n - 1]), q);
      return q;
    };
    const cliente = {
      from: () => consulta(),
      rpc: (funcao: string, args: Record<string, unknown>) => {
        chamadas.push({ funcao, args });
        const linhasDaFuncao = funcao === "extrato_linhas" || funcao === "fiados_da_pessoa";
        return linhasDaFuncao ? consulta() : Promise.resolve(resposta);
      },
    } as unknown as SupabaseClient;
    return { repo: criarRepositorioSupabase(cliente, USUARIO_A), chamadas };
  }

  const vazio = { data: {}, error: null };

  test("as listas passam de 1000 linhas", async () => {
    const { repo } = clienteFalso(2500, vazio);
    expect(await repo.listar()).toHaveLength(2500);
    expect(await repo.listarExtrato(filtros())).toHaveLength(2500);
    expect(await repo.listarFiadosDaPessoa("marta")).toHaveLength(2500);
    expect(await repo.listarExtrato(filtros(), { limite: 15 })).toHaveLength(15);
  });

  test("as somas são funções do banco e nenhuma recebe user_id", async () => {
    const { repo, chamadas } = clienteFalso(0, vazio);
    await repo.somarPeriodo(undefined, HOJE);
    await repo.aReceber();
    await repo.contaEmAberto("marta");
    await repo.totaisDoExtrato(filtros("tipo=saiu"));
    await repo.paginaDoExtrato(filtros(), HOJE, 40);
    await repo.listarExtrato(filtros());
    await repo.listarFiadosDaPessoa("marta");
    expect(chamadas.map((c) => c.funcao)).toEqual([
      "resumo_do_periodo",
      "a_receber",
      "conta_em_aberto",
      "extrato_totais",
      "extrato_pagina",
      "extrato_linhas",
      "fiados_da_pessoa",
    ]);
    expect(chamadas[3].args).toEqual({ p_de: ONTEM, p_ate: HOJE, p_tipo: "saiu", p_formas: [], p_busca: "" });
    expect(JSON.stringify(chamadas)).not.toContain(USUARIO_A);
  });

  test("sem a migração, a soma falha em vez de mostrar zero", async () => {
    const { repo } = clienteFalso(0, { data: null, error: { message: "Could not find the function" } });
    await expect(repo.somarPeriodo(undefined, HOJE)).rejects.toThrow(RepositoryError);
    await expect(repo.aReceber()).rejects.toThrow(/Could not find the function/);
  });
});
