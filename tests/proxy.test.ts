import { existsSync, readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

// A renovação da sessão (Supabase) é trocada por um falso: o teste diz quem está logado.
// `acesso` é o que o banco responde em public.meu_acesso (null = o banco não responde).
const sessao = vi.hoisted(() => ({
  userId: null as string | null,
  chamadas: 0,
  acesso: null as { liberado: boolean; aceites: { documento: string; versao: string }[] } | null,
  rpcs: [] as string[],
}));
vi.mock("@/lib/supabase/sessao-proxy", async (original) => ({
  ...(await original<typeof import("@/lib/supabase/sessao-proxy")>()),
  atualizarSessao: async (request: NextRequest) => {
    sessao.chamadas++;
    const resposta = NextResponse.next({ request });
    // Simula a renovação gravando um cookie, para conferir que ele não se perde no redirecionamento.
    resposta.cookies.set("sb-teste-auth-token", "renovado");
    const supabase = {
      rpc: async (nome: string) => {
        sessao.rpcs.push(nome);
        return sessao.acesso ? { data: sessao.acesso, error: null } : { data: null, error: { message: "fora do ar" } };
      },
    };
    return { resposta, sessao: sessao.userId ? { userId: sessao.userId, supabase } : null };
  },
}));

const { ARQUIVOS_PUBLICOS, config, proxy } = await import("@/proxy");
const { ROTAS_PUBLICAS, ROTAS_SO_COM_SESSAO, destinoSeguro } = await import("@/lib/auth/rotas");
const { esquecerAcessos } = await import("@/lib/auth/acesso");
const { DOCUMENTOS } = await import("@/lib/legal/versoes");

const ACEITES_DE_HOJE = Object.entries(DOCUMENTOS).map(([documento, { versao }]) => ({ documento, versao }));
const SEM_CONVITE = { liberado: false, aceites: [] };
const SEM_ACEITE = { liberado: true, aceites: [] };
const LIBERADO = { liberado: true, aceites: ACEITES_DE_HOJE };

const req = (path: string, init?: { method?: string; headers?: Record<string, string> }) => new NextRequest(`http://localhost${path}`, init);

/** NextResponse.next() sinaliza "segue" com este header. */
const passou = (res: Response) => res.headers.get("x-middleware-next") === "1";

beforeEach(() => {
  sessao.userId = null;
  sessao.chamadas = 0;
  sessao.acesso = null;
  sessao.rpcs = [];
  esquecerAcessos();
  vi.spyOn(console, "error").mockImplementation(() => {});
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
        "/api/contas/00000000-0000-4000-8000-000000000001",
        "/api/contas/lembretes",
        "/api/contas/lembretes/00000000-0000-4000-8000-000000000001",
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
        "/api/mei/atividade",
        "/api/mei/cnpj",
        "/api/mei/cnpj/confirmar",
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

  test.each(["/conversa", "/convite", "/aceite", "/resumo", "/fiados", "/fiados?pessoa=marta", "/ferramentas", "/extrato", "/extrato/imprimir?tipo=saiu", "/qualquer-coisa"])(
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
    const res = await proxy(req("/conversa", { method: "POST" }));
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("http://localhost/entrar");
  });

  test("rotas públicas passam sem sessão", async () => {
    for (const path of ["/", "/entrar", "/termos", "/privacidade", "/privacidade?de=aceite", "/auth/callback?code=abc", "/entrar?erro=google", "/c/FEIRA-2026"]) {
      expect(passou(await proxy(req(path)))).toBe(true);
    }
    // "Entrar com Google" é uma server action: faz POST na própria página.
    expect(passou(await proxy(req("/", { method: "POST" })))).toBe(true);
    expect(passou(await proxy(req("/entrar", { method: "POST" })))).toBe(true);
  });

  test("a lista de rotas públicas é exatamente esta", () => {
    expect([...ROTAS_PUBLICAS].sort()).toEqual([
      "/",
      "/auth/callback",
      "/auth/codigo",
      "/auth/codigo/conferir",
      "/entrar",
      "/privacidade",
      "/termos",
    ]);
    expect([...ROTAS_SO_COM_SESSAO].sort()).toEqual(["/aceite", "/convite"]);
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
    "/termos/",
    "/termos/x",
    "/Privacidade",
    "/privacidade.html",
    "/c",
    "/c/",
    "/c/abc",
    "/c/CODIGO/x",
    "/c/..%2Fapi%2Finterpret",
    "/cx/FEIRA-2026",
    "/api/c/FEIRA-2026",
  ])("parecido não é igual: %s exige sessão", async (path) => {
    const res = await proxy(req(path));
    expect(passou(res)).toBe(false);
    expect([303, 307, 308, 401]).toContain(res.status);
  });
});

describe("link do convite aberto dentro do WhatsApp e levado para o navegador", () => {
  const WHATSAPP = "Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit/537.36 Chrome/130.0 Mobile Safari/537.36 WhatsApp/2.24";
  const CHROME = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/130.0 Mobile Safari/537.36";

  test("no WhatsApp a página abre; no navegador o código volta para /c/<CODIGO>, que grava o cookie", async () => {
    expect(passou(await proxy(req("/?convite=feira-2026", { headers: { "user-agent": WHATSAPP } })))).toBe(true);
    const res = await proxy(req("/?convite=feira-2026", { headers: { "user-agent": CHROME } }));
    expect(res.headers.get("location")).toBe("http://localhost/c/FEIRA-2026");
  });

  test("?convite= que não é código não leva a lugar nenhum", async () => {
    for (const v of ["", "a", "//golpe.example", "../api/interpret"]) {
      expect(passou(await proxy(req(`/?convite=${encodeURIComponent(v)}`, { headers: { "user-agent": CHROME } })))).toBe(true);
    }
  });
});

const PAGINAS_DO_APP = ["/conversa", "/resumo", "/fiados", "/extrato", "/produtos", "/ferramentas", "/qualquer-coisa"];
const PESSOA = "aaaaaaaa-0000-4000-8000-00000000000a";

describe.each([
  ["sem convite", SEM_CONVITE, "/convite", "Digite o código do convite para usar a MEIva."],
  ["sem aceite dos termos", SEM_ACEITE, "/aceite", "Aceite os Termos de uso para continuar."],
  [
    "aceite de uma versão antiga",
    { liberado: true, aceites: ACEITES_DE_HOJE.map((a) => ({ ...a, versao: "2020-01-v1" })) },
    "/aceite",
    "Aceite os Termos de uso para continuar.",
  ],
  ["aceite de só um dos documentos", { liberado: true, aceites: ACEITES_DE_HOJE.slice(0, 1) }, "/aceite", "Aceite os Termos de uso para continuar."],
])("proxy: com sessão, %s", (_caso, acesso, tela, mensagem) => {
  beforeEach(() => {
    sessao.userId = PESSOA;
    sessao.acesso = acesso;
  });

  test.each(rotasDeApi())("API %s responde 403 e diz onde resolver", async (path) => {
    for (const method of ["GET", "POST", "PATCH", "DELETE"]) {
      const res = await proxy(req(path, { method }));
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: mensagem, ir: tela });
    }
  });

  test.each(["/", "/entrar", ...PAGINAS_DO_APP, tela === "/convite" ? "/aceite" : "/convite"])("%s leva para a tela do que falta", async (path) => {
    const res = await proxy(req(path));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe(`http://localhost${tela}`);
    expect(res.cookies.get("sb-teste-auth-token")?.value).toBe("renovado");
  });

  test("a própria tela, os textos legais e o link do convite abrem", async () => {
    for (const path of [tela, "/termos", "/privacidade", "/c/FEIRA-2026"]) expect(passou(await proxy(req(path)))).toBe(true);
    expect(passou(await proxy(req(tela, { method: "POST" })))).toBe(true);
  });
});

describe("proxy: com sessão, e o banco não responde", () => {
  beforeEach(() => {
    sessao.userId = PESSOA;
  });

  test.each(rotasDeApi())("API %s fica fechada (503)", async (path) => {
    expect((await proxy(req(path, { method: "POST" }))).status).toBe(503);
  });

  test("a página segue e o contexto.ts falha fechado; ninguém é mandado digitar convite à toa", async () => {
    expect(passou(await proxy(req("/resumo")))).toBe(true);
    expect((await proxy(req("/convite"))).headers.get("location")).toBe("http://localhost/conversa");
  });
});

describe("proxy: liberado", () => {
  beforeEach(() => {
    sessao.userId = PESSOA;
    sessao.acesso = LIBERADO;
  });

  test("o liberado vale por 1 minuto; quem perdeu o convite não fica preso indo e voltando", async () => {
    await proxy(req("/resumo"));
    await proxy(req("/fiados"));
    expect(sessao.rpcs).toEqual(["meu_acesso"]);
    // Tirado da lista: a página (contexto.ts) manda para /entrar, e daí o proxy pergunta de novo ao banco.
    sessao.acesso = SEM_CONVITE;
    expect((await proxy(req("/entrar"))).headers.get("location")).toBe("http://localhost/convite");
    expect((await proxy(req("/resumo"))).headers.get("location")).toBe("http://localhost/convite");
  });

  test.each(["/", "/entrar", "/convite", "/aceite"])("%s vai para a Conversa", async (path) => {
    const res = await proxy(req(path));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("http://localhost/conversa");
  });

  test.each(["/conversa", "/resumo", "/fiados", "/ferramentas", "/api/interpret", "/api/lancamentos", "/auth/callback"])("%s passa", async (path) => {
    const res = await proxy(req(path));
    expect(passou(res)).toBe(true);
    expect(res.cookies.get("sb-teste-auth-token")?.value).toBe("renovado");
  });
});

describe("arquivos públicos da marca", () => {
  test("são os 9 da marca e as telas de abertura do iPhone, e todos existem", () => {
    const aberturas = [...ARQUIVOS_PUBLICOS].filter((a) => a.startsWith("/abertura-"));
    expect(aberturas).toHaveLength(13);
    expect(ARQUIVOS_PUBLICOS.size).toBe(9 + aberturas.length);
    for (const a of aberturas) expect(existsSync(join(process.cwd(), "public", a))).toBe(true);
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
    expect((await proxy(req("/conversa"))).status).toBe(307);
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
    expect(passou(await proxy(req("/conversa")))).toBe(true);
  });
});

describe("destinoSeguro (?proximo= depois de entrar)", () => {
  test.each([
    ["/resumo", "/resumo"],
    ["/fiados?pessoa=marta", "/fiados?pessoa=marta"],
    [null, "/conversa"],
    ["", "/conversa"],
    ["/", "/conversa"],
    ["https://golpe.example", "/conversa"],
    ["//golpe.example", "/conversa"],
    ["/\\golpe.example", "/conversa"],
    ["/entrar", "/conversa"],
    ["/convite", "/conversa"],
    ["/auth/callback?code=x", "/conversa"],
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
