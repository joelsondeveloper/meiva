import { describe, expect, test } from "vitest";
import { agruparEntradasPorForma, percentuaisInteiros } from "@/lib/lancamentos/formas";
import { calcularSaldo } from "@/lib/lancamentos/saldo";
import { TIPO_DA_NATUREZA, type Lancamento, type Natureza } from "@/lib/interpreter/schema";

const l = (
  natureza: Natureza,
  valor_centavos: number,
  forma_pagamento: Lancamento["forma_pagamento"] = "pix",
  anulado_em: string | null = null,
) => ({ tipo: TIPO_DA_NATUREZA[natureza], natureza, valor_centavos, forma_pagamento, anulado_em });

describe("agruparEntradasPorForma", () => {
  test("lista vazia: sem formas, tudo zero", () => {
    expect(agruparEntradasPorForma([])).toEqual({ total: 0, formas: [], aReceber: 0, retiradas: 0 });
  });

  test("soma em centavos por forma, do maior para o menor", () => {
    const r = agruparEntradasPorForma([
      l("venda", 4990, "dinheiro"),
      l("venda", 15000, "pix"),
      l("venda", 1010, "dinheiro"),
      l("venda", 7500, "cartao"),
    ]);
    expect(r.total).toBe(28500);
    expect(r.formas.map((f) => [f.rotulo, f.valor_centavos])).toEqual([
      ["Pix", 15000],
      ["Cartão", 7500],
      ["Dinheiro", 6000],
    ]);
  });

  test("anulados ficam de fora", () => {
    const r = agruparEntradasPorForma([
      l("venda", 5000, "pix"),
      l("venda", 9000, "dinheiro", "2026-11-29T10:00:00Z"),
      l("venda", 3000, "fiado", "2026-11-29T10:00:00Z"),
    ]);
    expect(r.total).toBe(5000);
    expect(r.formas.map((f) => f.forma)).toEqual(["pix"]);
    expect(r.aReceber).toBe(0);
  });

  test("fiado vai para aReceber e não entra no total; compra a prazo fica de fora", () => {
    const r = agruparEntradasPorForma([l("venda", 5000, "pix"), l("venda", 4000, "fiado"), l("despesa", 2000, "fiado")]);
    expect(r.total).toBe(5000);
    expect(r.aReceber).toBe(4000);
    expect(r.formas).toHaveLength(1);
    expect(r.formas[0].percentual).toBe(100);
  });

  test("forma nula vira 'Sem forma informada'", () => {
    const r = agruparEntradasPorForma([l("venda", 1000, null), l("aporte", 500, null)]);
    expect(r.formas).toEqual([{ forma: "sem_forma", rotulo: "Sem forma informada", valor_centavos: 1500, percentual: 100 }]);
  });

  test("recebimento de fiado e caixa inicial contam pela forma; saídas não entram", () => {
    const r = agruparEntradasPorForma([
      l("recebimento_fiado", 2000, "pix"),
      l("aporte", 30000, "dinheiro"),
      l("despesa", 1000, "pix"),
      l("retirada_pessoal", 10000, "dinheiro"),
    ]);
    expect(r.total).toBe(32000);
    expect(r.formas.map((f) => f.forma)).toEqual(["dinheiro", "pix"]);
  });

  test("o total bate com o 'Entrou' de calcularSaldo", () => {
    const lista = [
      l("venda", 18000, "pix"),
      l("venda", 6000, "fiado"),
      l("venda", 7500, "cartao"),
      l("recebimento_fiado", 2000, "pix"),
      l("aporte", 30000, "dinheiro"),
      l("venda", 1234, "outro"),
      l("venda", 999, null),
      l("despesa", 4200, "pix"),
      l("venda", 5000, "pix", "2026-11-29T10:00:00Z"),
    ];
    expect(agruparEntradasPorForma(lista).total).toBe(calcularSaldo(lista).entradas);
  });

  test("só mostra formas com valor > 0", () => {
    const r = agruparEntradasPorForma([l("venda", 1000, "pix"), l("despesa", 500, "dinheiro")]);
    expect(r.formas.map((f) => f.forma)).toEqual(["pix"]);
  });

  test("empate de valor segue a ordem Pix, Dinheiro, Cartão", () => {
    const r = agruparEntradasPorForma([l("venda", 1000, "cartao"), l("venda", 1000, "dinheiro"), l("venda", 1000, "pix")]);
    expect(r.formas.map((f) => f.forma)).toEqual(["pix", "dinheiro", "cartao"]);
    expect(r.formas.map((f) => f.percentual)).toEqual([34, 33, 33]);
  });

  test("retiradas pessoais somadas à parte; anuladas e fiado não contam", () => {
    const r = agruparEntradasPorForma([
      l("retirada_pessoal", 10000, null),
      l("retirada_pessoal", 2500, "pix"),
      l("retirada_pessoal", 9900, "dinheiro", "2026-11-29T10:00:00Z"),
      l("despesa", 3000, "dinheiro"),
    ]);
    expect(r.retiradas).toBe(12500);
    expect(r.total).toBe(0);
  });
});

describe("percentuaisInteiros", () => {
  test("lista vazia", () => {
    expect(percentuaisInteiros([])).toEqual([]);
  });

  test("total zero devolve zeros", () => {
    expect(percentuaisInteiros([0, 0])).toEqual([0, 0]);
  });

  test("um valor só é 100%", () => {
    expect(percentuaisInteiros([4990])).toEqual([100]);
  });

  test("terços somam 100, sem passar", () => {
    expect(percentuaisInteiros([1, 1, 1])).toEqual([34, 33, 33]);
  });

  test("arredondar cada um sozinho daria 101; o maior resto dá 100", () => {
    // 50,5 + 25,5 + 24 = 100; Math.round daria 51 + 26 + 24 = 101.
    const r = percentuaisInteiros([505, 255, 240]);
    expect(r.reduce((s, v) => s + v, 0)).toBe(100);
    expect(r).toEqual([51, 25, 24]);
  });

  test("soma sempre 100 em valores variados", () => {
    const casos = [
      [1, 2, 3, 4, 5],
      [9999, 1],
      [333, 333, 334],
      [5000, 3600, 900, 499, 1],
    ];
    for (const valores of casos) {
      const r = percentuaisInteiros(valores);
      expect(r.reduce((s, v) => s + v, 0)).toBe(100);
      r.forEach((p) => expect(p).toBeGreaterThanOrEqual(0));
    }
  });
});
