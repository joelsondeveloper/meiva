import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

/*
 * Entrada no app:
 *   * MEIVA_LOGIN_EMAIL desligado (padrão do beta): só Google; as rotas do
 *     código respondem 404 e a tela não tem campo de e-mail;
 *   * o convite vale para o Google: e-mail fora da lista volta para /entrar
 *     com a mensagem neutra e SEM sessão.
 */

// Cliente Supabase falso (com o login da pessoa) e o da service_role (convidados).
const falso = vi.hoisted(() => ({
  convidados: [] as string[],
  emailDoGoogle: "maria@gmail.com" as string | undefined,
  trocaFalha: false,
  saiu: 0,
  otpEnviados: [] as string[],
}));

vi.mock("@/lib/supabase/server", () => ({
  criarClienteSupabase: async () => ({
    auth: {
      exchangeCodeForSession: async () =>
        falso.trocaFalha
          ? { data: { user: null, session: null }, error: { message: "invalid" } }
          : { data: { user: { email: falso.emailDoGoogle }, session: {} }, error: null },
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
vi.mock("@/app/entrar/acoes", () => ({ entrarComGoogle: vi.fn() }));

const callback = await import("@/app/auth/callback/route");
const codigo = await import("@/app/auth/codigo/route");
const conferir = await import("@/app/auth/codigo/conferir/route");
const { FormEntrar } = await import("@/app/entrar/form-entrar");
const { ERROS_DA_URL } = await import("@/app/entrar/mensagens");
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

describe("volta do Google (/auth/callback): o convite vale para o Google", () => {
  test("convidado: entra e vai para a Conversa", async () => {
    const res = await voltaDoGoogle("code=abc");
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("http://localhost/");
    expect(falso.saiu).toBe(0);
  });

  test("e-mail do Google com maiúsculas também é reconhecido", async () => {
    falso.emailDoGoogle = "MARIA@gmail.com";
    expect((await voltaDoGoogle("code=abc")).headers.get("location")).toBe("http://localhost/");
  });

  test("fora da lista: sai da sessão e volta para /entrar com a mensagem neutra", async () => {
    falso.emailDoGoogle = "joao@gmail.com";
    const res = await voltaDoGoogle("code=abc");
    expect(res.headers.get("location")).toBe("http://localhost/entrar?erro=nao-liberado");
    expect(falso.saiu).toBe(1);
    expect(ERROS_DA_URL["nao-liberado"]).toBe("Este e-mail ainda não foi liberado para o teste.");
  });

  test("o gatilho do banco barrou o cadastro: volta para /entrar com a mensagem neutra", async () => {
    const res = await voltaDoGoogle("error=server_error&error_description=Database+error+saving+new+user");
    expect(res.headers.get("location")).toBe("http://localhost/entrar?erro=nao-liberado");
  });

  test("outro erro (a pessoa cancelou, código velho): mensagem do Google", async () => {
    const cancelou = await voltaDoGoogle("error=access_denied&error_description=User+denied");
    expect(cancelou.headers.get("location")).toBe("http://localhost/entrar?erro=google");
    falso.trocaFalha = true;
    expect((await voltaDoGoogle("code=velho")).headers.get("location")).toBe("http://localhost/entrar?erro=google");
  });

  test("?proximo= só leva para dentro do app", async () => {
    expect((await voltaDoGoogle("code=abc&proximo=/fiados")).headers.get("location")).toBe("http://localhost/fiados");
    expect((await voltaDoGoogle("code=abc&proximo=//golpe.example")).headers.get("location")).toBe("http://localhost/");
  });
});
