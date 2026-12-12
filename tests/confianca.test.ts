import { describe, expect, test } from "vitest";
import {
  afirmaMudanca,
  afirmaSemGravar,
  escreveuComSucesso,
  juntarNotas,
  mensagemDeUltimos,
  notasDaGravacao,
  tipoDeAfirmacao,
  valoresCitados,
} from "@/lib/agente/confianca";
import type { LancamentoSalvo } from "@/lib/lancamentos/tipos";

describe("afirmaMudanca: o texto diz que mudou algo?", () => {
  test.each([
    "Anotei: 3 blusas, R$ 150,00 no pix.",
    "Corrigi a venda: agora o total é R$ 150,00.",
    "Corrigi, cada blusa era 50, total R$ 150,00",
    "Registrei a despesa da luz.",
    "Troquei o produto da venda para Blusa canelada.",
    "Desfiz a última venda.",
    "Anulei o lançamento da gasolina.",
    "Restaurei a venda que estava desfeita.",
    "Liguei os Produtos e preços para você.",
    "Pronto, desliguei o extrato.",
    "Já está no caixa, não vou anotar de novo.",
    "Já anotei essa venda.",
    "Essa venda já foi registrada.",
    "A venda ficou corrigida para R$ 150,00.",
    "Foi desfeito, não conta mais.",
    "Anotado: 2 bermudas, R$ 90,00.",
    "Registrado! 2 calças.",
    "Atualizei o preço da calça para R$ 80,00.",
    "Juntei os dois produtos.",
    "Arquivei o produto.",
    "ANOTEI tudo",
    "Já esta no caixa sim.",
  ])("afirma: %s", (t) => {
    expect(afirmaMudanca(t)).toBe(true);
  });

  test.each([
    "Por quanto foi a saia e como o cliente pagou?",
    "Não consegui fazer essa mudança.",
    "Não anotei nada ainda.",
    "Ainda não registrei, falta o valor.",
    "Não consegui corrigir, tente de novo.",
    "Quer que eu anote?",
    "Você já anotou essa venda?",
    "Posso corrigir para R$ 150,00?",
    "Vou anotar assim que você me disser o valor.",
    "Hoje você vendeu R$ 150,00.",
    "Você tem 3 vendas anotadas hoje.",
    "Oi! Estou pronto para anotar o caixa.",
    "Tudo bem!",
    "A venda da calça foi de R$ 120,00 no pix.",
    "",
  ])("não afirma: %s", (t) => {
    expect(afirmaMudanca(t)).toBe(false);
  });

  test("separa ação (acabei de fazer) de estado (já estava lá)", () => {
    expect(tipoDeAfirmacao("Corrigi o total.")).toBe("acao");
    expect(tipoDeAfirmacao("Já está no caixa.")).toBe("estado");
    expect(tipoDeAfirmacao("Já anotei, e corrigi o valor.")).toBe("acao");
    expect(tipoDeAfirmacao("Essa venda já foi registrada.")).toBe("estado");
    expect(tipoDeAfirmacao("Foi desfeito, não conta mais.")).toBe("acao");
    expect(tipoDeAfirmacao("Bom dia")).toBeNull();
  });
});

describe("afirmaSemGravar: a trava", () => {
  const turno = (extra: Partial<Parameters<typeof afirmaSemGravar>[1]> = {}) => ({
    escreveu: false,
    leu: false,
    valoresNoBanco: new Set<number>([5000]),
    ...extra,
  });

  test("ação sem escrita com sucesso: trava", () => {
    expect(afirmaSemGravar("Corrigi: total R$ 150,00", turno())).toBe(true);
  });

  test("ação com escrita com sucesso: libera", () => {
    expect(afirmaSemGravar("Corrigi: total R$ 150,00", turno({ escreveu: true }))).toBe(false);
  });

  test("'já está no caixa' sem conferir o banco: trava (caso real do bug)", () => {
    expect(afirmaSemGravar("Já está no caixa, não vou anotar de novo.", turno())).toBe(true);
  });

  test("'já está no caixa' depois de ler o banco por ferramenta: libera", () => {
    expect(afirmaSemGravar("Já está no caixa, não vou anotar de novo.", turno({ leu: true }))).toBe(false);
  });

  test("'já está' citando o valor que bate com o banco: libera; valor que não bate: trava", () => {
    expect(afirmaSemGravar("Sim, já está no caixa: R$ 50,00.", turno())).toBe(false);
    expect(afirmaSemGravar("Já está no caixa: R$ 150,00.", turno())).toBe(true);
    expect(afirmaSemGravar("Já está no caixa: R$ 50,00 e R$ 150,00.", turno())).toBe(true);
  });

  test("ler o banco não libera quem diz que ACABOU de corrigir", () => {
    expect(afirmaSemGravar("Corrigi para R$ 150,00.", turno({ leu: true }))).toBe(true);
  });
});

describe("valoresCitados", () => {
  test("lê reais em vários formatos", () => {
    expect(valoresCitados("R$ 50,00 e R$ 1.234,50 e 30 reais e R$ 7")).toEqual([5000, 123450, 700, 3000]);
    expect(valoresCitados("sem valor")).toEqual([]);
  });
});

describe("quando uma ferramenta contou como escrita com sucesso", () => {
  test("erro não conta", () => {
    expect(escreveuComSucesso("corrigir_lancamento", { erro: "não existe" })).toBe(false);
    expect(escreveuComSucesso("registrar_lancamentos", { erro: "falta valor" })).toBe(false);
  });
  test("leitura não conta", () => {
    expect(escreveuComSucesso("listar_ultimos", { lancamentos: [] })).toBe(false);
  });
  test("pergunta de confirmação não conta", () => {
    expect(escreveuComSucesso("desligar_habilidade", { desligada: false, pergunte: "Confirma?" })).toBe(false);
    expect(escreveuComSucesso("arquivar_produto", { arquivado: false, pergunte: "Confirma?" })).toBe(false);
    expect(escreveuComSucesso("desligar_habilidade", { desligada: true })).toBe(true);
    expect(escreveuComSucesso("arquivar_produto", { arquivado: true })).toBe(true);
  });
  test("escrita que deu certo conta", () => {
    expect(escreveuComSucesso("registrar_lancamentos", { criados: [{ id: "x" }] })).toBe(true);
    expect(escreveuComSucesso("corrigir_lancamento", { antes: {}, depois: {} })).toBe(true);
    expect(escreveuComSucesso("registrar_entrada_estoque", { no_comprovante: [] })).toBe(true);
    expect(escreveuComSucesso("informar_contagem", { no_comprovante: [] })).toBe(true);
  });
});

const venda = {
  id: "00000000-0000-4000-8000-000000000001",
  natureza: "venda",
  descricao: "3 blusas",
  valor_centavos: 5000,
  forma_pagamento: "pix",
};

describe("notas do que foi gravado", () => {
  test("venda", () => {
    const [n] = notasDaGravacao("registrar_lancamentos", {}, { criados: [venda] });
    expect(n).toMatch(/^Gravado: venda 3 blusas R\$\s50,00 no pix \(id 00000001\)$/);
  });
  test("correção mostra de quanto para quanto", () => {
    const [n] = notasDaGravacao("corrigir_lancamento", {}, { antes: venda, depois: { ...venda, id: "00000000-0000-4000-8000-000000000002", valor_centavos: 15000 } });
    expect(n).toMatch(/de R\$\s50,00 para R\$\s150,00 \(id 00000002\)/);
  });
  test("desfazer, estoque e funções", () => {
    expect(notasDaGravacao("desfazer_lancamento", {}, { desfeito: venda })[0]).toMatch(/^Gravado: desfeito venda 3 blusas/);
    expect(notasDaGravacao("registrar_entrada_estoque", {}, { no_comprovante: ["Chegaram 10 Blusa M, ficam 10"] })[0]).toBe("Gravado: entrada no estoque: Chegaram 10 Blusa M, ficam 10");
    expect(notasDaGravacao("ligar_habilidade", { habilidade: "fiado" }, {})[0]).toBe("Gravado: função fiado ligada");
  });
  test("juntarNotas: uma nota só, curta", () => {
    expect(juntarNotas(["Gravado: a", "Gravado: b"])).toBe("Gravado: a; b");
    expect(juntarNotas(["Gravado: " + "x".repeat(900)]).length).toBeLessThanOrEqual(420);
  });
});

describe("bloco 'últimos registros gravados (fonte: banco)'", () => {
  const l = (extra: Partial<LancamentoSalvo>): LancamentoSalvo => ({
    id: "00000000-0000-4000-8000-0000000000aa",
    tipo: "entrada",
    natureza: "venda",
    valor_centavos: 5000,
    descricao: "3 blusas",
    forma_pagamento: "pix",
    pessoa: null,
    data: "2026-12-10",
    created_at: "2026-12-10T17:32:00.000Z",
    anulado_em: null,
    ...extra,
  });

  test("id curto, hora de Brasília, valor, forma, anulado e itens", () => {
    const bloco = mensagemDeUltimos([
      { lancamento: l({}), itens: "3 Blusa" },
      { lancamento: l({ id: "00000000-0000-4000-8000-0000000000bb", anulado_em: "2026-12-10T18:00:00Z", forma_pagamento: null }), itens: "" },
    ]);
    expect(bloco).toContain("fonte: banco");
    expect(bloco).toMatch(/- 000000aa · 10\/12 14:32 · venda · 3 blusas · R\$\s50,00 · pix · ativo · itens: 3 Blusa/);
    expect(bloco).toMatch(/- 000000bb · .* · sem forma · ANULADO/);
    expect(bloco).toContain("listar_ultimos");
  });

  test("sem registros", () => {
    expect(mensagemDeUltimos([])).toContain("(nenhum registro ainda)");
  });
});
