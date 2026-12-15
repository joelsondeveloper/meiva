import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test, vi } from "vitest";
import type OpenAI from "openai";
import { agente, RESPOSTA_SEM_PARAMETROS } from "@/lib/agente/agente";
import { RepositorioMemoria } from "@/lib/agente/repositorio-memoria";
import { criarRepositorioContasMemoria } from "@/lib/contas/repositorio-memoria";
import { criarServicoContas } from "@/lib/contas/servico";
import { CartaoTeto } from "@/components/mei/cartao-teto";
import { criarRepositorioMeiMemoria } from "@/lib/mei/repositorio";
import { criarServicoMei } from "@/lib/mei/servico";
import { calcularTeto, mesesNoAno, textoDaFaixa } from "@/lib/mei/teto";
import type { Lancamento } from "@/lib/interpreter/schema";
import { PARAMETROS_2026 } from "./fixtures/parametros-mei";

const P = PARAMETROS_2026;
const HOJE = "2026-12-14";
const AGORA = () => new Date(`${HOJE}T15:00:00.000Z`);

const l = (natureza: Lancamento["natureza"], valor: number, forma: Lancamento["forma_pagamento"] = "pix", data = "2026-06-01"): Lancamento => ({
  natureza,
  tipo: natureza === "despesa" || natureza === "retirada_pessoal" ? "saida" : "entrada",
  valor_centavos: valor,
  descricao: natureza,
  forma_pagamento: forma,
  pessoa: forma === "fiado" || natureza === "recebimento_fiado" ? "Marta" : null,
  data,
});

describe("teto: limite e faixas", () => {
  test("ano inteiro: 47% normal", () => {
    const t = calcularTeto(P, 3820000, "2019-03-11")!;
    expect(t).toMatchObject({ limite: 8100000, percentual: 47, faixa: "normal", proporcional: false, falta: 4280000 });
  });

  test("sem CNPJ conta o ano inteiro; aberto no ano é proporcional; aberto depois não tem limite", () => {
    expect(calcularTeto(P, 0, null)!.limite).toBe(8100000);
    expect(mesesNoAno(2026, "2026-03-10")).toBe(10);
    expect(calcularTeto(P, 0, "2026-03-10")).toMatchObject({ limite: 10 * 675000, proporcional: true, meses: 10 });
    expect(calcularTeto(P, 0, "2026-12-01")!.limite).toBe(675000);
    expect(calcularTeto(P, 0, "2027-01-01")).toBeNull();
  });

  test("faixas: 79% normal, 80% atenção, acima de 100% passou, acima de 120% passou muito", () => {
    const faixa = (fat: number) => calcularTeto(P, fat, null)!.faixa;
    expect(faixa(6399000)).toBe("normal"); // 79%
    expect(faixa(6480000)).toBe("atencao"); // 80%
    expect(faixa(8100000)).toBe("atencao"); // 100% em cheio: ainda não passou
    expect(faixa(8100001)).toBe("passou");
    expect(faixa(9720000)).toBe("passou"); // exatamente +20%
    expect(faixa(9720001)).toBe("passou_muito");
    expect(textoDaFaixa({ faixa: "atencao", tolerancia: 20 })).toBe("Atenção: perto do limite.");
    expect(textoDaFaixa({ faixa: "passou", tolerancia: 20 })).toBe("Passou do limite: converse com um contador.");
    expect(textoDaFaixa({ faixa: "passou_muito", tolerancia: 20 })).toBe("Passou mais de 20%: procure um contador logo.");
  });

  test("faturamento: vendas do ano, com fiado no dia da venda; sem anuladas, aporte, recebimento de fiado e retirada", async () => {
    const repo = new RepositorioMemoria([
      l("venda", 1000),
      l("venda", 2000, "fiado"),
      l("aporte", 9000, "dinheiro"),
      l("recebimento_fiado", 2000),
      l("retirada_pessoal", 300),
      l("despesa", 700),
      l("venda", 4000, "pix", "2025-12-31"),
    ]);
    const anulada = (await repo.inserir([l("venda", 5000)]))[0]!;
    await repo.anular(anulada.id);
    const mei = criarRepositorioMeiMemoria(repo, [P]);
    expect(await mei.faturamento(2026)).toBe(3000);
    expect(await mei.faturamento(2025)).toBe(4000);
  });
});

describe("ano sem parâmetros: nenhum número", () => {
  test("situação sem teto nem DAS; o cartão manda para o Portal e não mostra valor", async () => {
    const repo = new RepositorioMemoria([l("venda", 3820000)]);
    const mei = criarServicoMei(criarRepositorioMeiMemoria(repo, [], { atividade_tipo: "comercio" }), { agora: AGORA });
    const s = await mei.situacao(HOJE);
    expect(s).toMatchObject({ parametros: null, teto: null, das: null });
    const html = renderToStaticMarkup(createElement(CartaoTeto, { situacao: s }));
    expect(html).toContain("Confira o valor no Portal do Empreendedor");
    expect(html).not.toMatch(/R\$|\d+%/);
  });

  test("com parâmetros: o cartão mostra a conta, a fonte e a data da conferência", async () => {
    const repo = new RepositorioMemoria([l("venda", 3820000)]);
    const mei = criarServicoMei(criarRepositorioMeiMemoria(repo, [P], { atividade_tipo: "comercio" }), { agora: AGORA });
    const html = renderToStaticMarkup(createElement(CartaoTeto, { situacao: await mei.situacao(HOJE) }));
    expect(html).toContain("Limite do MEI em 2026");
    expect(html).toMatch(/R\$\s38\.200</);
    expect(html).toMatch(/R\$\s81\.000 /);
    expect(html).toContain("(47%)");
    expect(html).toContain("Estimativa pelo que você anotou");
    expect(html).toContain("conferidos em 13/12/2026");
    expect(html).toMatch(/R\$\s82,05/);
  });

  test("CNPJ que não é MEI: sem teto nem DAS", async () => {
    const mei = criarServicoMei(
      criarRepositorioMeiMemoria(new RepositorioMemoria(), [P], { cnpj: "11222333000181", mei_optante: false }),
      { agora: AGORA },
    );
    expect(await mei.situacao(HOJE)).toMatchObject({ naoEhMei: true, teto: null, das: null, parametros: null });
  });
});

// --- agente: a mesma conta e a trava -------------------------------------------------

type Resposta = OpenAI.Chat.Completions.ChatCompletion;
const texto = (content: string) => ({ choices: [{ message: { role: "assistant", content }, finish_reason: "stop" }] }) as unknown as Resposta;
const chamar = (name: string, args: unknown = {}) =>
  ({
    choices: [
      {
        message: { role: "assistant", content: null, tool_calls: [{ id: "c1", type: "function", function: { name, arguments: JSON.stringify(args) } }] },
        finish_reason: "tool_calls",
      },
    ],
  }) as unknown as Resposta;

function montar(parametros = [P], respostas: Resposta[]) {
  const repo = new RepositorioMemoria([l("venda", 3820000)]);
  const mei = criarServicoMei(criarRepositorioMeiMemoria(repo, parametros, { atividade_tipo: "comercio" }), { agora: AGORA });
  const contas = criarServicoContas(criarRepositorioContasMemoria(repo, { agora: AGORA }), { parametros: mei.parametros, atividade: async () => "comercio" }, { agora: AGORA });
  const create = vi.fn(async () => {
    const r = respostas.shift();
    if (!r) throw new Error("sem mais respostas");
    return r;
  });
  return {
    create,
    rodar: (pergunta: string) =>
      agente({
        mensagens: [{ role: "user", content: pergunta }],
        dataReferencia: HOJE,
        model: "teste",
        repositorio: repo,
        mei,
        contas,
        client: { chat: { completions: { create } } } as unknown as Pick<OpenAI, "chat">,
      }),
  };
}

describe("agente: quanto falta pro limite", () => {
  test("consultar_mei devolve a mesma conta do Resumo", async () => {
    const m = montar([P], [chamar("consultar_mei"), texto("Pelo que você anotou, faltam R$ 42.800,00. É uma estimativa.")]);
    const saida = await m.rodar("quanto falta pro limite?");
    const r = saida.chamadas[0]!.resultado as { teto: { falta_centavos: number; percentual: number; faixa: string } };
    expect(r.teto).toMatchObject({ falta_centavos: 4280000, percentual: 47, faixa: "normal" });
    expect(saida.resposta).toContain("42.800,00");
  });

  test("ano sem parâmetros: a resposta com valor é trocada pela frase do Portal", async () => {
    const m = montar([], [chamar("consultar_mei"), texto("O DAS é R$ 82,05 e faltam 53%.")]);
    const saida = await m.rodar("quanto é o DAS?");
    expect((saida.chamadas[0]!.resultado as { sem_parametros: boolean }).sem_parametros).toBe(true);
    expect(saida.resposta).toBe(RESPOSTA_SEM_PARAMETROS);
    expect(saida.resposta).not.toMatch(/R\$/);
    expect(saida.cartao).toMatchObject({ tipo: "link", href: expect.stringContaining("gov.br") });
  });

  test("valor de MEI de cabeça, sem consultar: pede para consultar; se insistir, nenhum número", async () => {
    const m = montar([], [texto("O DAS é R$ 82,05."), texto("O DAS é R$ 82,05, pode confiar.")]);
    const saida = await m.rodar("quanto é o DAS?");
    expect(m.create).toHaveBeenCalledTimes(2);
    expect(saida.resposta).toBe(RESPOSTA_SEM_PARAMETROS);
  });
});
