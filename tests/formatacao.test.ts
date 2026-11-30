import { describe, expect, test } from "vitest";
import { centavosParaCampo, formatarCentavos, lerValorEmCentavos, rotuloForma, rotuloTipo } from "@/lib/formatacao";

// O Intl usa espaço não separável (U+00A0) entre "R$" e o número.
const normaliza = (s: string) => s.replace(/\s/g, " ");

describe("formatarCentavos", () => {
  test.each([
    [4990, "R$ 49,90"],
    [15000, "R$ 150,00"],
    [0, "R$ 0,00"],
    [5, "R$ 0,05"],
    [123456789, "R$ 1.234.567,89"],
    [-7500, "-R$ 75,00"],
  ])("%i -> %s", (centavos, esperado) => {
    expect(normaliza(formatarCentavos(centavos))).toBe(esperado);
  });

  test("rejeita valor não inteiro", () => {
    expect(() => formatarCentavos(49.9)).toThrow(TypeError);
  });
});

describe("rótulos", () => {
  test("tipo e forma em português", () => {
    expect(rotuloTipo("saida")).toBe("Saída");
    expect(rotuloForma("cartao")).toBe("Cartão");
    expect(rotuloForma(null)).toBe("Não informada");
  });
});

describe("lerValorEmCentavos (campo de valor do Corrigir)", () => {
  test.each([
    ["50", 5000],
    ["50,5", 5050],
    ["49,90", 4990],
    ["0,99", 99],
    ["1.234,56", 123456],
    ["1.234", 123400],
    ["49.90", 4990],
    ["R$ 12", 1200],
    [" 7,00 ", 700],
  ])("%s -> %i centavos", (texto, centavos) => {
    expect(lerValorEmCentavos(texto)).toBe(centavos);
  });

  test.each(["", "abc", "0", "0,00", "-5", "1,234", "12,3,4", "5,"])("%j não é valor", (texto) => {
    expect(lerValorEmCentavos(texto)).toBeNull();
  });

  test("ida e volta com o campo preenchido", () => {
    expect(centavosParaCampo(123456)).toBe("1.234,56");
    expect(lerValorEmCentavos(centavosParaCampo(123456))).toBe(123456);
    expect(lerValorEmCentavos(centavosParaCampo(5000))).toBe(5000);
  });
});
