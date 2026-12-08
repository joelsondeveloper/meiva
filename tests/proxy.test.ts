import { readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

// A renovação da sessão (Supabase) é trocada por um falso: o teste diz quem está logado.
const sessao = vi.hoisted(() => ({ userId: null as string | null, chamadas: 0 }));
vi.mock("@/lib/supabase/sessao-proxy", async (original) => ({
  ...(await original<typeof import("@/lib/supabase/sessao-proxy")>()),
  atualizarSessao: async (request: NextRequest) => {
    sessao.chamadas++;
    const resposta = NextResponse.next({ request });
    // Simula a renovação gravando um cookie, para conferir que ele não se perde no redirecionamento.
    resposta.cookies.set("sb-teste-auth-token", "renovado");
    return { resposta, userId: sessao.userId };
  },
}));

const { ARQUIVOS_PUBLICOS, config, proxy } = await import("@/proxy");
const { ROTAS_PUBLICAS, destinoSeguro } = await import("@/lib/auth/rotas");

const req = (path: string, init?: { method?: string }) => new NextRequest(`http://localhost${path}`, init);

/** NextResponse.next() sinaliza "segue" com este header. */
const passou = (res: Response) => res.headers.get("x-middleware-next") === "1";

beforeEach(() => {
  sessao.userId = null;
  sessao.chamadas = 0;
  vi.stubEnv("MEIVA_DADOS_DEMO", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

/** Toda rota em src/app/api, como caminho de URL (com um id no lugar de [id]). */
function rotasDeApi(): string[] {
  const raiz = join(process.cwd(), "src", "app");
  const andar = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? andar(join(dir, e.name)) : e.name === "route.ts" ? [dir] : [],
    );
  return andar(join(raiz, "api")).map(
    (dir) => "/" + relative(raiz, dir).split(sep).join("/").replace(/\[id\]/g, "00000000-0000-4000-8000-000000000001"),
  );
}

describe("proxy: sem sessão", () => {
  test("acha todas as rotas de API (a lista não pode ficar vazia sem ninguém notar)", () => {
    expect(rotasDeApi().sort()).toEqual(
      [
        "/api/boas-vindas",
        "/api/conta",
        "/api/conta/apagar",
        "/api/conta/csv",
        "/api/conta/zerar",
        "/api/pendencias/00000000-0000-4000-8000-000000000001",
        "/api/pecas/00000000-0000-4000-8000-000000000001",
        "/api/pecas/00000000-0000-4000-8000-000000000001/contagem",
        "/api/produtos",
        "/api/produtos/00000000-0000-4000-8000-000000000001",
        "/api/produtos/00000000-0000-4000-8000-000000000001/pecas",
        "/api/extrato",
        "/api/extrato/csv",
        "/api/habilidades/00000000-0000-4000-8000-000000000001",
        "/api/habilidades/00000000-0000-4000-8000-000000000001/aberta",
        "/api/interpret",
        "/api/lancamentos",
        "/api/lancamentos/00000000-0000-4000-8000-000000000001/corrigir",
        "/api/lancamentos/00000000-0000-4000-8000-000000000001/desfazer",
        "/api/lancamentos/00000000-0000-4000-8000-000000000001/restaurar",
        "/api/perfil",
        "/api/preferencias",
        "/api/sugestoes",
        "/api/transcrever",
      ].sort(),
    );
  });

  test.each([...rotasDeApi(), "/api", "/api/nao-existe"])("API %s responde 401 em JSON", async (path) => {
    for (const method of ["GET", "POST"]) {
      const res = await proxy(req(path, { method }));
      expect(res.status).toBe(401);
      expect(res.headers.get("content-type")).toMatch(/application\/json/);
      expect(await res.json()).toEqual({ error: "Entre na sua conta para continuar." });
    }
  });

  test.each(["/", "/resumo", "/fiados", "/fiados?pessoa=marta", "/ferramentas", "/extrato", "/extrato/imprimir?tipo=saiu", "/qualquer-coisa"])(
    "página %s vai para /entrar (sem levar a query junto)",
    async (path) => {
      const res = await proxy(req(path));
      expect(res.status).toBe(307);
      expect(res.headers.get("location")).toBe("http://localhost/entrar");
      // O cookie renovado vai junto com o redirecionamento.
      expect(res.cookies.get("sb-teste-auth-token")?.value).toBe("renovado");
    },
  );

  test("POST numa página (server action com a sessão vencida) vira GET em /entrar (303)", async () => {
    const res = await proxy(req("/", { method: "POST" }));
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("http://localhost/entrar");
  });

  test("rotas públicas passam sem sessão", async () => {
    for (const path of ["/entrar", "/auth/callback", "/auth/callback?code=abc", "/entrar?erro=google"]) {
      expect(passou(await proxy(req(path)))).toBe(true);
    }
    // As server actions da tela de entrar fazem POST em /entrar.
    expect(passou(await proxy(req("/entrar", { method: "POST" })))).toBe(true);
  });

  test("a lista de rotas públicas é exatamente esta", () => {
    expect([...ROTAS_PUBLICAS].sort()).toEqual(["/auth/callback", "/auth/codigo", "/auth/codigo/conferir", "/entrar"]);
  });

  test.each([
    "/entrar/",
    "/entrar/x",
    "/ENTRAR",
    "/entrarx",
    "/auth",
    "/auth/callback/x",
    "/auth/callbackx",
    "/api/entrar",
    "/api/auth/callback",
    "/entrar/../api/interpret",
  ])("parecido não é igual: %s exige sessão", async (path) => {
    const res = await proxy(req(path));
    expect(passou(res)).toBe(false);
    expect([303, 307, 308, 401]).toContain(res.status);
  });
});

describe("proxy: com sessão", () => {
  beforeEach(() => {
    sessao.userId = "aaaaaaaa-0000-4000-8000-00000000000a";
  });

  test.each(["/", "/resumo", "/fiados", "/ferramentas", "/api/interpret", "/api/lancamentos", "/auth/callback"])("%s passa", async (path) => {
    const res = await proxy(req(path));
    expect(passou(res)).toBe(true);
    expect(res.cookies.get("sb-teste-auth-token")?.value).toBe("renovado");
  });

  test("/entrar com sessão vai para a Conversa", async () => {
    const res = await proxy(req("/entrar"));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("http://localhost/");
  });
});

describe("arquivos públicos da marca", () => {
  test("são exatamente os 9 de antes", () => {
    expect(ARQUIVOS_PUBLICOS.size).toBe(9);
  });

  test.each([...ARQUIVOS_PUBLICOS])("%s passa sem sessão e sem consultar o Supabase", async (path) => {
    expect(passou(await proxy(req(path)))).toBe(true);
    expect(sessao.chamadas).toBe(0);
  });

  test("com query string (o Next põe ?<hash> no ícone) também passa", async () => {
    expect(passou(await proxy(req("/icon.svg?f3a2b1c0")))).toBe(true);
  });

  test.each([
    "/og-image.png/qualquer",
    "/og-image.pngx",
    "/OG-IMAGE.PNG",
    "/api/og-image.png",
    "/resumo/icon.svg",
    "/icon-192.png.map",
    "/manifest.webmanifest/../api/interpret",
  ])("parecido não é igual: %s exige sessão", async (path) => {
    expect(passou(await proxy(req(path)))).toBe(false);
  });

  test("a lista só tem arquivos (com extensão), nunca uma página ou /api", () => {
    for (const path of ARQUIVOS_PUBLICOS) {
      expect(path).toMatch(/^\/[\w-]+\.(ico|svg|png|webmanifest)$/);
      expect(path.startsWith("/api")).toBe(false);
    }
  });
});

test("o HTTP Basic saiu: APP_PASSWORD não abre nem fecha nada", async () => {
  vi.stubEnv("APP_PASSWORD", "segredo");
  const basic = `Basic ${Buffer.from("u:segredo").toString("base64")}`;
  const res = await proxy(new NextRequest("http://localhost/api/interpret", { headers: { authorization: basic } }));
  expect(res.status).toBe(401);
  expect(res.headers.get("www-authenticate")).toBeNull();
});

describe("modo demonstração", () => {
  test("MEIVA_DADOS_DEMO não pula o login fora do `next dev` (aqui NODE_ENV=test)", async () => {
    vi.stubEnv("MEIVA_DADOS_DEMO", "1");
    expect((await proxy(req("/api/interpret"))).status).toBe(401);
  });

  test("em produção também não", async () => {
    vi.stubEnv("MEIVA_DADOS_DEMO", "1");
    vi.stubEnv("NODE_ENV", "production");
    expect((await proxy(req("/"))).status).toBe(307);
  });

  test("no preview da Vercel também não, mesmo em development", async () => {
    vi.stubEnv("MEIVA_DADOS_DEMO", "1");
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("VERCEL_ENV", "preview");
    expect((await proxy(req("/api/lancamentos"))).status).toBe(401);
  });

  test("só no `next dev` com a variável o login é pulado", async () => {
    vi.stubEnv("MEIVA_DADOS_DEMO", "1");
    vi.stubEnv("NODE_ENV", "development");
    expect(passou(await proxy(req("/")))).toBe(true);
  });
});

describe("destinoSeguro (?proximo= depois de entrar)", () => {
  test.each([
    ["/resumo", "/resumo"],
    ["/fiados?pessoa=marta", "/fiados?pessoa=marta"],
    [null, "/"],
    ["", "/"],
    ["https://golpe.example", "/"],
    ["//golpe.example", "/"],
    ["/\\golpe.example", "/"],
    ["/entrar", "/"],
    ["/auth/callback?code=x", "/"],
  ])("%s -> %s", (entrada, saida) => {
    expect(destinoSeguro(entrada)).toBe(saida);
  });
});

test("matcher cobre páginas e /api, mas não os estáticos do Next", () => {
  const re = new RegExp(`^${config.matcher[0]}$`);
  expect(re.test("/")).toBe(true);
  expect(re.test("/entrar")).toBe(true);
  expect(re.test("/api/interpret")).toBe(true);
  expect(re.test("/_next/static/chunks/app.js")).toBe(false);
  expect(re.test("/favicon.ico")).toBe(false);
});
