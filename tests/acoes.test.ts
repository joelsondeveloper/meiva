import { beforeEach, describe, expect, test } from "vitest";
import { RepositorioMemoria } from "@/lib/agente/repositorio-memoria";
import type { Lancamento } from "@/lib/interpreter/schema";
import { anularLancamento, corrigirLancamento, restaurarLancamento } from "@/lib/lancamentos/acoes";
import { montarResumoCaixa, resumoDoDia } from "@/lib/lancamentos/resumo";

const HOJE = "2026-03-10";

const l = (
  natureza: Lancamento["natureza"],
  valor_centavos: number,
  descricao: string,
  forma_pagamento: Lancamento["forma_pagamento"],
  pessoa: string | null = null,
): Lancamento => ({
  natureza,
  tipo: natureza === "despesa" || natureza === "retirada_pessoal" ? "saida" : "entrada",
  valor_centavos,
  descricao,
  forma_pagamento,
  pessoa,
  data: HOJE,
});

let repo: RepositorioMemoria;
let ids: Record<"caixa" | "pudim" | "luz" | "fiadoMarta" | "pagouMarta", string>;

beforeEach(async () => {
  repo = new RepositorioMemoria();
  const [caixa, pudim, luz, fiadoMarta, pagouMarta] = await repo.inserir([
    l("aporte", 10000, "troco", "dinheiro"),
    l("venda", 5000, "pudim", "pix"),
    l("despesa", 3000, "luz", "pix"),
    l("venda", 4000, "bolo", "fiado", "Marta"),
    l("recebimento_fiado", 1500, "Marta pagou parte", "dinheiro", "Marta"),
  ]);
  ids = { caixa: caixa.id, pudim: pudim.id, luz: luz.id, fiadoMarta: fiadoMarta.id, pagouMarta: pagouMarta.id };
});

const resumo = () => montarResumoCaixa(repo, HOJE);
const deveMarta = async () => (await resumo()).aReceber.porPessoa.find((d) => d.pessoa === "Marta")?.valor_centavos ?? 0;

describe("estado inicial (base dos outros testes)", () => {
  test("saldo, dinheiro no caixa e fiado fora do saldo", async () => {
    const r = await resumo();
    // 100 + 50 - 30 + 15 (o fiado de 40 não entra)
    expect(r.dia.saldo).toBe(13500);
    expect(r.saldoAcumulado).toBe(13500);
    expect(r.dia.vendasFiado).toBe(4000);
    expect(await deveMarta()).toBe(2500);
  });
});

describe("anular", () => {
  test("anular uma venda fiado reduz a conta em aberto da pessoa e não mexe no saldo", async () => {
    await anularLancamento(repo, ids.fiadoMarta);
    const r = await resumo();
    // Ela devia 40 - 15; sem o fiado, o pagamento de 15 fica maior que a dívida: ninguém deve.
    expect(await deveMarta()).toBe(0);
    expect(r.aReceber.total).toBe(0);
    expect(r.dia.saldo).toBe(13500);
    expect(r.dia.vendasFiado).toBe(0);
  });

  test("anular um pagamento de fiado devolve o débito e tira o dinheiro do caixa", async () => {
    await anularLancamento(repo, ids.pagouMarta);
    const r = await resumo();
    expect(await deveMarta()).toBe(4000);
    expect(r.dia.saldo).toBe(12000);
    expect(r.saldoAcumulado).toBe(12000);
    expect(r.dia.recebimentosFiado).toBe(0);
  });

  test("anular venda e gasto recalcula saldo e dinheiro no caixa", async () => {
    await anularLancamento(repo, ids.pudim);
    expect((await resumo()).dia.saldo).toBe(8500);
    await anularLancamento(repo, ids.luz);
    const r = await resumo();
    expect(r.dia.saldo).toBe(11500);
    expect(r.saldoAcumulado).toBe(11500);
    expect(r.dia.vendas).toBe(0);
    expect(r.dia.despesas).toBe(0);
  });

  test("anular duas vezes é inofensivo", async () => {
    const primeira = await anularLancamento(repo, ids.pudim);
    const depois1 = await resumo();
    const segunda = await anularLancamento(repo, ids.pudim);
    expect(segunda?.anulado_em).toBe(primeira?.anulado_em);
    expect(await resumo()).toEqual(depois1);
  });

  test("id que não existe devolve null e não muda nada", async () => {
    const antes = await resumo();
    expect(await anularLancamento(repo, "00000000-0000-4000-8000-999999999999")).toBeNull();
    expect(await resumo()).toEqual(antes);
  });

  test("o anulado continua no extrato do dia, marcado, e não conta", async () => {
    await anularLancamento(repo, ids.pudim);
    const { lancamentos, resumo: r } = await resumoDoDia(repo, HOJE);
    expect(lancamentos).toHaveLength(5);
    expect(lancamentos.find((x) => x.id === ids.pudim)?.anulado_em).toEqual(expect.any(String));
    expect(r.dia.saldo).toBe(8500);
  });
});

describe("restaurar", () => {
  test.each(["caixa", "pudim", "luz", "fiadoMarta", "pagouMarta"] as const)(
    "restaurar %s volta exatamente ao estado anterior",
    async (qual) => {
      const antes = await resumo();
      await anularLancamento(repo, ids[qual]);
      expect(await resumo()).not.toEqual(antes);
      const restaurado = await restaurarLancamento(repo, ids[qual]);
      expect(restaurado?.anulado_em).toBeNull();
      expect(await resumo()).toEqual(antes);
    },
  );

  test("restaurar o que está ativo (ou restaurar duas vezes) é inofensivo", async () => {
    const antes = await resumo();
    expect((await restaurarLancamento(repo, ids.pudim))?.anulado_em).toBeNull();
    await anularLancamento(repo, ids.pudim);
    await restaurarLancamento(repo, ids.pudim);
    await restaurarLancamento(repo, ids.pudim);
    expect(await resumo()).toEqual(antes);
  });
});

describe("corrigir (anula o antigo e cria o novo)", () => {
  test("troca o valor sem perder histórico e recalcula o saldo", async () => {
    const r = await corrigirLancamento(repo, ids.pudim, { valor_centavos: 6000, descricao: "pudim grande", forma_pagamento: "pix" }, HOJE);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.anulado).toMatchObject({ id: ids.pudim, valor_centavos: 5000, anulado_em: expect.any(String) });
    expect(r.criado).toMatchObject({ valor_centavos: 6000, descricao: "pudim grande", natureza: "venda", data: HOJE, anulado_em: null });
    // O novo fica no mesmo lugar do dia.
    expect(r.criado.created_at).toBe(r.anulado.created_at);
    expect((await resumo()).dia.saldo).toBe(14500);
    // As duas linhas ficam guardadas.
    expect(repo.todos()).toHaveLength(6);
  });

  test("corrigir uma venda fiado ajusta a conta em aberto da pessoa", async () => {
    await corrigirLancamento(repo, ids.fiadoMarta, { valor_centavos: 5000, descricao: "bolo", forma_pagamento: "fiado" }, HOJE);
    expect(await deveMarta()).toBe(3500);
    expect((await resumo()).dia.saldo).toBe(13500);
  });

  test("venda fiado que foi paga na hora: sai do a receber e entra no saldo", async () => {
    await corrigirLancamento(repo, ids.fiadoMarta, { valor_centavos: 4000, descricao: "bolo", forma_pagamento: "pix" }, HOJE);
    expect(await deveMarta()).toBe(0);
    expect((await resumo()).dia.saldo).toBe(17500);
  });

  test("venda à vista que virou fiado sai do saldo e precisa de pessoa", async () => {
    const semPessoa = await corrigirLancamento(repo, ids.pudim, { valor_centavos: 5000, descricao: "pudim", forma_pagamento: "fiado" }, HOJE);
    expect(semPessoa).toMatchObject({ ok: false, motivo: "regra", mensagem: "Para vender fiado, diga para quem." });
    expect(repo.todos().find((x) => x.id === ids.pudim)?.anulado_em).toBeNull();

    const comPessoa = await corrigirLancamento(
      repo,
      ids.pudim,
      { valor_centavos: 5000, descricao: "pudim", forma_pagamento: "fiado", pessoa: "João" },
      HOJE,
    );
    expect(comPessoa.ok).toBe(true);
    const r = await resumo();
    expect(r.dia.saldo).toBe(8500);
    expect(r.aReceber.porPessoa.find((d) => d.pessoa === "João")?.valor_centavos).toBe(5000);
  });

  test("regras do servidor: pagamento de fiado não vira fiado; aporte não vira fiado", async () => {
    const a = await corrigirLancamento(repo, ids.pagouMarta, { valor_centavos: 1500, descricao: "x", forma_pagamento: "fiado" }, HOJE);
    expect(a).toMatchObject({ ok: false, motivo: "regra" });
    const b = await corrigirLancamento(repo, ids.caixa, { valor_centavos: 10000, descricao: "troco", forma_pagamento: "fiado" }, HOJE);
    expect(b).toMatchObject({ ok: false, motivo: "regra" });
    expect(repo.todos()).toHaveLength(5);
  });

  test("sem mudança não cria nada", async () => {
    const r = await corrigirLancamento(repo, ids.pudim, { valor_centavos: 5000, descricao: "pudim", forma_pagamento: "pix" }, HOJE);
    expect(r).toMatchObject({ ok: false, motivo: "igual" });
    expect(repo.todos()).toHaveLength(5);
  });

  test("não corrige anulado nem id inexistente", async () => {
    await anularLancamento(repo, ids.pudim);
    const correcao = { valor_centavos: 1, descricao: "x", forma_pagamento: "pix" as const };
    expect(await corrigirLancamento(repo, ids.pudim, correcao, HOJE)).toMatchObject({ ok: false, motivo: "anulado" });
    expect(await corrigirLancamento(repo, "00000000-0000-4000-8000-999999999999", correcao, HOJE)).toMatchObject({
      ok: false,
      motivo: "nao_existe",
    });
    expect(repo.todos()).toHaveLength(5);
  });

  test("desfazer a correção (anular o novo e restaurar o antigo) volta ao estado anterior", async () => {
    const antes = await resumo();
    const r = await corrigirLancamento(repo, ids.luz, { valor_centavos: 9900, descricao: "luz", forma_pagamento: "dinheiro" }, HOJE);
    if (!r.ok) throw new Error("devia corrigir");
    await anularLancamento(repo, r.criado.id);
    await restaurarLancamento(repo, r.anulado.id);
    expect(await resumo()).toEqual(antes);
  });
});
