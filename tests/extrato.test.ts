import { describe, expect, test } from "vitest";
import {
  agruparPorDia,
  ajustarTotais,
  campoCsv,
  dataCompleta,
  gerarCsv,
  legendaDoIntervalo,
  nomeDoCsv,
  paginar,
  passaNosFiltros,
  somarTotais,
  valorParaCsv,
} from "@/lib/extrato/extrato";
import {
  alternarForma,
  ehData,
  intervaloDoPeriodo,
  lerFiltros,
  linkDoExtrato,
  MAX_BUSCA,
  paraQuery,
  periodoDoIntervalo,
  temFiltro,
} from "@/lib/extrato/filtros";
import { ehLinkDoExtrato } from "@/lib/habilidades/cartao";
import { validarConversa } from "@/lib/chat/conversa";
import type { LancamentoSalvo } from "@/lib/lancamentos/tipos";

const HOJE = "2026-03-10";
let seq = 0;

/** Lançamento salvo de teste (venda no Pix de R$ 10,00 hoje, se nada for dito). */
function l(p: Partial<LancamentoSalvo> = {}): LancamentoSalvo {
  seq += 1;
  return {
    id: `id-${seq}`,
    tipo: "entrada",
    natureza: "venda",
    valor_centavos: 1000,
    descricao: "pudim",
    forma_pagamento: "pix",
    pessoa: null,
    data: HOJE,
    created_at: `${p.data ?? HOJE}T12:${String(seq % 60).padStart(2, "0")}:00.000Z`,
    anulado_em: null,
    ...p,
  };
}

describe("filtros na URL", () => {
  test("sem nada: este mês, tudo, todas as formas, sem busca", () => {
    expect(lerFiltros({}, HOJE)).toEqual({
      periodo: "mes",
      de: "2026-03-01",
      ate: HOJE,
      tipo: "tudo",
      formas: [],
      busca: "",
    });
  });

  test("cada período vira um intervalo fechado", () => {
    expect(intervaloDoPeriodo("hoje", HOJE)).toEqual({ de: HOJE, ate: HOJE });
    expect(intervaloDoPeriodo("7dias", HOJE)).toEqual({
      de: "2026-03-04",
      ate: HOJE,
    });
    expect(intervaloDoPeriodo("mes", HOJE)).toEqual({
      de: "2026-03-01",
      ate: HOJE,
    });
    expect(intervaloDoPeriodo("mes_passado", HOJE)).toEqual({
      de: "2026-02-01",
      ate: "2026-02-28",
    });
    // Janeiro: o mês passado é dezembro do ano anterior.
    expect(intervaloDoPeriodo("mes_passado", "2026-01-15")).toEqual({
      de: "2025-12-01",
      ate: "2025-12-31",
    });
    // Ano bissexto.
    expect(intervaloDoPeriodo("mes_passado", "2028-03-02")).toEqual({
      de: "2028-02-01",
      ate: "2028-02-29",
    });
  });

  test("escolher datas: troca se vier invertido, aceita uma só e recusa data que não existe", () => {
    expect(
      lerFiltros(
        { periodo: "datas", de: "2026-03-05", ate: "2026-03-01" },
        HOJE,
      ),
    ).toMatchObject({
      periodo: "datas",
      de: "2026-03-01",
      ate: "2026-03-05",
    });
    expect(
      lerFiltros({ periodo: "datas", de: "2026-02-14" }, HOJE),
    ).toMatchObject({ de: "2026-02-14", ate: "2026-02-14" });
    expect(
      lerFiltros({ periodo: "datas", de: "2026-02-31", ate: "x" }, HOJE),
    ).toMatchObject({ periodo: "mes" });
    expect(ehData("2026-02-31")).toBe(false);
    expect(ehData("2026-02-28")).toBe(true);
  });

  test("intervalo enorme encolhe o começo", () => {
    const f = lerFiltros(
      { periodo: "datas", de: "2000-01-01", ate: HOJE },
      HOJE,
    );
    expect(f.ate).toBe(HOJE);
    expect(f.de > "2025-01-01").toBe(true);
  });

  test("valor inválido volta ao padrão; formas na ordem dos botões, sem repetir; busca limpa e curta", () => {
    const f = lerFiltros(
      {
        periodo: "ontem",
        tipo: "talvez",
        forma: "fiado,pix,xpto,pix",
        busca: `  bolo   de  ${"x".repeat(100)}`,
      },
      HOJE,
    );
    expect(f.periodo).toBe("mes");
    expect(f.tipo).toBe("tudo");
    expect(f.formas).toEqual(["pix", "fiado"]);
    expect(f.busca.startsWith("bolo de x")).toBe(true);
    expect(f.busca.length).toBe(MAX_BUSCA);
  });

  test("lê URLSearchParams e searchParams com lista", () => {
    expect(
      lerFiltros(new URLSearchParams("tipo=saiu&forma=dinheiro"), HOJE),
    ).toMatchObject({ tipo: "saiu", formas: ["dinheiro"] });
    expect(lerFiltros({ tipo: ["entrou", "saiu"] }, HOJE)).toMatchObject({
      tipo: "entrou",
    });
  });

  test("a URL só leva o que não é padrão, e volta igual", () => {
    expect(paraQuery(lerFiltros({}, HOJE))).toBe("");
    expect(linkDoExtrato(lerFiltros({}, HOJE))).toBe("/extrato");
    const f = lerFiltros(
      {
        periodo: "datas",
        de: "2026-02-01",
        ate: "2026-02-10",
        tipo: "saiu",
        forma: "pix,cartao",
        busca: "gás",
      },
      HOJE,
    );
    const q = paraQuery(f);
    expect(q).toBe(
      "periodo=datas&de=2026-02-01&ate=2026-02-10&tipo=saiu&forma=pix%2Ccartao&busca=g%C3%A1s",
    );
    expect(lerFiltros(new URLSearchParams(q), HOJE)).toEqual(f);
    // Período com nome não leva as datas (elas mudam com o dia).
    expect(paraQuery({ ...lerFiltros({ periodo: "7dias" }, HOJE) })).toBe(
      "periodo=7dias",
    );
    expect(
      linkDoExtrato(f, "/api/extrato/csv").startsWith(
        "/api/extrato/csv?periodo=datas",
      ),
    ).toBe(true);
  });

  test("Limpar filtros só aparece com algum filtro", () => {
    expect(temFiltro(lerFiltros({}, HOJE))).toBe(false);
    expect(temFiltro(lerFiltros({ busca: "pudim" }, HOJE))).toBe(true);
    expect(temFiltro(lerFiltros({ periodo: "hoje" }, HOJE))).toBe(true);
  });

  test("formas: marcar e desmarcar mantém a ordem dos botões", () => {
    expect(alternarForma([], "fiado")).toEqual(["fiado"]);
    expect(alternarForma(["fiado"], "pix")).toEqual(["pix", "fiado"]);
    expect(alternarForma(["pix", "fiado"], "pix")).toEqual(["fiado"]);
  });

  test("intervalo do agente vira o período com nome quando bate", () => {
    expect(periodoDoIntervalo("2026-03-04", HOJE, HOJE)).toBe("7dias");
    expect(periodoDoIntervalo("2026-02-01", "2026-02-28", HOJE)).toBe(
      "mes_passado",
    );
    expect(periodoDoIntervalo("2026-02-03", "2026-02-05", HOJE)).toBe("datas");
  });
});

describe("filtrar, somar e agrupar", () => {
  test("tipo, forma (outro conta como sem forma) e busca sem acento, em qualquer ordem", () => {
    const pix = l({ descricao: "Bolo de Cenoura", forma_pagamento: "pix" });
    const gas = l({
      tipo: "saida",
      natureza: "despesa",
      descricao: "gás",
      forma_pagamento: "dinheiro",
    });
    const outro = l({ forma_pagamento: "outro" });
    const sem = l({ forma_pagamento: null });
    const fiado = l({ forma_pagamento: "fiado", pessoa: "Márcia" });
    const base = { tipo: "tudo" as const, formas: [], busca: "" };

    expect(passaNosFiltros(gas, { ...base, tipo: "entrou" })).toBe(false);
    expect(passaNosFiltros(gas, { ...base, tipo: "saiu" })).toBe(true);
    expect(passaNosFiltros(fiado, { ...base, tipo: "entrou" })).toBe(true);
    expect(passaNosFiltros(outro, { ...base, formas: ["sem_forma"] })).toBe(
      true,
    );
    expect(passaNosFiltros(sem, { ...base, formas: ["sem_forma"] })).toBe(true);
    expect(
      passaNosFiltros(pix, { ...base, formas: ["dinheiro", "fiado"] }),
    ).toBe(false);
    expect(passaNosFiltros(pix, { ...base, busca: "cenoura BOLO" })).toBe(true);
    expect(passaNosFiltros(gas, { ...base, busca: "gas" })).toBe(true);
    expect(passaNosFiltros(fiado, { ...base, busca: "marcia" })).toBe(true);
    expect(passaNosFiltros(pix, { ...base, busca: "torta" })).toBe(false);
  });

  test("totais: anulado não conta; fiado fica à parte, fora do saldo", () => {
    const t = somarTotais([
      l({ valor_centavos: 5000 }),
      l({ tipo: "saida", natureza: "despesa", valor_centavos: 1800 }),
      l({ valor_centavos: 4000, forma_pagamento: "fiado", pessoa: "Marta" }),
      l({ valor_centavos: 9999, anulado_em: "2026-03-10T13:00:00.000Z" }),
    ]);
    expect(t).toEqual({
      entrou: 5000,
      saiu: 1800,
      saldo: 3200,
      fiado: 4000,
      quantidade: 3,
    });
  });

  test("dias do mais novo para o mais antigo; no dia, o mais novo primeiro e o corrigido antes do anulado", () => {
    const antigo = l({
      data: "2026-03-08",
      created_at: "2026-03-08T10:00:00.000Z",
    });
    const manha = l({ created_at: "2026-03-10T09:00:00.000Z" });
    const tarde = l({ created_at: "2026-03-10T15:00:00.000Z" });
    const anulado = l({
      created_at: "2026-03-10T11:00:00.000Z",
      anulado_em: "2026-03-10T11:05:00.000Z",
    });
    const corrigido = l({ created_at: "2026-03-10T11:00:00.000Z" });
    const dias = agruparPorDia([antigo, manha, anulado, tarde, corrigido]);
    expect(dias.map((d) => d.data)).toEqual([HOJE, "2026-03-08"]);
    expect(dias[0].lancamentos.map((x) => x.id)).toEqual([
      tarde.id,
      corrigido.id,
      anulado.id,
      manha.id,
    ]);
    expect(dias[0].totais.quantidade).toBe(3);
  });

  test("páginas fecham o dia; o cursor continua de onde parou; totais são do filtro inteiro", () => {
    const ls = [
      ...Array.from({ length: 3 }, () => l({ data: "2026-03-10" })),
      ...Array.from({ length: 3 }, () => l({ data: "2026-03-09" })),
      ...Array.from({ length: 2 }, () => l({ data: "2026-03-05" })),
    ];
    const p1 = paginar(ls, null, 4);
    expect(p1.dias.map((d) => d.data)).toEqual(["2026-03-10", "2026-03-09"]);
    expect(p1.proximo).toBe("2026-03-09");
    expect(p1.totais.quantidade).toBe(8);
    const p2 = paginar(ls, p1.proximo, 4);
    expect(p2.dias.map((d) => d.data)).toEqual(["2026-03-05"]);
    expect(p2.proximo).toBeNull();
    expect(paginar([], null).dias).toEqual([]);
  });

  test("ajustar totais depois de anular e de corrigir", () => {
    const venda = l({ valor_centavos: 5000 });
    const t = somarTotais([venda, l({ valor_centavos: 1000 })]);
    const anulada = { ...venda, anulado_em: "2026-03-10T20:00:00.000Z" };
    expect(ajustarTotais(t, [venda], [anulada])).toEqual({
      entrou: 1000,
      saiu: 0,
      saldo: 1000,
      fiado: 0,
      quantidade: 1,
    });
    const viraFiado = l({ valor_centavos: 5000, forma_pagamento: "fiado" });
    expect(ajustarTotais(t, [venda], [viraFiado, anulada])).toMatchObject({
      entrou: 1000,
      fiado: 5000,
      quantidade: 2,
    });
  });

  test("datas por extenso", () => {
    expect(dataCompleta("2026-12-03")).toBe(
      "Quinta-feira, 3 de dezembro de 2026",
    );
    expect(legendaDoIntervalo("2026-12-01", "2026-12-03")).toBe(
      "de 1 de dezembro de 2026 a 3 de dezembro de 2026",
    );
    expect(legendaDoIntervalo("2026-12-03", "2026-12-03")).toBe(
      "em 3 de dezembro de 2026",
    );
  });
});

describe("CSV", () => {
  test("BOM, ponto e vírgula, vírgula decimal, CRLF e total sem anuladas", () => {
    const anotadas = [
      l({
        descricao: "pudim",
        valor_centavos: 5000,
        created_at: "2026-03-10T11:12:00.000Z",
      }),
      l({
        tipo: "saida",
        natureza: "despesa",
        descricao: "gás; botijão",
        valor_centavos: 12345,
        forma_pagamento: "dinheiro",
      }),
      l({
        descricao: "bolo",
        valor_centavos: 4000,
        forma_pagamento: "fiado",
        pessoa: "Marta",
      }),
      l({
        descricao: "erro",
        valor_centavos: 700,
        anulado_em: "2026-03-10T13:00:00.000Z",
      }),
    ];
    const csv = gerarCsv(anotadas, somarTotais(anotadas));
    expect(
      csv.startsWith(
        "﻿Data;Hora;O que foi;Como;Forma;Pessoa;Entrou (R$);Saiu (R$);A receber (R$);Situação\r\n",
      ),
    ).toBe(true);
    const linhas = csv.slice(1).trimEnd().split("\r\n");
    expect(linhas).toHaveLength(6);
    expect(linhas[1]).toBe("10/03/2026;08:12;pudim;Venda no Pix;Pix;;50,00;;;");
    expect(linhas[2]).toContain(
      ';"gás; botijão";Gasto no dinheiro;Dinheiro;;;123,45;;',
    );
    expect(linhas[3]).toContain(";bolo;Fiado para Marta;Fiado;Marta;;;40,00;");
    expect(linhas[4].endsWith(";Anulado")).toBe(true);
    expect(linhas[5]).toBe(";;Total (sem anuladas);;;;50,00;123,45;40,00;");
  });

  test("campo que viraria fórmula ganha apóstrofo; aspas são dobradas", () => {
    expect(campoCsv("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(campoCsv("+55 11")).toBe("'+55 11");
    expect(campoCsv('bolo "grande"')).toBe('"bolo ""grande"""');
    expect(campoCsv("linha\nnova")).toBe('"linha\nnova"');
  });

  test("valores e nome do arquivo", () => {
    expect(valorParaCsv(5)).toBe("0,05");
    expect(valorParaCsv(123456)).toBe("1234,56");
    expect(valorParaCsv(-250)).toBe("-2,50");
    expect(nomeDoCsv("2026-03-01", "2026-03-10")).toBe(
      "meiva-extrato-2026-03-01-a-2026-03-10.csv",
    );
    expect(nomeDoCsv(HOJE, HOJE)).toBe("meiva-extrato-2026-03-10.csv");
  });
});

describe("cartão de link do extrato", () => {
  test("só endereços internos do extrato", () => {
    expect(ehLinkDoExtrato("/extrato")).toBe(true);
    expect(ehLinkDoExtrato("/extrato?tipo=saiu&forma=pix")).toBe(true);
    expect(ehLinkDoExtrato("/extrato/imprimir?periodo=hoje")).toBe(true);
    expect(ehLinkDoExtrato("https://exemplo.com/extrato")).toBe(false);
    expect(ehLinkDoExtrato("//exemplo.com")).toBe(false);
    expect(ehLinkDoExtrato("/extratox")).toBe(false);
    expect(ehLinkDoExtrato("/fiados")).toBe(false);
    expect(ehLinkDoExtrato("/extrato?a=1 javascript:x")).toBe(false);
  });

  test("o histórico da conversa guarda o cartão de link e descarta link estranho", () => {
    const resposta = (cartao: unknown) => ({
      id: "m1",
      autor: "meiva",
      tipo: "resposta",
      texto: "Achei 3.",
      lancamentos: [],
      desfeitos: [],
      cartao,
    });
    expect(
      validarConversa([
        resposta({
          tipo: "link",
          href: "/extrato?tipo=saiu",
          rotulo: "Ver no extrato",
        }),
      ]),
    ).toHaveLength(1);
    expect(
      validarConversa([
        resposta({ tipo: "link", href: "https://x.com", rotulo: "Ver" }),
      ]),
    ).toHaveLength(0);
  });
});
