import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { limparAparelho } from "@/lib/chat/aparelho";
import { CHAVE_STORAGE } from "@/lib/chat/conversa";
import { criarContaSupabase } from "@/lib/conta/supabase";

const USUARIO = "aaaaaaaa-0000-4000-8000-00000000000a";

/** Clientes falsos: só o que a conta usa. */
function montar({ erroAoApagar = null as { message: string; status: number } | null, linhas = 0, teto = 1000 } = {}) {
  const deleteUser = vi.fn(async () => ({ data: {}, error: erroAoApagar }));
  const rpc = vi.fn(async () => ({ data: null, error: null }));
  const signOut = vi.fn(async () => ({ error: null }));
  const apagarCookiesDaSessao = vi.fn(async () => {});
  const filtros: [string, unknown][] = [];
  const todas = Array.from({ length: linhas }, (_, i) => ({ id: String(i) }));
  const consulta = {
    select: () => consulta,
    eq: (coluna: string, valor: unknown) => {
      filtros.push([coluna, valor]);
      return consulta;
    },
    order: () => consulta,
    // O servidor pode devolver menos que o pedido (teto de linhas do projeto).
    range: async (de: number, ate: number) => ({ data: todas.slice(de, Math.min(ate + 1, de + teto)), error: null }),
    limit: async () => ({ count: null, error: { code: "PGRST205", message: "sem tabela" } }),
  };
  const conta = criarContaSupabase({
    supabase: { from: () => consulta, auth: { signOut } } as unknown as SupabaseClient,
    admin: { rpc, auth: { admin: { deleteUser } } } as unknown as SupabaseClient,
    userId: USUARIO,
    apagarCookiesDaSessao,
  });
  return { conta, deleteUser, rpc, signOut, apagarCookiesDaSessao, filtros };
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("conta no Supabase", () => {
  test("apagar remove o usuário da sessão e encerra a sessão deste aparelho", async () => {
    const m = montar();
    await m.conta.apagar();
    expect(m.deleteUser).toHaveBeenCalledWith(USUARIO);
    expect(m.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(m.apagarCookiesDaSessao).toHaveBeenCalled();
  });

  test("se não apagar, avisa e a pessoa continua logada", async () => {
    const m = montar({ erroAoApagar: { message: "banco fora", status: 500 } });
    await expect(m.conta.apagar()).rejects.toThrow(/apagar a conta/);
    expect(m.signOut).not.toHaveBeenCalled();
    expect(m.apagarCookiesDaSessao).not.toHaveBeenCalled();
  });

  test("conta que já não existe, ou falha ao sair: os cookies saem do mesmo jeito", async () => {
    const sumida = montar({ erroAoApagar: { message: "User not found", status: 404 } });
    await sumida.conta.apagar();
    expect(sumida.apagarCookiesDaSessao).toHaveBeenCalled();

    const semRede = montar();
    semRede.signOut.mockRejectedValueOnce(new Error("rede"));
    await semRede.conta.apagar();
    expect(semRede.apagarCookiesDaSessao).toHaveBeenCalled();
  });

  test("zerar chama a função do banco com o id da sessão", async () => {
    const m = montar();
    await m.conta.zerar();
    expect(m.rpc).toHaveBeenCalledWith("zerar_dados_da_conta", { p_user_id: USUARIO });
    expect(m.deleteUser).not.toHaveBeenCalled();
  });

  test("a exportação não vem cortada pelo teto de linhas do servidor", async () => {
    const m = montar({ linhas: 2300, teto: 500 });
    expect(await m.conta.lancamentos()).toHaveLength(2300);
    expect(m.filtros.every(([c, v]) => c === "user_id" && v === USUARIO)).toBe(true);
  });

  test("sem tabela de produtos: conta zero", async () => {
    expect(await montar().conta.contarProdutos()).toBe(0);
  });
});

describe("limparAparelho", () => {
  const falso = (iniciais: Record<string, string>) => {
    const m = new Map(Object.entries(iniciais));
    return {
      get length() {
        return m.size;
      },
      key: (i: number) => [...m.keys()][i] ?? null,
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => void m.set(k, v),
      removeItem: (k: string) => void m.delete(k),
      chaves: () => [...m.keys()],
    };
  };

  afterEach(() => vi.unstubAllGlobals());

  test("tira a conversa e a chave Pix, e não mexe no que não é do app", () => {
    const sessionStorage = falso({ [CHAVE_STORAGE]: "[]", outro: "1" });
    const localStorage = falso({ "meiva:chave-pix": "a@b.c", "meiva:nova": "x", tema: "claro" });
    vi.stubGlobal("window", { sessionStorage, localStorage });
    limparAparelho();
    expect(sessionStorage.chaves()).toEqual(["outro"]);
    expect(localStorage.chaves()).toEqual(["tema"]);
  });
});
