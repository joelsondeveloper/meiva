import { describe, expect, test } from "vitest";
import { BancoMemoria, RepositorioMemoria } from "@/lib/agente/repositorio-memoria";
import { emailValido, estaConvidado, normalizarEmail } from "@/lib/auth/convite";
import { criarCotasMemoria, LIMITES_PADRAO, lerLimites } from "@/lib/cotas";
import { anularLancamento, corrigirLancamento, restaurarLancamento } from "@/lib/lancamentos/acoes";
import type { Lancamento } from "@/lib/interpreter/schema";
import { montarResumoCaixa } from "@/lib/lancamentos/resumo";
import type { SupabaseClient } from "@supabase/supabase-js";

const A = "aaaaaaaa-0000-4000-8000-00000000000a";
const B = "bbbbbbbb-0000-4000-8000-00000000000b";
const HOJE = "2026-03-10";

const venda = (descricao: string, valor: number, extra: Partial<Lancamento> = {}): Lancamento => ({
  tipo: "entrada",
  natureza: "venda",
  valor_centavos: valor,
  descricao,
  forma_pagamento: "pix",
  pessoa: null,
  data: HOJE,
  ...extra,
});

function duasContas() {
  const banco = new BancoMemoria();
  return {
    a: new RepositorioMemoria([], { banco, userId: A }),
    b: new RepositorioMemoria([], { banco, userId: B }),
  };
}

describe("convite: normalização e regra", () => {
  test("normalizarEmail: minúsculas e sem espaços nas pontas", () => {
    expect(normalizarEmail("  Maria.Silva@Gmail.COM ")).toBe("maria.silva@gmail.com");
  });

  test("emailValido devolve o e-mail normalizado ou null", () => {
    expect(emailValido(" Ana@Loja.com.br ")).toBe("ana@loja.com.br");
    expect(emailValido("ana@")).toBeNull();
    expect(emailValido("sem-arroba")).toBeNull();
    expect(emailValido("")).toBeNull();
    expect(emailValido(42)).toBeNull();
    expect(emailValido(`${"a".repeat(250)}@x.com`)).toBeNull();
  });

  /** Cliente falso: só responde a convidados.select().eq("email", x).maybeSingle(). */
  function adminCom(lista: string[]) {
    const consultas: string[] = [];
    const admin = {
      from(tabela: string) {
        expect(tabela).toBe("convidados");
        return {
          select: () => ({
            eq: (coluna: string, valor: string) => {
              expect(coluna).toBe("email");
              consultas.push(valor);
              return { maybeSingle: async () => ({ data: lista.includes(valor) ? { email: valor } : null, error: null }) };
            },
          }),
        };
      },
    } as unknown as SupabaseClient;
    return { admin, consultas };
  }

  test("estaConvidado consulta sempre o e-mail normalizado", async () => {
    const { admin, consultas } = adminCom(["maria@gmail.com"]);
    expect(await estaConvidado(admin, " MARIA@gmail.com")).toBe(true);
    expect(await estaConvidado(admin, "joao@gmail.com")).toBe(false);
    expect(consultas).toEqual(["maria@gmail.com", "joao@gmail.com"]);
  });

  test("falha do banco não vira 'liberado'", async () => {
    const admin = {
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: { message: "fora" } }) }) }) }),
    } as unknown as SupabaseClient;
    await expect(estaConvidado(admin, "maria@gmail.com")).rejects.toThrow(/convite/);
  });
});

describe("cotas diárias", () => {
  test("limites padrão 200 mensagens e 30 áudios; variável de ambiente troca; valor inválido volta ao padrão", () => {
    expect(lerLimites({})).toEqual(LIMITES_PADRAO);
    expect(LIMITES_PADRAO).toEqual({ mensagens: 200, audios: 30 });
    expect(lerLimites({ MEIVA_LIMITE_MENSAGENS_DIA: "50", MEIVA_LIMITE_AUDIOS_DIA: "5" })).toEqual({ mensagens: 50, audios: 5 });
    expect(lerLimites({ MEIVA_LIMITE_MENSAGENS_DIA: "muitas", MEIVA_LIMITE_AUDIOS_DIA: "-1" })).toEqual(LIMITES_PADRAO);
  });

  test("barra no limite, separa mensagens de áudios e uma pessoa da outra", async () => {
    let agora = new Date("2026-03-10T12:00:00-03:00").getTime();
    const cotas = criarCotasMemoria({ mensagens: 2, audios: 1 }, () => agora);
    const a = cotas.paraUsuario(A);
    expect((await a.consumir("mensagens")).ok).toBe(true);
    expect((await a.consumir("mensagens")).ok).toBe(true);
    const barrada = await a.consumir("mensagens");
    expect(barrada.ok).toBe(false);
    expect(barrada.tenteEmSegundos).toBe(12 * 3600); // até a meia-noite de Brasília
    expect((await a.consumir("audios")).ok).toBe(true);
    expect((await a.consumir("audios")).ok).toBe(false);
    expect((await cotas.paraUsuario(B).consumir("mensagens")).ok).toBe(true);

    // 23:59 em Brasília (já 02:59 UTC do dia seguinte) ainda é o mesmo dia.
    agora = new Date("2026-03-10T23:59:00-03:00").getTime();
    expect((await a.consumir("mensagens")).ok).toBe(false);
    // Meia-noite em Brasília: zera.
    agora = new Date("2026-03-11T00:00:00-03:00").getTime();
    expect((await a.consumir("mensagens")).ok).toBe(true);
    expect((await a.consumir("audios")).ok).toBe(true);
  });
});

describe("repositório por conta (em memória, como o RLS no banco)", () => {
  test("A não vê os lançamentos de B em nenhuma consulta", async () => {
    const { a, b } = duasContas();
    const [deA] = await a.inserir([venda("blusa", 5000), venda("saia fiado", 3000, { forma_pagamento: "fiado", pessoa: "Marta" })]);
    const [deB] = await b.inserir([venda("calça", 7000)]);

    expect((await a.listar()).map((l) => l.descricao)).toEqual(["blusa", "saia fiado"]);
    expect((await b.listar()).map((l) => l.descricao)).toEqual(["calça"]);
    expect((await b.listar({ incluirAnulados: true })).map((l) => l.descricao)).toEqual(["calça"]);
    expect(await b.aReceber()).toEqual({ total: 0, porPessoa: [] });
    expect((await b.ultimos(10)).map((l) => l.id)).toEqual([deB.id]);
    expect(await b.buscarPorId(deA.id)).toBeNull();
    expect(a.todos()).toHaveLength(2);
    expect(b.todos()).toHaveLength(1);

    const resumoB = await montarResumoCaixa(b, HOJE);
    expect(resumoB.saldoAcumulado).toBe(7000);
    expect(resumoB.aReceber.total).toBe(0);
  });

  test("anular, restaurar e corrigir não atravessam contas", async () => {
    const { a, b } = duasContas();
    const [deA] = await a.inserir([venda("blusa", 5000)]);

    expect(await anularLancamento(b, deA.id)).toBeNull();
    expect(await b.anular(deA.id)).toBeNull();
    expect(await b.atualizar(deA.id, { valor_centavos: 1 })).toBeNull();
    expect(await b.substituir(deA.id, venda("golpe", 1))).toBeNull();
    expect(await corrigirLancamento(b, deA.id, { valor_centavos: 1, descricao: "golpe", forma_pagamento: "pix" }, HOJE)).toMatchObject({
      ok: false,
      motivo: "nao_existe",
    });
    expect(a.todos()).toEqual([expect.objectContaining({ id: deA.id, valor_centavos: 5000, anulado_em: null })]);
    expect(b.todos()).toEqual([]);

    await anularLancamento(a, deA.id);
    expect(await restaurarLancamento(b, deA.id)).toBeNull();
    expect((await a.buscarPorId(deA.id))?.anulado_em).not.toBeNull();
  });

  test("os ids são únicos no banco todo (o de B nunca coincide com o de A)", async () => {
    const { a, b } = duasContas();
    const [x] = await a.inserir([venda("x", 100)]);
    const [y] = await b.inserir([venda("y", 100)]);
    expect(x.id).not.toBe(y.id);
  });
});
