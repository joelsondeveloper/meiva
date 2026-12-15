import { describe, expect, test, vi } from "vitest";
import type OpenAI from "openai";
import { agente } from "@/lib/agente/agente";
import { RepositorioMemoria } from "@/lib/agente/repositorio-memoria";
import { vencimentoNoMes } from "@/lib/contas/datas";
import { criarRepositorioContasMemoria } from "@/lib/contas/repositorio-memoria";
import { criarServicoContas, NOME_DAS } from "@/lib/contas/servico";
import type { ParametrosMei } from "@/lib/mei/parametros";
import { PARAMETROS_2026, PARAMETROS_FICTICIOS_2030 } from "./fixtures/parametros-mei";

/** Relógio que o teste avança. */
function relogio(iso: string) {
  let agora = new Date(iso);
  return { agora: () => agora, ir: (novo: string) => (agora = new Date(novo)) };
}

function montar(inicio: string, parametros: ParametrosMei[] = [PARAMETROS_2026]) {
  const r = relogio(inicio);
  const lancamentos = new RepositorioMemoria();
  const repo = criarRepositorioContasMemoria(lancamentos, { agora: r.agora });
  const contas = criarServicoContas(
    repo,
    { parametros: async (ano) => parametros.find((p) => p.ano === ano) ?? null, atividade: async () => "comercio" },
    { agora: r.agora },
  );
  return { r, lancamentos, repo, contas };
}

const saidas = async (repo: RepositorioMemoria) => (await repo.listar({ incluirAnulados: true })).filter((l) => l.tipo === "saida");

describe("cadastro", () => {
  test("cadastra com valor fixo, recusa nome repetido e dia inválido", async () => {
    const { contas } = montar("2026-12-01T15:00:00Z");
    const c = await contas.cadastrar({ nome: "aluguel", valor: 80000, dia: 5, forma: "pix" });
    expect(c).toMatchObject({ nome: "Aluguel", valor_centavos: 80000, dia_vencimento: 5, tipo: "conta", ativa: true });
    await expect(contas.cadastrar({ nome: "Aluguel ", valor: 1, dia: 5, forma: null })).rejects.toThrow(/Já existe/);
    await expect(contas.cadastrar({ nome: "Água", valor: null, dia: 0, forma: null })).rejects.toThrow(/1 a 31/);
  });

  test("dia 31 em fevereiro vence no último dia do mês", async () => {
    expect(vencimentoNoMes("2026-02", 31)).toBe("2026-02-28");
    expect(vencimentoNoMes("2028-02", 30)).toBe("2028-02-29");
    expect(vencimentoNoMes("2026-04", 31)).toBe("2026-04-30");
    const { contas, r } = montar("2026-01-20T15:00:00Z");
    await contas.cadastrar({ nome: "Fornecedor", valor: 5000, dia: 31, forma: "pix" });
    r.ir("2026-02-28T15:00:00Z");
    const fev = (await contas.ocorrencias()).find((o) => o.competencia === "2026-02")!;
    expect(fev).toMatchObject({ vence: "2026-02-28", estado: "hoje" });
  });
});

describe("pagar", () => {
  test("uma vez por mês: pagar de novo não duplica a saída", async () => {
    const { contas, lancamentos } = montar("2026-12-05T15:00:00Z");
    const c = await contas.cadastrar({ nome: "Aluguel", valor: 80000, dia: 5, forma: "pix" });
    const r1 = await contas.pagar(c);
    expect(r1).toMatchObject({ ok: true, competencia: "2026-12", jaPago: false });
    if (r1.ok) expect(r1.lancamento).toMatchObject({ tipo: "saida", natureza: "despesa", valor_centavos: 80000, descricao: "Aluguel", forma_pagamento: "pix" });
    expect(await contas.pagar(c)).toMatchObject({ ok: false, motivo: "ja_pago" });
    expect(await saidas(lancamentos)).toHaveLength(1);
  });

  test("idempotente no repositório: a mesma competência devolve o mesmo pagamento", async () => {
    const { contas, repo, lancamentos } = montar("2026-12-05T15:00:00Z");
    const c = await contas.cadastrar({ nome: "Internet", valor: 9990, dia: 10, forma: "pix" });
    const a = await repo.pagar(c.id, "2026-12", 9990, "pix", "2026-12-05");
    const b = await repo.pagar(c.id, "2026-12", 9990, "pix", "2026-12-05");
    expect(a.jaPago).toBe(false);
    expect(b.jaPago).toBe(true);
    expect(b.lancamento.id).toBe(a.lancamento.id);
    expect(await saidas(lancamentos)).toHaveLength(1);
    expect(repo.pagamentosGravados).toHaveLength(1);
  });

  test("valor variável pede o valor; sem forma pede a forma", async () => {
    const { contas } = montar("2026-12-10T15:00:00Z");
    const luz = await contas.cadastrar({ nome: "Luz", valor: null, dia: 10, forma: null });
    expect(await contas.pagar(luz)).toMatchObject({ ok: false, motivo: "precisa_valor" });
    expect(await contas.pagar(luz, { valor: 18734 })).toMatchObject({ ok: false, motivo: "precisa_forma" });
    expect(await contas.pagar(luz, { valor: 18734, forma: "dinheiro" })).toMatchObject({ ok: true, competencia: "2026-12" });
  });

  test("atrasada primeiro: paga o mês mais antigo em aberto", async () => {
    const { contas, r } = montar("2026-10-01T15:00:00Z");
    const c = await contas.cadastrar({ nome: "Aluguel", valor: 80000, dia: 5, forma: "pix" });
    r.ir("2026-11-20T15:00:00Z");
    const oc = await contas.ocorrencias();
    expect(oc.filter((o) => o.estado === "atrasada").map((o) => o.competencia)).toEqual(["2026-10", "2026-11"]);
    expect(await contas.pagar(c)).toMatchObject({ ok: true, competencia: "2026-10" });
  });

  test("mudar o valor vale daqui para a frente; o que foi pago fica", async () => {
    const { contas } = montar("2026-12-05T15:00:00Z");
    const c = await contas.cadastrar({ nome: "Aluguel", valor: 80000, dia: 5, forma: "pix" });
    await contas.pagar(c);
    const nova = (await contas.atualizar(c, { valor: 90000 }))!;
    const oc = await contas.ocorrencias();
    expect(oc.find((o) => o.competencia === "2026-12")).toMatchObject({ estado: "paga", valor: 80000 });
    expect(oc.find((o) => o.competencia === "2027-01")).toMatchObject({ estado: "proxima", valor: 90000 });
    expect(nova.valor_centavos).toBe(90000);
  });

  test("encerrar: some das listas, o histórico fica", async () => {
    const { contas, repo } = montar("2026-12-05T15:00:00Z");
    const c = await contas.cadastrar({ nome: "Internet", valor: 9990, dia: 10, forma: "pix" });
    await contas.pagar(c);
    await contas.encerrar(c);
    expect(await contas.listar()).toHaveLength(0);
    expect(await contas.listar(true)).toHaveLength(1);
    expect(await contas.ocorrencias()).toHaveLength(0);
    expect(repo.pagamentosGravados).toHaveLength(1);
  });
});

describe("DAS", () => {
  test("criado ao ligar MEI em dia, com o dia dos parâmetros e sem valor fixo", async () => {
    const { contas } = montar("2026-12-01T15:00:00Z");
    const das = (await contas.garantirDas())!;
    expect(das).toMatchObject({ nome: NOME_DAS, tipo: "das", valor_centavos: null, dia_vencimento: 20 });
    expect((await contas.garantirDas())!.id).toBe(das.id);
    await expect(contas.atualizar(das, { valor: 1 })).rejects.toThrow(/tabela oficial/);
  });

  test("sem parâmetros do ano não cria o DAS", async () => {
    const { contas } = montar("2026-12-01T15:00:00Z", []);
    expect(await contas.garantirDas()).toBeNull();
  });

  test("o valor vem do ano da COMPETÊNCIA (dezembro paga em janeiro com o valor de dezembro)", async () => {
    const p2029 = { ...PARAMETROS_FICTICIOS_2030, ano: 2029, das_comercio_centavos: 7777, das_dia_vencimento: 20 };
    const { contas, r } = montar("2029-11-01T15:00:00Z", [p2029, PARAMETROS_FICTICIOS_2030]);
    await contas.garantirDas();
    r.ir("2030-01-20T15:00:00Z");
    const oc = await contas.ocorrencias();
    // Competência dez/2029 vence 20/01/2030 com o DAS de 2029.
    expect(oc.find((o) => o.competencia === "2029-12")).toMatchObject({ vence: "2030-01-20", valor: 7777, estado: "hoje" });
    // Competência jan/2030 vence em fevereiro, com o DAS e o dia de 2030.
    expect(oc.find((o) => o.competencia === "2030-01")).toMatchObject({ vence: "2030-02-15", valor: 11111 });
  });

  test("competência sem parâmetros: sem valor, e o lembrete manda para o Portal", async () => {
    const { contas, r } = montar("2026-11-01T15:00:00Z", [PARAMETROS_2026]);
    await contas.garantirDas();
    r.ir("2027-02-20T15:00:00Z");
    const jan = (await contas.ocorrencias()).find((o) => o.competencia === "2027-01")!;
    expect(jan).toMatchObject({ valor: null, semParametros: true });
    expect(contas.textoDoLembrete(jan)).toContain("Portal do Empreendedor");
    expect(contas.textoDoLembrete(jan)).not.toMatch(/R\$/);
    const das = (await contas.listar())[0]!;
    expect(await contas.pagar(das, { competencia: "2027-01" })).toMatchObject({ ok: false, motivo: "sem_parametros" });
  });

  test("texto do cartão no dia do vencimento", async () => {
    const { contas, r } = montar("2026-11-25T15:00:00Z");
    await contas.garantirDas();
    r.ir("2026-12-20T15:00:00Z");
    const [l] = await contas.prepararLembretes(new Set(["das"]));
    expect(l!.dados.texto.replace(/\s/g, " ")).toBe("O DAS de novembro, R$ 82,05, vence hoje.");
    expect(l!.dados.portal).toContain("pgmei");
  });
});

describe("lembretes no chat", () => {
  test("vence hoje: cria uma vez; Ainda não esconde até amanhã; amanhã volta como atrasada", async () => {
    const { contas, r } = montar("2026-11-10T15:00:00Z");
    await contas.cadastrar({ nome: "Aluguel", valor: 80000, dia: 5, forma: "pix" });
    r.ir("2026-12-05T12:00:00Z");
    const [l] = await contas.prepararLembretes(new Set(["conta"]));
    expect(l!.dados.texto.replace(/\s/g, " ")).toBe("Hoje vence aluguel, R$ 800,00. Já pagou?");
    expect(await contas.prepararLembretes(new Set(["conta"]))).toHaveLength(1);
    expect(await contas.responderLembrete(l!.id, "ainda_nao")).toMatchObject({ ok: true });
    expect(await contas.prepararLembretes(new Set(["conta"]))).toHaveLength(0);
    r.ir("2026-12-06T12:00:00Z");
    const [amanha] = await contas.prepararLembretes(new Set(["conta"]));
    expect(amanha!.dados.texto).toContain("venceu");
  });

  test("vence amanhã também lembra; função desligada não lembra", async () => {
    const { contas, r } = montar("2026-11-10T15:00:00Z");
    await contas.cadastrar({ nome: "Aluguel", valor: 80000, dia: 5, forma: "pix" });
    r.ir("2026-12-04T12:00:00Z");
    expect(await contas.prepararLembretes(new Set())).toHaveLength(0);
    const [l] = await contas.prepararLembretes(new Set(["conta"]));
    expect(l!.dados.texto).toMatch(/^Amanhã vence aluguel/);
  });

  test("Paguei: anota a saída uma vez; o segundo toque não faz nada", async () => {
    const { contas, r, lancamentos } = montar("2026-11-10T15:00:00Z");
    await contas.cadastrar({ nome: "Aluguel", valor: 80000, dia: 5, forma: "pix" });
    r.ir("2026-12-05T12:00:00Z");
    const [l] = await contas.prepararLembretes(new Set(["conta"]));
    const a = await contas.responderLembrete(l!.id, "paguei");
    expect(a).toMatchObject({ ok: true, pago: { jaPago: false } });
    expect(await contas.responderLembrete(l!.id, "paguei")).toMatchObject({ ok: false, motivo: "fechado" });
    expect(await saidas(lancamentos)).toHaveLength(1);
  });

  test("O valor mudou / sem forma: pede antes de fechar, e o lembrete continua aberto", async () => {
    const { contas, r } = montar("2026-11-10T15:00:00Z");
    await contas.cadastrar({ nome: "Luz", valor: null, dia: 5, forma: null });
    r.ir("2026-12-05T12:00:00Z");
    const [l] = await contas.prepararLembretes(new Set(["conta"]));
    expect(await contas.responderLembrete(l!.id, "paguei")).toMatchObject({ ok: false, motivo: "precisa_valor" });
    expect(await contas.responderLembrete(l!.id, "paguei", { valor: 15000 })).toMatchObject({ ok: false, motivo: "precisa_forma" });
    expect(await contas.lembretesAbertos()).toHaveLength(1);
    expect(await contas.responderLembrete(l!.id, "paguei", { valor: 15000, forma: "pix" })).toMatchObject({ ok: true });
  });

  test("respondido por texto: o agente paga pela ferramenta e o cartão fecha como pago; os outros fecham", async () => {
    const { contas, r, lancamentos } = montar("2026-11-10T15:00:00Z");
    await contas.cadastrar({ nome: "Aluguel", valor: 80000, dia: 5, forma: "pix" });
    await contas.cadastrar({ nome: "Internet", valor: 9990, dia: 5, forma: "pix" });
    r.ir("2026-12-05T12:00:00Z");
    const abertos = await contas.prepararLembretes(new Set(["conta"]));
    expect(abertos).toHaveLength(2);

    type Resp = OpenAI.Chat.Completions.ChatCompletion;
    const respostas: Resp[] = [
      {
        choices: [
          {
            message: {
              role: "assistant",
              content: null,
              tool_calls: [{ id: "c", type: "function", function: { name: "pagar_conta", arguments: JSON.stringify({ conta: "aluguel" }) } }],
            },
          },
        ],
      } as unknown as Resp,
      { choices: [{ message: { role: "assistant", content: "Anotei o aluguel de dezembro como pago." } }] } as unknown as Resp,
    ];
    const create = vi.fn(async (params: { messages: { content: unknown }[] }) => {
      // Os lembretes abertos vão no contexto.
      expect(JSON.stringify(params.messages)).toContain("Hoje vence aluguel");
      return respostas.shift()!;
    });
    const saida = await agente({
      mensagens: [{ role: "user", content: "já paguei o aluguel" }],
      dataReferencia: "2026-12-05",
      model: "teste",
      repositorio: lancamentos,
      contas,
      client: { chat: { completions: { create } } } as unknown as Pick<OpenAI, "chat">,
    });
    expect(saida.lancamentosCriados).toHaveLength(1);
    const porNome = new Map(abertos.map((l) => [l.dados.nome, l.id]));
    expect(saida.lembretes).toEqual(
      expect.arrayContaining([
        { id: porNome.get("Aluguel"), desfecho: "Respondido na conversa: pago." },
        { id: porNome.get("Internet"), desfecho: expect.stringContaining("A conversa seguiu") },
      ]),
    );
    expect(await contas.lembretesAbertos()).toHaveLength(0);
    // O botão depois da conversa não anota de novo.
    expect(await contas.responderLembrete(porNome.get("Aluguel")!, "paguei")).toMatchObject({ ok: false, motivo: "fechado" });
    expect(await saidas(lancamentos)).toHaveLength(1);
  });
});

describe("agente: cadastrar pede confirmação", () => {
  test("confirmado false só pergunta; nada é guardado", async () => {
    const { contas, lancamentos } = montar("2026-12-01T15:00:00Z");
    const create = vi
      .fn()
      .mockResolvedValueOnce({
        choices: [
          {
            message: {
              role: "assistant",
              content: null,
              tool_calls: [
                {
                  id: "c",
                  type: "function",
                  function: { name: "cadastrar_conta", arguments: JSON.stringify({ nome: "aluguel", valor_centavos: 80000, dia: 5, confirmado: false }) },
                },
              ],
            },
          },
        ],
      })
      .mockResolvedValueOnce({ choices: [{ message: { role: "assistant", content: "Vou anotar: aluguel, R$ 800,00, todo dia 5. Certo?" } }] });
    const saida = await agente({
      mensagens: [{ role: "user", content: "todo mês pago 800 de aluguel dia 5" }],
      dataReferencia: "2026-12-01",
      model: "teste",
      repositorio: lancamentos,
      contas,
      client: { chat: { completions: { create } } } as unknown as Pick<OpenAI, "chat">,
    });
    expect(saida.chamadas[0]).toMatchObject({ nome: "cadastrar_conta" });
    expect((saida.chamadas[0]!.resultado as { pergunta: string }).pergunta.replace(/\s/g, " ")).toBe(
      "Vou anotar: aluguel, R$ 800,00, todo dia 5. Certo?",
    );
    expect(saida.gravado).toEqual([]);
    expect(await contas.listar()).toHaveLength(0);
  });
});
