import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { PassosLiberarMicrofone, TextoExplicarMicrofone } from "@/components/chat/folhas-microfone";
import { AvisoAcimaDoCampo } from "@/components/chat/microfone";
import { PassosInstalar } from "@/components/instalar/folha-instalar";
import { mensagemErroMicrofone, podeSerPermissao } from "@/lib/chat/audio";
import { CHAVE_MICROFONE, devoExplicarMicrofone, marcarMicrofoneExplicado, novaVisita } from "@/lib/chat/permissao-microfone";
import {
  assinarInstalar,
  CHAVE_INSTALAR,
  guardarRespostaInstalar,
  lerEstadoInstalar,
  lerResposta,
  mostrarCartaoInstalar,
  pedirInstalacao,
  SCRIPT_INSTALAR,
  type EstadoInstalar,
} from "@/lib/instalar";
import { appInstalado, sistemaDoAparelho } from "@/lib/navegador";

const ANDROID = "Mozilla/5.0 (Linux; Android 14; SM-A155M) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15";

/** Um aparelho de mentira: o que está guardado, como a página foi aberta e o que o navegador responde. */
function aparelho({
  ua = ANDROID,
  guardado = {} as Record<string, string>,
  semStorage = false,
  standalone = false,
  standaloneDoIphone = undefined as boolean | undefined,
  permissao = "prompt" as string | Error,
} = {}) {
  const bloqueado = () => {
    throw new Error("SecurityError");
  };
  const localStorage = {
    getItem: semStorage ? bloqueado : (k: string) => guardado[k] ?? null,
    setItem: semStorage ? bloqueado : (k: string, v: string) => void (guardado[k] = v),
  };
  const janela = Object.assign(new EventTarget(), {
    localStorage,
    matchMedia: (q: string) => ({ matches: standalone && q.includes("standalone") }),
  }) as unknown as Window & typeof globalThis;
  vi.stubGlobal("window", janela);
  vi.stubGlobal("localStorage", localStorage);
  vi.stubGlobal("navigator", {
    userAgent: ua,
    maxTouchPoints: 5,
    ...(standaloneDoIphone === undefined ? {} : { standalone: standaloneDoIphone }),
    permissions: {
      query: async () => {
        if (permissao instanceof Error) throw permissao;
        return { state: permissao };
      },
    },
  });
  return { guardado, janela };
}

beforeEach(() => novaVisita());
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("folha do microfone", () => {
  test("aparece no primeiro toque e nunca mais, mesmo em outra visita", async () => {
    const { guardado } = aparelho();
    expect(await devoExplicarMicrofone()).toBe(true);
    marcarMicrofoneExplicado();
    expect(guardado[CHAVE_MICROFONE]).toBe("1");
    expect(await devoExplicarMicrofone()).toBe(false);
    novaVisita();
    expect(await devoExplicarMicrofone()).toBe(false);
  });

  test("iPhone instalado: o sistema pergunta de novo a cada abertura, a nossa folha não", async () => {
    aparelho({ ua: IPHONE, standaloneDoIphone: true, guardado: { [CHAVE_MICROFONE]: "1" }, permissao: "prompt" });
    expect(await devoExplicarMicrofone()).toBe(false);
  });

  test("sem poder guardar, vale a visita: uma vez só até recarregar", async () => {
    aparelho({ semStorage: true });
    expect(await devoExplicarMicrofone()).toBe(true);
    expect(() => marcarMicrofoneExplicado()).not.toThrow();
    expect(await devoExplicarMicrofone()).toBe(false);
  });

  test.each(["granted", "denied"])("permissão já %s: o sistema não vai perguntar, então não explica", async (permissao) => {
    aparelho({ permissao });
    expect(await devoExplicarMicrofone()).toBe(false);
  });

  test("navegador sem a Permissions API (ou que não conhece o microfone): explica", async () => {
    aparelho({ permissao: new TypeError("microphone") });
    expect(await devoExplicarMicrofone()).toBe(true);
    vi.stubGlobal("navigator", { userAgent: IPHONE });
    expect(await devoExplicarMicrofone()).toBe(true);
  });

  test("o texto diz para que serve, o que tocar e quando escuta", () => {
    const texto = renderToStaticMarkup(createElement(TextoExplicarMicrofone, { sistema: "android" })).replace(/<[^>]+>/g, "");
    expect(texto).toBe(
      "Para ouvir seu áudio, o celular vai pedir para usar o microfone. Toque em Permitir. Eu só escuto enquanto você grava.",
    );
  });
});

describe("microfone negado", () => {
  const erro = (name: string) => Object.assign(new Error("x"), { name });
  const aviso = (name: string) =>
    renderToStaticMarkup(
      createElement(AvisoAcimaDoCampo, {
        fase: "parado",
        erro: { texto: mensagemErroMicrofone(erro(name)), liberar: podeSerPermissao(erro(name)) },
        onLiberar: () => {},
      }),
    );

  test.each(["NotAllowedError", "SecurityError", "NotFoundError"])("%s: diz que dá para escrever e oferece o passo a passo", (nome) => {
    expect(aviso(nome)).toContain("Você também pode escrever.");
    expect(aviso(nome)).toContain("Como liberar o microfone");
  });
  test("microfone ocupado por outro app: liberar não resolve, então não oferece", () => {
    expect(aviso("NotReadableError")).not.toContain("Como liberar o microfone");
  });

  const passos = (p: Partial<Parameters<typeof PassosLiberarMicrofone>[0]>) =>
    renderToStaticMarkup(
      createElement(PassosLiberarMicrofone, {
        sistema: "android",
        instalado: false,
        chromeNoIphone: false,
        endereco: "meiva.example.test",
        ...p,
      }),
    );
  test("Android: pelos controles do site; instalado, começa abrindo o Chrome", () => {
    expect(passos({})).toContain("Controles do site");
    expect(passos({})).not.toContain("meiva.example.test");
    expect(passos({ instalado: true })).toContain("meiva.example.test");
  });
  test("iPhone: outro caminho, sem falar do Chrome do Android", () => {
    expect(passos({ sistema: "iphone" })).toContain("Ajustes do iPhone");
    expect(passos({ sistema: "iphone" })).toContain("Safari");
    expect(passos({ sistema: "iphone" })).not.toContain("Controles do site");
    expect(passos({ sistema: "iphone", instalado: true })).toContain("abra de novo pelo ícone");
    expect(passos({ sistema: "iphone", chromeNoIphone: true })).not.toContain("Safari");
  });
});

describe("já está instalado?", () => {
  test.each([
    ["aba comum", {}, false],
    ["aberta pelo ícone", { standalone: true }, true],
    ["iPhone antigo, só com navigator.standalone", { ua: IPHONE, standaloneDoIphone: true }, true],
    ["Safari comum", { ua: IPHONE, standaloneDoIphone: false }, false],
  ])("%s", (_, opcoes, esperado) => {
    aparelho(opcoes);
    expect(appInstalado()).toBe(esperado);
  });
  test("sem matchMedia não quebra", () => {
    aparelho({ ua: IPHONE, standaloneDoIphone: true });
    vi.stubGlobal("window", {});
    expect(appInstalado()).toBe(true);
  });
  test("iPad se apresenta como Mac, mas tem tela de toque", () => {
    expect(sistemaDoAparelho(MAC, 5)).toBe("iphone");
    expect(sistemaDoAparelho(MAC, 0)).toBe("outro");
  });
});

describe("cartão de instalar", () => {
  const DIA = 24 * 60 * 60 * 1000;
  const AGORA = Date.parse("2026-12-12T12:00:00Z");
  const estado = (e: Partial<EstadoInstalar> = {}): EstadoInstalar => ({
    sistema: "android",
    embutido: false,
    instalado: false,
    temBotao: true,
    resposta: null,
    lidoEm: AGORA,
    ...e,
  });

  test("só depois da primeira venda", () => {
    expect(mostrarCartaoInstalar(false, estado())).toBe(false);
    expect(mostrarCartaoInstalar(true, estado())).toBe(true);
    expect(mostrarCartaoInstalar(true, estado({ sistema: "iphone", temBotao: false }))).toBe(true);
  });
  test.each([
    ["já instalado", { instalado: true }],
    ["dentro do WhatsApp", { embutido: true }],
    ["no computador", { sistema: "outro" as const }],
    ["sem poder guardar a resposta", { resposta: undefined }],
    ["o navegador avisou que instalou", { resposta: { respostas: 1, em: 0, instalou: true } }],
  ])("não aparece: %s", (_, e) => {
    expect(mostrarCartaoInstalar(true, estado(e))).toBe(false);
  });
  test("depois do primeiro não, volta só quando completam 3 dias", () => {
    const depois = (ms: number) => mostrarCartaoInstalar(true, estado({ resposta: { respostas: 1, em: AGORA - ms } }));
    expect(depois(0)).toBe(false);
    expect(depois(3 * DIA - 1)).toBe(false);
    expect(depois(3 * DIA)).toBe(true);
  });
  test("depois do segundo não, nunca mais", () => {
    expect(mostrarCartaoInstalar(true, estado({ resposta: { respostas: 2, em: AGORA - 365 * DIA } }))).toBe(false);
  });

  test("o caminho inteiro no aparelho: não, 3 dias, não, fim", () => {
    vi.useFakeTimers({ now: AGORA });
    aparelho();
    const abrir = () => {
      assinarInstalar(() => {})();
      return mostrarCartaoInstalar(true, lerEstadoInstalar());
    };
    expect(abrir()).toBe(true);
    guardarRespostaInstalar();
    expect(abrir()).toBe(false);
    vi.setSystemTime(AGORA + 3 * DIA);
    expect(abrir()).toBe(true);
    guardarRespostaInstalar();
    expect(abrir()).toBe(false);
    vi.setSystemTime(AGORA + 30 * DIA);
    expect(abrir()).toBe(false);
  });

  test("resposta guardada estragada vale como nenhuma", () => {
    expect(lerResposta(null)).toBeNull();
    expect(lerResposta("{")).toBeNull();
    expect(lerResposta("null")).toBeNull();
    expect(lerResposta('{"respostas":"1"}')).toBeNull();
    expect(lerResposta('{"respostas":1,"em":5}')).toEqual({ respostas: 1, em: 5 });
  });
});

describe("pedido de instalação do navegador", () => {
  function chegaOPedido(janela: Window, escolha: "accepted" | "dismissed") {
    const prompt = vi.fn(async () => {});
    const evento = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
      prompt,
      userChoice: Promise.resolve({ outcome: escolha }),
    });
    janela.dispatchEvent(evento);
    return { evento, prompt };
  }
  /** O mesmo texto que vai no HTML do layout. */
  const rodarScript = () => new Function(SCRIPT_INSTALAR)();

  test("o script segura o pedido e avisa a tela; o botão usa uma vez só", async () => {
    const { janela } = aparelho();
    rodarScript();
    const avisos = vi.fn();
    const largar = assinarInstalar(avisos);
    expect(lerEstadoInstalar().temBotao).toBe(false);
    const { evento, prompt } = chegaOPedido(janela, "accepted");
    expect(evento.defaultPrevented).toBe(true);
    expect(prompt).not.toHaveBeenCalled();
    expect(avisos).toHaveBeenCalledTimes(1);
    expect(lerEstadoInstalar().temBotao).toBe(true);

    expect(await pedirInstalacao()).toBe("aceitou");
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(lerEstadoInstalar().temBotao).toBe(false);
    expect(await pedirInstalacao()).toBe("sem_pedido");
    largar();
  });

  test("recusou no pedido do navegador", async () => {
    const { janela } = aparelho();
    rodarScript();
    chegaOPedido(janela, "dismissed");
    expect(await pedirInstalacao()).toBe("recusou");
  });

  test("instalou (até pelo menu do navegador): não convida mais, nem depois de outra resposta", () => {
    const { janela, guardado } = aparelho();
    rodarScript();
    const largar = assinarInstalar(() => {});
    janela.dispatchEvent(new Event("appinstalled"));
    expect(lerResposta(guardado[CHAVE_INSTALAR])?.instalou).toBe(true);
    expect(mostrarCartaoInstalar(true, lerEstadoInstalar())).toBe(false);
    guardarRespostaInstalar();
    expect(lerResposta(guardado[CHAVE_INSTALAR])?.instalou).toBe(true);
    largar();
  });

  test("sem storage, instalar e responder não quebram", () => {
    const { janela } = aparelho({ semStorage: true });
    rodarScript();
    expect(() => janela.dispatchEvent(new Event("appinstalled"))).not.toThrow();
    expect(() => guardarRespostaInstalar()).not.toThrow();
  });
});

describe("passo a passo de instalar", () => {
  const passos = (p: Parameters<typeof PassosInstalar>[0]) =>
    renderToStaticMarkup(createElement(PassosInstalar, p)).replace(/<[^>]+>/g, "");
  test("Android e iPhone têm caminhos diferentes", () => {
    expect(passos({ sistema: "android", embutido: false })).toContain("Adicionar à tela inicial");
    expect(passos({ sistema: "iphone", embutido: false })).toContain("Adicionar à Tela de Início");
    expect(passos({ sistema: "iphone", embutido: false })).toContain("Compartilhar");
  });
  test("dentro de outro app, primeiro abre no navegador", () => {
    expect(passos({ sistema: "android", embutido: true })).toContain("Abrir no navegador");
  });
});
