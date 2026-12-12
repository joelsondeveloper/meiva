import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { convitePassou, lerCodigoConvite, MENSAGENS_CONVITE, motivoConvite, RESULTADOS_CONVITE } from "@/lib/auth/codigo-convite";
import { conferirAcesso, conferirAcessoDeNovo, esquecerAcessos } from "@/lib/auth/acesso";
import { criarPortariaSupabase } from "@/lib/auth/portaria";
import { contatoEmail, linkDeAjuda, whatsappAjuda } from "@/lib/config/contato";
import { aceitouTudo, DOCUMENTOS, oQueMudou } from "@/lib/legal/versoes";
import { navegadorEmbutido, sistemaDoAparelho } from "@/lib/navegador";

const navegacao = vi.hoisted(() => ({ query: "" }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(navegacao.query),
  redirect: (para: string) => {
    throw new Error(`redirect ${para}`);
  },
}));
const portaria = vi.hoisted(() => ({
  atual: null as null | { userId: string; resgatar: (c: string) => Promise<string>; aceitar: () => Promise<void> },
  cookiesApagados: [] as string[],
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, delete: (n: string) => portaria.cookiesApagados.push(n) }) }));
vi.mock("@/lib/auth/portaria", async (original) => ({
  ...(await original<typeof import("@/lib/auth/portaria")>()),
  portariaDaRequisicao: async () => portaria.atual,
}));

const { resgatarConvite } = await import("@/app/convite/acoes");
const { aceitarTermos } = await import("@/app/aceite/acoes");
const { FormAceite } = await import("@/app/aceite/form-aceite");
const { FormConvite } = await import("@/app/convite/form-convite");
const { AvisoNavegador } = await import("@/components/entrada/aviso-navegador");
const { AjudaWhatsApp } = await import("@/components/entrada/ajuda");
const { Abertura, CHAVE_ABERTURA, SCRIPT_ABERTURA } = await import("@/components/entrada/abertura");
const { default: PaginaTermos } = await import("@/app/termos/page");
const { default: PaginaPrivacidade } = await import("@/app/privacidade/page");
const { rateLimitConvite } = await import("@/lib/rate-limit");

beforeEach(() => {
  navegacao.query = "";
  portaria.atual = null;
  portaria.cookiesApagados = [];
  rateLimitConvite.limpar();
  esquecerAcessos();
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.unstubAllEnvs());

describe("navegador embutido (user agent)", () => {
  const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)";
  const ANDROID = "Mozilla/5.0 (Linux; Android 14; SM-A155M";
  test.each([
    ["WhatsApp", "android", `${ANDROID}; wv) AppleWebKit/537.36 Version/4.0 Chrome/130.0 Mobile Safari/537.36 WhatsApp/2.24.20`],
    ["Instagram", "iphone", `${IPHONE} Mobile/22B83 Instagram 355.0.0.32.89 (iPhone14,5; iOS 18_1; pt_BR)`],
    ["Instagram", "android", `${ANDROID}; wv) AppleWebKit/537.36 Version/4.0 Chrome/130.0 Mobile Safari/537.36 Instagram 355.0 Android [FBAN/x]`],
    ["Facebook", "iphone", `${IPHONE} Mobile/22B83 [FBAN/FBIOS;FBAV/490.0.0.31.107;FBBV/663]`],
    ["Facebook", "android", `${ANDROID}; wv) AppleWebKit/537.36 Version/4.0 Chrome/130.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/490.0.0.63.82;]`],
    ["Messenger", "android", `${ANDROID}; wv) AppleWebKit/537.36 Chrome/130.0 Mobile Safari/537.36 [FB_IAB/Orca-Android;FBAV/482.0;]`],
    ["TikTok", "android", `${ANDROID}; wv) AppleWebKit/537.36 Chrome/130.0 Mobile Safari/537.36 trill_360 BytedanceWebview/d8a21c6`],
    ["LinkedIn", "iphone", `${IPHONE} Mobile/22B83 [LinkedInApp]/9.30`],
    [null, "android", `${ANDROID}; wv) AppleWebKit/537.36 Version/4.0 Chrome/130.0 Mobile Safari/537.36`],
  ])("reconhece %s no %s", (app, sistema, ua) => {
    expect(navegadorEmbutido(ua)).toEqual({ app, sistema });
  });

  test.each([
    ["Chrome no Android", `${ANDROID}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36`],
    ["Samsung Internet", `${ANDROID}) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0 Mobile Safari/537.36`],
    ["Safari no iPhone", `${IPHONE} Version/18.1 Mobile/15E148 Safari/604.1`],
    ["Chrome no iPhone", `${IPHONE} CriOS/130.0.6723.90 Mobile/15E148 Safari/604.1`],
    ["app instalado no iPhone (sem 'Safari')", `${IPHONE} Mobile/15E148`],
    ["Chrome no Windows", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36"],
    ["robô que faz a prévia do link não é gente", "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)"],
    ["vazio", ""],
    ["ausente", null],
  ])("não confunde: %s", (_nome, ua) => {
    expect(navegadorEmbutido(ua)).toBeNull();
  });

  test("sistema do aparelho", () => {
    expect(sistemaDoAparelho(`${IPHONE}`)).toBe("iphone");
    expect(sistemaDoAparelho(`${ANDROID})`)).toBe("android");
    expect(sistemaDoAparelho(null)).toBe("outro");
  });

  test("o aviso diz o app, os três pontinhos certos e oferece copiar o link", () => {
    const html = renderToStaticMarkup(createElement(AvisoNavegador, { navegador: { app: "WhatsApp", sistema: "android" }, codigo: "FEIRA-2026" }));
    expect(html).toMatch(/Para entrar, abra no navegador/);
    expect(html).toMatch(/dentro do WhatsApp/);
    expect(html).toMatch(/três pontinhos/);
    expect(html).toContain("M12 5h.01"); // em pé no Android
    expect(html).toMatch(/Abrir no navegador/);
    expect(html).toMatch(/Copiar link/);
    const iphone = renderToStaticMarkup(createElement(AvisoNavegador, { navegador: { app: null, sistema: "iphone" }, codigo: null }));
    expect(iphone).toContain("M5 12h.01"); // deitados no iPhone
    expect(iphone).toMatch(/dentro de outro app/);
  });
});

describe("código do convite", () => {
  test.each([
    ["FEIRA-2026", "FEIRA-2026"],
    ["  feira-2026 ", "FEIRA-2026"],
    ["feira - 2026", "FEIRA-2026"],
    ["https://meiva.vercel.app/c/feira-2026", "FEIRA-2026"],
    ["https://meiva.vercel.app/c/FEIRA-2026?utm=x", "FEIRA-2026"],
    ["abc", null],
    ["-ABCD", null],
    ["ÁBCD1", null],
    ["A".repeat(33), null],
    ["", null],
    [undefined, null],
    [["FEIRA-2026"], null],
  ])("%j -> %j", (entrada, codigo) => {
    expect(lerCodigoConvite(entrada)).toBe(codigo);
  });

  test("toda recusa do banco tem frase; ?motivo= é lista fechada", () => {
    for (const r of RESULTADOS_CONVITE) if (!convitePassou(r)) expect(MENSAGENS_CONVITE[r as keyof typeof MENSAGENS_CONVITE]).toBeTruthy();
    expect(motivoConvite("vencido")).toBe("vencido");
    for (const v of ["<b>oi</b>", "toString", "__proto__", null, ["vencido"]]) expect(motivoConvite(v)).toBeNull();
  });

  const enviar = (codigo: string) => {
    const form = new FormData();
    form.set("codigo", codigo);
    return resgatarConvite({ motivo: null, codigo: "", vez: 0 }, form);
  };
  const entra = (resultado: string) => {
    const pedidos: string[] = [];
    portaria.atual = { userId: "a", aceitar: async () => {}, resgatar: async (c) => (pedidos.push(c), resultado) };
    return pedidos;
  };

  test("código bom: normaliza, resgata, apaga o cookie do QR e vai para o aceite", async () => {
    const pedidos = entra("liberado");
    await expect(enviar(" feira-2026 ")).rejects.toThrow("redirect /aceite");
    expect(pedidos).toEqual(["FEIRA-2026"]);
    expect(portaria.cookiesApagados).toEqual(["meiva-convite"]);
  });

  test("código ruim: volta o que a pessoa digitou e o motivo; vazio e torto nem vão ao banco", async () => {
    const pedidos = entra("esgotado");
    expect(await enviar("feira-2026")).toEqual({ motivo: "esgotado", codigo: "feira-2026", vez: 1 });
    expect((await enviar("  ")).motivo).toBe("vazio");
    expect((await enviar("a!")).motivo).toBe("invalido");
    expect(pedidos).toEqual(["FEIRA-2026"]);
  });

  test("sem sessão vai para /entrar; banco fora do ar pede para tentar de novo", async () => {
    await expect(enviar("FEIRA-2026")).rejects.toThrow("redirect /entrar");
    portaria.atual = { userId: "a", aceitar: async () => {}, resgatar: async () => Promise.reject(new Error("fora do ar")) };
    expect((await enviar("FEIRA-2026")).motivo).toBe("falha");
  });

  test("adivinhar códigos: depois de 10 tentativas, espera", async () => {
    const pedidos = entra("invalido");
    for (let i = 0; i < 10; i++) expect((await enviar(`TESTE-${i}`)).motivo).toBe("invalido");
    expect((await enviar("TESTE-11")).motivo).toBe("limite");
    expect(pedidos).toHaveLength(10);
  });

  test("a tela: campo com nome, erro ligado ao campo, sem correção automática", () => {
    const html = renderToStaticMarkup(createElement(FormConvite, { codigo: "FEIRA-2026", motivo: "vencido" }));
    expect(html).toMatch(/<label[^>]*>Código do convite<\/label>/);
    expect(html).toMatch(/autoCapitalize="characters"/i);
    expect(html).toMatch(/value="FEIRA-2026"/);
    expect(html).toMatch(/aria-invalid="true"/);
    expect(html).toContain(MENSAGENS_CONVITE.vencido);
  });
});

describe("aceite dos termos", () => {
  const HOJE = [
    { documento: "termos", versao: DOCUMENTOS.termos.versao },
    { documento: "privacidade", versao: DOCUMENTOS.privacidade.versao },
  ];
  const V2 = {
    termos: { versao: "2027-01-v2", mudancas: ["Agora dá para usar em dois aparelhos."] },
    privacidade: { versao: DOCUMENTOS.privacidade.versao, mudancas: ["Não deve aparecer."] },
  };

  test("vale só com os dois documentos na versão atual", () => {
    expect(aceitouTudo([])).toBe(false);
    expect(aceitouTudo(HOJE.slice(0, 1))).toBe(false);
    expect(aceitouTudo(HOJE)).toBe(true);
    expect(aceitouTudo(HOJE, V2)).toBe(false);
  });

  test("'O que mudou': só para quem já tinha aceitado, e só do documento que mudou", () => {
    expect(oQueMudou([])).toBeNull();
    expect(oQueMudou(HOJE, V2)).toEqual(["Agora dá para usar em dois aparelhos."]);
  });

  test("a versão cabe no formato do banco (check da migração 0012)", () => {
    for (const d of Object.values(DOCUMENTOS)) expect(d.versao).toMatch(/^[0-9a-z-]{1,40}$/);
  });

  test("a caixa começa desmarcada e 'Continuar' desligado, com o porquê ligado ao botão", () => {
    const html = renderToStaticMarkup(createElement(FormAceite));
    expect(html).toMatch(/type="checkbox"/);
    expect(html).not.toMatch(/checked=""/);
    const botao = html.match(/<button[^>]*>/)![0];
    expect(botao).toMatch(/aria-disabled="true"/);
    const id = botao.match(/aria-describedby="([^"]+)"/)![1];
    expect(html).toContain(`id="${id}"`);
    expect(html).toMatch(/Marque a caixa acima para continuar\./);
    expect(html).toMatch(/href="\/termos\?de=aceite"/);
    expect(html).toMatch(/href="\/privacidade\?de=aceite"/);
  });

  const enviar = (campos: Record<string, string>) => {
    const form = new FormData();
    for (const [k, v] of Object.entries(campos)) form.set(k, v);
    return aceitarTermos({ erro: null }, form);
  };
  const VISTAS = { termos: DOCUMENTOS.termos.versao, privacidade: DOCUMENTOS.privacidade.versao };

  test("o servidor confere de novo: sem a caixa marcada ou com versão velha, nada é gravado", async () => {
    let gravou = 0;
    portaria.atual = { userId: "a", resgatar: async () => "liberado", aceitar: async () => void gravou++ };
    expect((await enviar(VISTAS)).erro).toMatch(/Marque a caixa/);
    await expect(enviar({ ...VISTAS, termos: "2020-01-v1", aceito: "sim" })).rejects.toThrow("redirect /aceite");
    expect(gravou).toBe(0);
    await expect(enviar({ ...VISTAS, aceito: "sim" })).rejects.toThrow("redirect /conversa");
    expect(gravou).toBe(1);
  });

  test("grava uma linha por documento, sem data (quem carimba é o banco)", async () => {
    const gravadas: unknown[] = [];
    const supabase = {
      from: (tabela: string) => ({ upsert: async (linhas: unknown) => (gravadas.push(tabela, linhas), { error: null }) }),
    };
    await criarPortariaSupabase(supabase as never, "a", null).aceitar();
    expect(gravadas).toEqual(["aceites", HOJE.map((h) => ({ user_id: "a", ...h }))]);
  });
});

describe("conferência do acesso", () => {
  const banco = (liberado: boolean) => {
    const b = { liberado, vezes: 0 };
    const aceites = Object.entries(DOCUMENTOS).map(([documento, { versao }]) => ({ documento, versao }));
    const rpc = async () => (b.vezes++, { data: { liberado: b.liberado, aceites }, error: null });
    return Object.assign(b, { cliente: { rpc } as never });
  };

  test("só o 'liberado' é lembrado, por 1 minuto", async () => {
    const b = banco(false);
    expect(await conferirAcesso(b.cliente, "a", 0)).toBe("sem-convite");
    b.liberado = true; // acabou de resgatar: entra na hora
    expect(await conferirAcesso(b.cliente, "a", 1)).toBe("liberado");
    b.liberado = false;
    expect(await conferirAcesso(b.cliente, "a", 59_000)).toBe("liberado");
    expect(await conferirAcesso(b.cliente, "b", 59_000)).toBe("sem-convite"); // a memória é por pessoa
    expect(await conferirAcesso(b.cliente, "a", 61_000)).toBe("sem-convite");
  });

  test("conferirAcessoDeNovo não usa a memória", async () => {
    const b = banco(true);
    await conferirAcesso(b.cliente, "a");
    b.liberado = false;
    expect(await conferirAcessoDeNovo(b.cliente, "a")).toBe("sem-convite");
  });

  test("resposta estranha do banco conta como fora do ar, nunca como liberado", async () => {
    for (const data of [null, true, { liberado: "sim", aceites: [] }, { liberado: true }]) {
      expect(await conferirAcesso({ rpc: async () => ({ data, error: null }) } as never, "a")).toBe("indisponivel");
    }
  });
});

describe("contatos por variável de ambiente", () => {
  test.each([
    ["5511900000000", "5511900000000"],
    ["+55 (11) 90000-0000", "5511900000000"],
    ["551130000000", "551130000000"],
    ["11900000000", null],
    ["", null],
  ])("WhatsApp %j -> %j", (valor, numero) => {
    vi.stubEnv("NEXT_PUBLIC_MEIVA_WHATSAPP_AJUDA", valor);
    expect(whatsappAjuda()).toBe(numero);
    expect(linkDeAjuda("Oi! Tudo bem?")).toBe(numero && `https://wa.me/${numero}?text=Oi!%20Tudo%20bem%3F`);
  });

  test("e-mail torto conta como vazio", () => {
    vi.stubEnv("MEIVA_CONTATO_EMAIL", "contato@example.test");
    expect(contatoEmail()).toBe("contato@example.test");
    vi.stubEnv("MEIVA_CONTATO_EMAIL", "contato arroba exemplo");
    expect(contatoEmail()).toBeNull();
  });

  const paginas = () =>
    [PaginaTermos, PaginaPrivacidade].map((P) => renderToStaticMarkup(createElement(P))).join("") +
    renderToStaticMarkup(createElement(AjudaWhatsApp, { mensagem: "Oi" } as never, "Fale no WhatsApp"));

  test("sem as variáveis: em produção o item some; no desenvolvimento, avisa", () => {
    for (const v of ["MEIVA_CONTATO_EMAIL", "NEXT_PUBLIC_MEIVA_WHATSAPP_AJUDA", "MEIVA_CONTROLADOR_NOME"]) vi.stubEnv(v, "");
    vi.stubEnv("NODE_ENV", "production");
    const producao = paginas();
    expect(producao).not.toMatch(/Falta preencher|MEIVA_|undefined|null|wa\.me|mailto:/);
    expect(producao).toMatch(/é a pessoa física que criou e mantém a MEIva/);
    vi.stubEnv("NODE_ENV", "development");
    const dev = paginas();
    for (const v of ["MEIVA_CONTATO_EMAIL", "NEXT_PUBLIC_MEIVA_WHATSAPP_AJUDA", "MEIVA_CONTROLADOR_NOME"]) expect(dev).toContain(`Falta preencher ${v}`);
  });

  test("com as variáveis: nome, e-mail e WhatsApp aparecem", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("MEIVA_CONTROLADOR_NOME", "Fulana de Teste");
    vi.stubEnv("MEIVA_CONTATO_EMAIL", "contato@example.test");
    vi.stubEnv("NEXT_PUBLIC_MEIVA_WHATSAPP_AJUDA", "5511900000000");
    const html = paginas();
    expect(html).toContain("Fulana de Teste");
    expect(html).toContain("mailto:contato@example.test");
    expect(html).toContain("https://wa.me/5511900000000?text=");
  });
});

describe("textos legais", () => {
  const texto = (P: () => React.ReactNode) => renderToStaticMarkup(createElement(P)).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

  test("a política cobre o art. 9º da LGPD e o que o resumo do aceite promete", () => {
    const p = texto(PaginaPrivacidade);
    expect(p).toContain(`Versão ${DOCUMENTOS.privacidade.versao}, de 12 de dezembro de 2026`);
    for (const t of [
      "controlador", "pequeno porte", "execução do contrato", "legítimo interesse", "Supabase", "Vercel", "Google", "OpenRouter",
      "Estados Unidos", "Outros países", "Se você apagar a conta", "artigo 18", "ANPD", "O áudio não é guardado", "pode errar", "fiado", "18 anos",
    ]) expect(p).toContain(t);
    expect(p).not.toMatch(/REVISAR|PREENCHER|advogado/);
  });

  test("os termos dizem o combinado", () => {
    const t = texto(PaginaTermos);
    for (const f of ["teste", "não garantimos que ele vai funcionar sem parar", "decisões sobre o seu dinheiro são suas", "pessoal e intransferível", "Quando o uso termina", "Nada aqui tira um direito que a lei dá a você"])
      expect(t).toContain(f);
    expect(t).not.toMatch(/REVISAR|advogado/);
  });

  test("'Voltar' leva para de onde a pessoa veio, só pela lista fechada", () => {
    navegacao.query = "de=aceite";
    expect(renderToStaticMarkup(createElement(PaginaTermos))).toMatch(/href="\/aceite"/);
    navegacao.query = "de=https://golpe.example";
    expect(renderToStaticMarkup(createElement(PaginaTermos))).not.toMatch(/golpe/);
  });
});

describe("abertura", () => {
  /** Roda o script da página com um navegador de mentira. */
  const abrir = (o: { visto?: boolean; semStorage?: boolean; reduzido?: boolean }) => {
    const guardado = new Map<string, string>(o.visto ? [[CHAVE_ABERTURA, "1"]] : []);
    const tela = { hidden: true };
    const bloqueado = () => {
      throw new Error("bloqueado");
    };
    const storage = o.semStorage
      ? { getItem: bloqueado, setItem: bloqueado }
      : { getItem: (k: string) => guardado.get(k) ?? null, setItem: (k: string, v: string) => void guardado.set(k, v) };
    new Function("document", "localStorage", "matchMedia", SCRIPT_ABERTURA)({ getElementById: () => tela }, storage, () => ({ matches: !!o.reduzido }));
    return { apareceu: !tela.hidden, guardado };
  };

  test("aparece só no primeiro acesso do aparelho", () => {
    const primeira = abrir({});
    expect(primeira.apareceu).toBe(true);
    expect(primeira.guardado.get(CHAVE_ABERTURA)).toBe("1");
    expect(abrir({ visto: true }).apareceu).toBe(false);
  });

  test("não aparece sem localStorage nem com movimento reduzido", () => {
    expect(abrir({ semStorage: true }).apareceu).toBe(false);
    expect(abrir({ reduzido: true }).apareceu).toBe(false);
  });

  test("começa escondida e fora do leitor de tela: sem JavaScript, a página abre normal", () => {
    const html = renderToStaticMarkup(createElement(Abertura));
    expect(html).toMatch(/<div id="abertura" hidden="" aria-hidden="true"/);
  });
});
