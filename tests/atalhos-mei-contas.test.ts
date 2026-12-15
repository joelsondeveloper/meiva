import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test, vi } from "vitest";
import type OpenAI from "openai";
import { agente } from "@/lib/agente/agente";
import { cartaoDaTela } from "@/lib/agente/ferramentas-mei";
import { RepositorioMemoria } from "@/lib/agente/repositorio-memoria";
import { CartaoLink } from "@/components/chat/cartoes";
import { CartaoContasMes, DICA_SEM_CONTAS } from "@/components/contas/cartao-contas-mes";
import { CartaoLembrete } from "@/components/contas/cartao-lembrete";
import { atalhosDe, Atalhos } from "@/components/habilidades/atalhos";
import { CartaoTeto } from "@/components/mei/cartao-teto";
import { ABA_DE, ativa } from "@/components/navegacao/navegacao";
import { criarRepositorioContasMemoria } from "@/lib/contas/repositorio-memoria";
import { resumirContas, resumoDoCartao } from "@/lib/contas/resumo";
import { criarServicoContas } from "@/lib/contas/servico";
import { ehLinkDoCartao } from "@/lib/habilidades/cartao";
import type { Visao } from "@/lib/habilidades/servico";
import { criarRepositorioMeiMemoria } from "@/lib/mei/repositorio";
import { criarServicoMei } from "@/lib/mei/servico";
import { PARAMETROS_2026 } from "./fixtures/parametros-mei";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh() {}, push() {} }), usePathname: () => "/resumo" }));

const HOJE = "2026-12-05";
const AGORA = () => new Date(`${HOJE}T15:00:00.000Z`);
/** Texto sem as tags (os números vêm em <span> próprios). */
const texto = (html: string) => html.replace(/<[^>]+>/g, "").replace(/\s+/g, " ");
/** O link com este texto: endereço e se tem altura de toque (≥ 48 px). */
function link(html: string, rotulo: string) {
  const a = [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)].find((m) => texto(m[2]!).trim() === rotulo);
  if (!a) return null;
  return { href: /href="([^"]*)"/.exec(a[1]!)?.[1], grande: /min-h-1[2-6]\b/.test(a[1]!) };
}

function montarContas(criadaEm = "2026-11-10T15:00:00.000Z") {
  let agora = new Date(criadaEm);
  const repo = criarRepositorioContasMemoria(new RepositorioMemoria(), { agora: () => agora });
  const contas = criarServicoContas(
    repo,
    { parametros: async (ano) => (ano === 2026 ? PARAMETROS_2026 : null), atividade: async () => "comercio" },
    { agora: () => agora },
  );
  return { contas, irPara: (iso: string) => (agora = new Date(iso)) };
}

describe("Resumo: cartão Contas do mês", () => {
  test("função desligada: não mostra o cartão", async () => {
    const { contas } = montarContas();
    expect(await resumoDoCartao(contas, HOJE, { contas: false, mei: true })).toBeNull();
  });

  test("sem contas: a dica e o botão Ver contas", async () => {
    const { contas } = montarContas();
    const r = (await resumoDoCartao(contas, HOJE, { contas: true, mei: false }))!;
    expect(r).toMatchObject({ vazio: true, proxima: null, faltamNoMes: 0 });
    const html = renderToStaticMarkup(createElement(CartaoContasMes, { resumo: r }));
    expect(texto(html)).toContain(DICA_SEM_CONTAS);
    expect(link(html, "Ver contas")).toEqual({ href: "/contas", grande: true });
  });

  test("com contas: a próxima a vencer, quantas faltam e as atrasadas", async () => {
    const { contas, irPara } = montarContas();
    await contas.cadastrar({ nome: "Aluguel", valor: 80000, dia: 5, forma: "pix" });
    await contas.cadastrar({ nome: "Luz", valor: null, dia: 20, forma: "pix" });
    await contas.cadastrar({ nome: "Internet", valor: 9990, dia: 2, forma: "pix" });
    irPara(`${HOJE}T15:00:00.000Z`);
    const r = (await resumoDoCartao(contas, HOJE, { contas: true, mei: false }))!;
    expect(r.proxima).toMatchObject({ conta: { nome: "Aluguel" }, vence: "2026-12-05" });
    // Atrasadas: a internet de dezembro (dia 2) e a luz de novembro.
    expect(r).toMatchObject({ faltamNoMes: 3, atrasadas: 2, vazio: false });
    const t = texto(renderToStaticMarkup(createElement(CartaoContasMes, { resumo: r })));
    expect(t).toContain("Próxima: Aluguel, dia 5 de dezembro, R$ 800,00.");
    expect(t).toContain("3 faltam pagar neste mês.");
    expect(t).toContain("2 contas atrasadas.");
    expect(t).toContain("Ver contas");

    // Pagou o aluguel: a próxima passa a ser a luz, de valor variável.
    await contas.pagar((await contas.achar("aluguel"))[0]!);
    const depois = resumirContas(await contas.ocorrencias(HOJE), HOJE);
    expect(texto(renderToStaticMarkup(createElement(CartaoContasMes, { resumo: depois })))).toContain(
      "Próxima: Luz, dia 20 de dezembro, valor muda.",
    );
  });

  test("o DAS só entra com MEI em dia ligado", async () => {
    const { contas, irPara } = montarContas();
    await contas.garantirDas();
    irPara(`${HOJE}T15:00:00.000Z`);
    expect((await resumoDoCartao(contas, HOJE, { contas: true, mei: false }))!.vazio).toBe(true);
    expect((await resumoDoCartao(contas, HOJE, { contas: true, mei: true }))!.proxima).toMatchObject({ conta: { tipo: "das" } });
  });

  test("erro ao ler as contas não derruba o Resumo", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const quebrado = { ocorrencias: async () => Promise.reject(new Error("fora do ar")) };
    expect(await resumoDoCartao(quebrado, HOJE, { contas: true, mei: true })).toBeNull();
  });

  test("cartão do limite: botão grande Meu MEI (também sem parâmetros e quando não é MEI)", async () => {
    const lanc = new RepositorioMemoria();
    for (const [parametros, campos] of [
      [[PARAMETROS_2026], { atividade_tipo: "comercio" as const }],
      [[], { atividade_tipo: "comercio" as const }],
      [[PARAMETROS_2026], { cnpj: "11222333000181", mei_optante: false }],
    ] as const) {
      const mei = criarServicoMei(criarRepositorioMeiMemoria(lanc, [...parametros], campos), { agora: AGORA });
      const html = renderToStaticMarkup(createElement(CartaoTeto, { situacao: await mei.situacao(HOJE) }));
      expect(link(html, "Meu MEI")).toEqual({ href: "/mei", grande: true });
    }
  });
});

describe("chat: botão para a tela certa", () => {
  test("contas, DAS e limite levam para a tela; erro e pergunta de confirmação não", () => {
    expect(cartaoDaTela([{ nome: "pagar_conta", resultado: { ok: true } }])).toEqual({
      tipo: "link",
      href: "/contas",
      rotulo: "Abrir Contas do mês",
    });
    expect(cartaoDaTela([{ nome: "consultar_contas", resultado: { contas: [] } }])).toMatchObject({ href: "/contas" });
    expect(cartaoDaTela([{ nome: "consultar_mei", resultado: { teto: {} } }])).toEqual({ tipo: "link", href: "/mei", rotulo: "Meu MEI" });
    // Contas vencem MEI (o DAS mora em Contas do mês).
    expect(cartaoDaTela([{ nome: "consultar_mei", resultado: {} }, { nome: "consultar_contas", resultado: {} }])).toMatchObject({ href: "/contas" });
    expect(cartaoDaTela([{ nome: "cadastrar_conta", resultado: { pergunta: "Vou anotar: ... Certo?" } }])).toBeNull();
    expect(cartaoDaTela([{ nome: "pagar_conta", resultado: { erro: "Não achei a conta" } }])).toBeNull();
    expect(cartaoDaTela([{ nome: "consultar_mei", resultado: { sem_parametros: true } }])).toBeNull();
    expect(cartaoDaTela([{ nome: "registrar_lancamentos", resultado: { criados: [] } }])).toBeNull();
  });

  test("a resposta do agente traz o cartão, e o cartão de link aceita as telas novas", async () => {
    const { contas } = montarContas(`${HOJE}T15:00:00.000Z`);
    await contas.cadastrar({ nome: "Aluguel", valor: 80000, dia: 10, forma: "pix" });
    type Resp = OpenAI.Chat.Completions.ChatCompletion;
    const respostas = [
      {
        choices: [
          {
            message: {
              role: "assistant",
              content: null,
              tool_calls: [{ id: "c", type: "function", function: { name: "consultar_contas", arguments: JSON.stringify({ quais: "mes" }) } }],
            },
          },
        ],
      },
      { choices: [{ message: { role: "assistant", content: "Neste mês falta o aluguel, dia 10." } }] },
    ] as unknown as Resp[];
    const saida = await agente({
      mensagens: [{ role: "user", content: "quais contas faltam?" }],
      dataReferencia: HOJE,
      model: "teste",
      repositorio: new RepositorioMemoria(),
      contas,
      client: { chat: { completions: { create: async () => respostas.shift()! } } } as unknown as Pick<OpenAI, "chat">,
    });
    expect(saida.cartao).toEqual({ tipo: "link", href: "/contas", rotulo: "Abrir Contas do mês" });
    expect(ehLinkDoCartao("/contas")).toBe(true);
    expect(ehLinkDoCartao("/mei")).toBe(true);
    expect(ehLinkDoCartao("/conta-falsa")).toBe(false);
    const html = renderToStaticMarkup(createElement(CartaoLink, { cartao: saida.cartao as Extract<typeof saida.cartao, { tipo: "link" }> }));
    expect(link(html, "Abrir Contas do mês")).toEqual({ href: "/contas", grande: true });
  });

  test("lembrete de conta e do DAS ganham Ver contas", () => {
    for (const tipo of ["conta", "das"] as const) {
      const html = renderToStaticMarkup(
        createElement(CartaoLembrete, {
          lembrete: {
            id: "00000000-0000-4000-8000-000000000001",
            dados: {
              texto: "Hoje vence aluguel, R$ 800,00. Já pagou?",
              contaId: "x",
              competencia: "2026-12",
              nome: "Aluguel",
              tipo,
              valor: 80000,
              vence: HOJE,
              precisaForma: false,
            },
          },
          onFeito: () => {},
        }),
      );
      expect(link(html, "Ver contas")).toEqual({ href: "/contas", grande: true });
    }
  });
});

describe("Mais: atalhos e abas", () => {
  const visao = (contasLigada: boolean) =>
    ({ habilidades: [{ id: "contas", ligada: contasLigada }, { id: "mei", ligada: false }] }) as unknown as Visao;

  test("Meu MEI sempre, Contas do mês só ligada, e o Extrato", () => {
    expect(atalhosDe(visao(false)).map((a) => a.href)).toEqual(["/mei", "/extrato"]);
    expect(atalhosDe(visao(true)).map((a) => a.href)).toEqual(["/mei", "/contas", "/extrato"]);
    const html = renderToStaticMarkup(createElement(Atalhos, { visao: visao(true) }));
    expect(texto(html)).toContain("Atalhos");
    expect(html.match(/class="flex min-h-16/g)).toHaveLength(3);
  });

  test("/mei e /contas marcam a aba Resumo", () => {
    expect(ABA_DE).toMatchObject({ "/mei": "/resumo", "/contas": "/resumo" });
    expect(ativa("/mei", "/resumo")).toBe(true);
    expect(ativa("/contas", "/resumo")).toBe(true);
    expect(ativa("/contas", "/ferramentas")).toBe(false);
  });
});
