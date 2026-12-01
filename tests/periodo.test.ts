import { describe, expect, test } from "vitest";
import { dataPorExtenso, inicioDoPeriodo, lerPeriodo, somarDias } from "@/lib/dados/periodo";
import { cenarioDemoAtivo, dadosDemo } from "@/lib/dados/repositorio";
import { calcularAReceber } from "@/lib/lancamentos/saldo";

describe("período do Resumo", () => {
  test("lerPeriodo aceita só os períodos conhecidos", () => {
    expect(lerPeriodo("semana")).toBe("semana");
    expect(lerPeriodo("mes")).toBe("mes");
    expect(lerPeriodo("ano")).toBe("hoje");
    expect(lerPeriodo(undefined)).toBe("hoje");
    expect(lerPeriodo(["mes"])).toBe("hoje");
  });

  test("somarDias atravessa mês e ano", () => {
    expect(somarDias("2026-03-01", -1)).toBe("2026-02-28");
    expect(somarDias("2026-12-31", 1)).toBe("2027-01-01");
  });

  test("início de cada período (inclusive)", () => {
    expect(inicioDoPeriodo("hoje", "2026-11-25")).toBe("2026-11-25");
    expect(inicioDoPeriodo("semana", "2026-11-25")).toBe("2026-11-19");
    expect(inicioDoPeriodo("mes", "2026-11-25")).toBe("2026-11-01");
  });

  test("data por extenso, sem depender do fuso", () => {
    expect(dataPorExtenso("2026-11-01")).toBe("1 de novembro");
  });
});

describe("dados de demonstração", () => {
  test("terminam hoje e têm fiados em aberto para as telas", () => {
    const dados = dadosDemo("2026-11-25");
    expect(dados.at(-1)?.data).toBe("2026-11-25");
    const { porPessoa } = calcularAReceber(dados);
    expect(porPessoa.map((p) => p.pessoa)).toEqual(["Marta", "João", "Rosa Lima", "Dona Cida"]);
  });

  test("o total devido é R$ 230 em todos os cenários (Rosa e Paulo inclusos)", () => {
    for (const cenario of ["1", "varias", "so-pix", "sem-entradas"] as const) {
      const dados = dadosDemo("2026-11-25", cenario);
      const devido = cenario === "1" ? 23000 : 19000; // só o "1" tem o fiado de hoje da Marta
      expect(calcularAReceber(dados).total).toBe(devido);
    }
  });

  test("só ligam em desenvolvimento, nunca em produção", () => {
    expect(cenarioDemoAtivo({ NODE_ENV: "development", MEIVA_DADOS_DEMO: "1" })).toBe("1");
    expect(cenarioDemoAtivo({ NODE_ENV: "development", MEIVA_DADOS_DEMO: "so-pix" })).toBe("so-pix");
    expect(cenarioDemoAtivo({ NODE_ENV: "production", MEIVA_DADOS_DEMO: "1" })).toBeNull();
    expect(
      cenarioDemoAtivo({ NODE_ENV: "development", VERCEL_ENV: "production", MEIVA_DADOS_DEMO: "1" }),
    ).toBeNull();
    expect(cenarioDemoAtivo({ NODE_ENV: "development", MEIVA_DADOS_DEMO: "toString" })).toBeNull();
    expect(cenarioDemoAtivo({ NODE_ENV: "development" })).toBeNull();
  });

  test("MEIVA_DADOS_DEMO é ignorado em produção, nos previews da Vercel, no build e nos testes", () => {
    const demo = { MEIVA_DADOS_DEMO: "1" };
    expect(cenarioDemoAtivo({ ...demo, NODE_ENV: "production" })).toBeNull();
    expect(cenarioDemoAtivo({ ...demo, NODE_ENV: "production", VERCEL_ENV: "production" })).toBeNull();
    expect(cenarioDemoAtivo({ ...demo, NODE_ENV: "production", VERCEL_ENV: "preview" })).toBeNull();
    expect(cenarioDemoAtivo({ ...demo, NODE_ENV: "development", VERCEL_ENV: "preview" })).toBeNull();
    expect(cenarioDemoAtivo({ ...demo, NODE_ENV: "test" })).toBeNull();
    expect(cenarioDemoAtivo({ ...demo })).toBeNull();
    // Só o `next dev` no computador (ou o `vercel dev`) liga.
    expect(cenarioDemoAtivo({ ...demo, NODE_ENV: "development", VERCEL_ENV: "development" })).toBe("1");
  });
});
