import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

/*
 * Entrada no app:
 *   * MEIVA_LOGIN_EMAIL desligado (padrão do beta): só Google; as rotas do
 *     código respondem 404 e a tela não tem campo de e-mail;
 *   * a volta do Google não exige convite (quem exige é o proxy), e resgata
 *     sozinha o código que o link do QR guardou no cookie.
 */

// Cliente Supabase falso (com o login da pessoa) e o da service_role (convidados).
const falso = vi.hoisted(() => ({
  convidados: [] as string[],
  emailDoGoogle: "maria@gmail.com" as string | undefined,
  trocaFalha: false,
  saiu: 0,
  cookies: new Map<string, string>(),
  logado: null as string | null,
  /** O que public.resgatar_convite devolve; null = o banco falhou. */
  resultado: "liberado" as string | null,
  resgates: [] as string[],
  otpEnviados: [] as string[],
}));

vi.mock("@/lib/supabase/server", () => ({
  criarClienteSupabase: async () => ({
    rpc: async (nome: string, args: { p_codigo: string }) => {
      if (nome !== "resgatar_convite") throw new Error(`rpc inesperada: ${nome}`);
      falso.resgates.push(args.p_codigo);
      return falso.resultado ? { data: falso.resultado, error: null } : { data: null, error: { message: "fora do ar" } };
    },
    auth: {
      getClaims: async () =>
        falso.logado
          ? { data: { claims: { sub: falso.logado, email: falso.emailDoGoogle } }, error: null }
          : { data: null, error: null },
      exchangeCodeForSession: async () =>
        falso.trocaFalha
          ? { data: { user: null, session: null }, error: { message: "invalid" } }
          : { data: { user: { id: "aaaaaaaa-0000-4000-8000-00000000000a", email: falso.emailDoGoogle }, session: {} }, error: null },
      signOut: async () => {
        falso.saiu++;
        return { error: null };
      },
      signInWithOtp: async ({ email }: { email: string }) => {
        falso.otpEnviados.push(email);
        return { data: {}, error: null };
      },
      verifyOtp: async ({ token }: { token: string }) =>
        token === "123456" ? { data: {}, error: null } : { data: {}, error: { message: "expired", status: 403 } },
    },
  }),
  idDoUsuario: async () => null,
}));
vi.mock("@/lib/supabase/admin", () => ({
  getSupabaseAdminClient: () => ({
    from: () => ({
      select: () => ({
        eq: (_coluna: string, email: string) => ({
          maybeSingle: async () => ({ data: falso.convidados.includes(email) ? { email } : null, error: null }),
        }),
      }),
    }),
  }),
}));
// A tela é client component: o roteador do Next e a server action não existem aqui.
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn() }),
  redirect: vi.fn(),
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (nome: string) => (falso.cookies.has(nome) ? { name: nome, value: falso.cookies.get(nome) } : undefined),
  }),
}));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));
vi.mock("@/lib/supabase/env", async (original) => ({
  ...(await original<typeof import("@/lib/supabase/env")>()),
  supabaseConfigurado: () => true,
}));
vi.mock("@/app/entrar/acoes", () => ({ entrarComGoogle: vi.fn() }));

const callback = await import("@/app/auth/callback/route");
const linkDoQr = await import("@/app/c/[codigo]/route");
const codigo = await import("@/app/auth/codigo/route");
const conferir = await import("@/app/auth/codigo/conferir/route");
const { FormEntrar } = await import("@/app/entrar/form-entrar");
const { loginPorEmailLigado } = await import("@/lib/auth/login-email");
const { rateLimitCodigo } = await import("@/lib/rate-limit");

const postJson = (fn: (r: Request) => Promise<Response>, caminho: string, corpo: unknown) =>
  fn(
    new Request(`http://localhost${caminho}`, {
      method: "POST",
      body: JSON.stringify(corpo),
      headers: { "content-type": "application/json" },
    }),
  );

const voltaDoGoogle = (query: string) => callback.GET(new Request(`http://localhost/auth/callback?${query}`));

beforeEach(() => {
  falso.convidados = ["maria@gmail.com"];
  falso.emailDoGoogle = "maria@gmail.com";
  falso.trocaFalha = false;
  falso.saiu = 0;
  falso.cookies.clear();
  falso.logado = null;
  falso.resultado = "liberado";
  falso.resgates = [];
  falso.otpEnviados = [];
  rateLimitCodigo.limpar();
  vi.stubEnv("MEIVA_LOGIN_EMAIL", "");
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("MEIVA_LOGIN_EMAIL", () => {
  test("padrão desligado; só '1', 'true' ou 'sim' ligam", () => {
    expect(loginPorEmailLigado({})).toBe(false);
    expect(loginPorEmailLigado({ MEIVA_LOGIN_EMAIL: "" })).toBe(false);
    expect(loginPorEmailLigado({ MEIVA_LOGIN_EMAIL: "0" })).toBe(false);
    expect(loginPorEmailLigado({ MEIVA_LOGIN_EMAIL: "false" })).toBe(false);
    expect(loginPorEmailLigado({ MEIVA_LOGIN_EMAIL: "1" })).toBe(true);
    expect(loginPorEmailLigado({ MEIVA_LOGIN_EMAIL: " TRUE " })).toBe(true);
    expect(loginPorEmailLigado({ MEIVA_LOGIN_EMAIL: "sim" })).toBe(true);
  });

  test("desligado: as rotas do código respondem 404 e nada é enviado", async () => {
    expect((await postJson(codigo.POST, "/auth/codigo", { email: "maria@gmail.com" })).status).toBe(404);
    const res = await postJson(conferir.POST, "/auth/codigo/conferir", { email: "maria@gmail.com", codigo: "123456" });
    expect(res.status).toBe(404);
    expect(falso.otpEnviados).toEqual([]);
  });

  test("desligado: a tela não mostra campo de e-mail; o Google é o botão principal (âmbar)", () => {
    const html = renderToStaticMarkup(createElement(FormEntrar, { comEmail: false }));
    expect(html).not.toMatch(/<input/);
    expect(html).not.toMatch(/Seu e-mail|Receber código/);
    expect(html).toMatch(/Continuar com Google/);
    expect(html).toMatch(/bg-acento /);
    expect(html.match(/<button/g)).toHaveLength(1);
  });

  test("ligado: a tela mostra o campo de e-mail e o Google fica neutro", () => {
    const html = renderToStaticMarkup(createElement(FormEntrar, { comEmail: true }));
    expect(html).toMatch(/type="email"/);
    expect(html).toMatch(/inputMode="email"/i);
    expect(html).toMatch(/autoComplete="email"/i);
    expect(html).toMatch(/Receber código/);
    expect(html).toMatch(/Continuar com Google/);
    // Um âmbar só na tela: o "Receber código".
    expect(html.match(/bg-acento /g)).toHaveLength(1);
  });

  describe("ligado", () => {
    beforeEach(() => {
      vi.stubEnv("MEIVA_LOGIN_EMAIL", "1");
    });

    test("convidado (com maiúsculas e espaços): envia o código para o e-mail normalizado", async () => {
      const res = await postJson(codigo.POST, "/auth/codigo", { email: "  Maria@Gmail.com " });
      expect(res.status).toBe(200);
      expect(falso.otpEnviados).toEqual(["maria@gmail.com"]);
    });

    test("fora da lista: 403 com a frase neutra, e nada é enviado", async () => {
      const res = await postJson(codigo.POST, "/auth/codigo", { email: "joao@gmail.com" });
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: "Este e-mail ainda não foi liberado para o teste." });
      expect(falso.otpEnviados).toEqual([]);
    });

    test("e-mail inválido: 400; código errado: 400 com a frase combinada; certo (colado com espaço): 200", async () => {
      expect((await postJson(codigo.POST, "/auth/codigo", { email: "maria@" })).status).toBe(400);
      const errado = await postJson(conferir.POST, "/auth/codigo/conferir", { email: "maria@gmail.com", codigo: "000000" });
      expect(errado.status).toBe(400);
      expect(await errado.json()).toEqual({ error: "Código errado ou vencido. Peça um novo." });
      const certo = await postJson(conferir.POST, "/auth/codigo/conferir", { email: "maria@gmail.com", codigo: "123 456" });
      expect(certo.status).toBe(200);
    });

    test("muitos pedidos do mesmo IP: 429", async () => {
      for (let i = 0; i < 8; i++) await postJson(codigo.POST, "/auth/codigo", { email: "joao@gmail.com" });
      expect((await postJson(codigo.POST, "/auth/codigo", { email: "maria@gmail.com" })).status).toBe(429);
    });
  });
});

describe("volta do Google (/auth/callback)", () => {
  const destino = async (query: string) => (await voltaDoGoogle(query)).headers.get("location");

  test("sem código de convite guardado: entra e segue para a Conversa (o proxy cuida do que falta)", async () => {
    const res = await voltaDoGoogle("code=abc");
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("http://localhost/conversa");
    expect(falso.resgates).toEqual([]);
  });

  test("quem não está na lista também entra: sem mensagem de erro e sem perder a sessão", async () => {
    falso.convidados = [];
    expect(await destino("code=abc")).toBe("http://localhost/conversa");
    expect(falso.saiu).toBe(0);
  });

  test("veio pelo QR: o código é resgatado sozinho, o cookie some e a pessoa não vê /convite", async () => {
    falso.cookies.set("meiva-convite", "FEIRA-2026");
    const res = await voltaDoGoogle("code=abc");
    expect(falso.resgates).toEqual(["FEIRA-2026"]);
    expect(res.headers.get("location")).toBe("http://localhost/conversa");
    expect(res.headers.get("set-cookie")).toMatch(/meiva-convite=;.*(Expires=Thu, 01 Jan 1970|Max-Age=0)/i);
  });

  test("já estava liberado: não atrapalha, e respeita o ?proximo=", async () => {
    falso.cookies.set("meiva-convite", "FEIRA-2026");
    falso.resultado = "ja_liberado";
    expect(await destino("code=abc&proximo=/fiados")).toBe("http://localhost/fiados");
  });

  test.each(["vencido", "esgotado", "inativo", "invalido"])("código do QR %s: vai para /convite com o motivo", async (r) => {
    falso.cookies.set("meiva-convite", "FEIRA-2026");
    falso.resultado = r;
    const res = await voltaDoGoogle("code=abc");
    expect(res.headers.get("location")).toBe(`http://localhost/convite?motivo=${r}`);
    expect(res.headers.get("set-cookie")).toMatch(/meiva-convite=;/);
  });

  test("o banco falhou no resgate: o código continua guardado para tentar em /convite", async () => {
    falso.cookies.set("meiva-convite", "FEIRA-2026");
    falso.resultado = null;
    const res = await voltaDoGoogle("code=abc");
    expect(res.headers.get("location")).toBe("http://localhost/convite?motivo=falha");
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  test("cookie mexido (não é código): é ignorado", async () => {
    falso.cookies.set("meiva-convite", "'; drop table x");
    expect(await destino("code=abc")).toBe("http://localhost/conversa");
    expect(falso.resgates).toEqual([]);
  });

  test("erro do Google (a pessoa cancelou, código velho, falha no cadastro): mensagem do Google", async () => {
    expect(await destino("error=access_denied&error_description=User+denied")).toBe("http://localhost/entrar?erro=google");
    expect(await destino("error=server_error&error_description=Database+error")).toBe("http://localhost/entrar?erro=google");
    falso.trocaFalha = true;
    expect(await destino("code=velho")).toBe("http://localhost/entrar?erro=google");
  });

  test("?proximo= só leva para dentro do app", async () => {
    expect(await destino("code=abc&proximo=/fiados")).toBe("http://localhost/fiados");
    expect(await destino("code=abc&proximo=//golpe.example")).toBe("http://localhost/conversa");
  });
});

describe("link do QR (/c/<CODIGO>)", () => {
  const abrir = async (codigo: string, userAgent = "Mozilla/5.0 (iPhone) Safari/604.1") =>
    linkDoQr.GET(new Request(`http://localhost/c/${codigo}`, { headers: { "user-agent": userAgent } }), {
      params: Promise.resolve({ codigo }),
    });

  test("sem sessão: guarda o código num cookie curto e httpOnly e vai para a página inicial", async () => {
    const res = await abrir("feira-2026");
    expect(res.headers.get("location")).toBe("http://localhost/");
    const cookie = res.headers.get("set-cookie") ?? "";
    expect(cookie).toMatch(/^meiva-convite=FEIRA-2026;/);
    expect(cookie).toMatch(/Max-Age=86400/i);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=lax/i);
    expect(falso.resgates).toEqual([]);
  });

  test("dentro do WhatsApp: o código vai também no endereço, para não se perder no 'Abrir no navegador'", async () => {
    const res = await abrir("FEIRA-2026", "Mozilla/5.0 (Linux; Android 14; wv) Chrome/130.0 WhatsApp/2.24");
    expect(res.headers.get("location")).toBe("http://localhost/?convite=FEIRA-2026");
  });

  test("com sessão: resgata na hora", async () => {
    falso.logado = "aaaaaaaa-0000-4000-8000-00000000000a";
    expect((await abrir("FEIRA-2026")).headers.get("location")).toBe("http://localhost/conversa");
    falso.resultado = "vencido";
    expect((await abrir("FEIRA-2026")).headers.get("location")).toBe("http://localhost/convite?motivo=vencido");
  });

  test("o que não é código vai para a página inicial, sem cookie", async () => {
    const res = await abrir("x");
    expect(res.headers.get("location")).toBe("http://localhost/");
    expect(res.headers.get("set-cookie")).toBeNull();
  });
});
