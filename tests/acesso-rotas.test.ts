import { readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { beforeEach, describe, expect, test, vi } from "vitest";

/*
 * A segunda tranca: cada rota de dados, IA e áudio, chamada DIRETO (como se o
 * proxy não existisse), com o contexto.ts de verdade. Só quem tem sessão,
 * convite e aceite da versão atual passa; os outros recebem 401 e nenhuma
 * tabela é tocada, nenhuma IA é chamada.
 */

const banco = vi.hoisted(() => ({
  userId: null as string | null,
  /** Resposta de public.meu_acesso; null = o banco não responde. */
  acesso: null as { liberado: boolean; aceites: { documento: string; versao: string }[] } | null,
  /** Tudo o que tocou dados, service_role ou IA. Tem que ficar vazio. */
  toques: [] as string[],
}));

vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [], get: () => undefined, delete: () => {} }) }));
vi.mock("@/lib/supabase/env", async (original) => ({
  ...(await original<typeof import("@/lib/supabase/env")>()),
  supabaseConfigurado: () => true,
}));
vi.mock("@/lib/supabase/server", () => ({
  criarClienteSupabase: async () => ({
    from: (tabela: string) => {
      banco.toques.push(`tabela ${tabela}`);
      throw new Error("tabela tocada");
    },
    rpc: async (nome: string) => {
      if (nome !== "meu_acesso") {
        banco.toques.push(`rpc ${nome}`);
        throw new Error("rpc tocada");
      }
      return banco.acesso ? { data: banco.acesso, error: null } : { data: null, error: { message: "fora do ar" } };
    },
  }),
  idDoUsuario: async () => banco.userId,
}));
vi.mock("@/lib/supabase/admin", () => ({
  getSupabaseAdminClient: () => {
    banco.toques.push("service_role");
    throw new Error("service_role tocada");
  },
}));
vi.mock("@/lib/llm/openrouter", () => ({
  getOpenRouterClient: () => {
    banco.toques.push("IA");
    throw new Error("IA tocada");
  },
  getOpenRouterModel: () => "teste/modelo",
}));

const { esquecerAcessos } = await import("@/lib/auth/acesso");
const { DOCUMENTOS } = await import("@/lib/legal/versoes");
const ACEITES_DE_HOJE = Object.entries(DOCUMENTOS).map(([documento, { versao }]) => ({ documento, versao }));

const ID = "00000000-0000-4000-8000-000000000001";
const METODOS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;
type Handler = (request: Request, ctx: { params: Promise<{ id: string }> }) => Promise<Response>;

const RAIZ = join(process.cwd(), "src", "app");
const arquivosDeRota = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? arquivosDeRota(join(dir, e.name)) : e.name === "route.ts" ? [join(dir, e.name)] : [],
  );

/** [método, caminho, handler] de tudo o que existe em src/app/api: rota nova entra sozinha no teste. */
const ROTAS = (
  await Promise.all(
    arquivosDeRota(join(RAIZ, "api")).map(async (arquivo) => {
      const modulo = (await import(/* @vite-ignore */ pathToFileURL(arquivo).href)) as Record<string, Handler>;
      const caminho = "/" + relative(RAIZ, join(arquivo, "..")).split(sep).join("/");
      return METODOS.filter((m) => modulo[m]).map((m): [string, string, Handler] => [m, caminho, modulo[m]]);
    }),
  )
).flat();

const chamar = (metodo: string, caminho: string, handler: Handler) =>
  handler(
    new Request(`http://localhost${caminho.replace("[id]", ID)}`, {
      method: metodo,
      ...(metodo === "GET" ? {} : { body: "{}", headers: { "content-type": "application/json" } }),
    }),
    { params: Promise.resolve({ id: ID }) },
  );

beforeEach(() => {
  banco.userId = "aaaaaaaa-0000-4000-8000-00000000000a";
  banco.acesso = null;
  banco.toques = [];
  esquecerAcessos();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

test("acha as rotas de verdade, entre elas a IA e o áudio", () => {
  const nomes = ROTAS.map(([m, c]) => `${m} ${c}`);
  expect(nomes.length).toBeGreaterThanOrEqual(24);
  expect(nomes).toContain("POST /api/interpret");
  expect(nomes).toContain("POST /api/transcrever");
  expect(nomes).toContain("GET /api/lancamentos");
});

describe.each([
  ["sem sessão", null, { liberado: true, aceites: ACEITES_DE_HOJE }],
  ["com sessão e sem convite", "a", { liberado: false, aceites: [] }],
  ["sem convite, mas com os termos aceitos", "a", { liberado: false, aceites: ACEITES_DE_HOJE }],
  ["com convite e sem aceite", "a", { liberado: true, aceites: [] }],
  ["com aceite de versão antiga", "a", { liberado: true, aceites: ACEITES_DE_HOJE.map((a) => ({ ...a, versao: "2020-01-v1" })) }],
])("%s", (_caso, quem, acesso) => {
  test.each(ROTAS)("%s %s responde 401 sem tocar em dado nem em IA", async (metodo, caminho, handler) => {
    if (!quem) banco.userId = null;
    banco.acesso = acesso;
    const res = await chamar(metodo, caminho, handler);
    expect(res.status).toBe(401);
    expect(banco.toques).toEqual([]);
  });
});

describe("o banco não responde à conferência", () => {
  test.each(ROTAS)("%s %s falha fechada", async (metodo, caminho, handler) => {
    const res = await chamar(metodo, caminho, handler).catch((e: Error) => e);
    if (res instanceof Response) expect(res.status).toBeGreaterThanOrEqual(400);
    else expect(res.name).toBe("ErroDeAcesso");
    expect(banco.toques).toEqual([]);
  });
});

test("liberado passa da tranca (a conferência não barra todo mundo)", async () => {
  banco.acesso = { liberado: true, aceites: ACEITES_DE_HOJE };
  const [metodo, caminho, handler] = ROTAS.find(([m, c]) => m === "GET" && c === "/api/lancamentos")!;
  await chamar(metodo, caminho, handler).catch(() => {});
  expect(banco.toques.length).toBeGreaterThan(0);
});
