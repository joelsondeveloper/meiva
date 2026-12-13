/**
 * Navegador embutido: a página aberta DENTRO de outro app (WhatsApp,
 * Instagram…). O Google costuma barrar o login ali ("disallowed_useragent"),
 * então a tela de entrar ensina a abrir no navegador do celular.
 *
 * O user agent é só uma pista: dá para errar para os dois lados. Por isso o
 * aviso nunca esconde o botão do Google.
 *
 * Limite conhecido: no iPhone, alguns apps abrem páginas com o mesmo user
 * agent de um app instalado na tela inicial (sem "Safari"). Não dá para
 * separar os dois, então só contamos os apps que se identificam.
 */

export type NavegadorEmbutido = {
  /** Nome do app para a frase ("Você abriu pelo WhatsApp"); null quando ele não se identifica. */
  app: string | null;
  sistema: "android" | "iphone" | "outro";
};

/** A ordem importa: o Instagram e o Messenger também trazem marcas do Facebook. */
const APPS: readonly (readonly [string, RegExp])[] = [
  ["WhatsApp", /\bWhatsApp\b/i],
  ["Instagram", /\bInstagram\b/i],
  ["Messenger", /\bMessenger|FBAN\/Messenger|MessengerForiOS|Orca-Android/i],
  ["Facebook", /\bFBAN\b|\bFBAV\b|\bFB_IAB\b|\bFBIOS\b|\bFB4A\b|\[FB/i],
  ["TikTok", /\bmusical_ly\b|\bBytedanceWebview\b|\bTikTok\b|\btrill_/i],
  ["LinkedIn", /\bLinkedInApp\b/i],
  ["X", /\bTwitter(?:Android| for iPhone)?\b/i],
  ["Telegram", /\bTelegram(?:-Android)?\b/i],
  ["Snapchat", /\bSnapchat\b/i],
  ["Pinterest", /\[Pinterest\/|\bPinterest\//i],
  ["Line", /\bLine\/\d/i],
  ["WeChat", /\bMicroMessenger\b/i],
];

/** Janela de página dentro de um app Android qualquer: "; wv)" no user agent. */
const WEBVIEW_ANDROID = /;\s*wv\)/i;

export function navegadorEmbutido(userAgent: string | null | undefined): NavegadorEmbutido | null {
  if (!userAgent) return null;
  const app = APPS.find(([, re]) => re.test(userAgent))?.[0] ?? null;
  if (!app && !WEBVIEW_ANDROID.test(userAgent)) return null;
  return { app, sistema: sistemaDoAparelho(userAgent) };
}

export type Sistema = NavegadorEmbutido["sistema"];

/** "iphone" vale também para iPad. `toques` é o navigator.maxTouchPoints, quando há. */
export function sistemaDoAparelho(userAgent: string | null | undefined, toques = 0): Sistema {
  if (/android/i.test(userAgent ?? "")) return "android";
  if (/iPhone|iPad|iPod/i.test(userAgent ?? "")) return "iphone";
  // O iPad se apresenta como Mac; Mac de verdade não tem tela de toque.
  if (/Macintosh/i.test(userAgent ?? "") && toques > 1) return "iphone";
  return "outro";
}

/** O sistema de quem está usando agora (só no navegador). */
export const sistemaDaqui = (): Sistema => sistemaDoAparelho(navigator.userAgent, navigator.maxTouchPoints);

/** A MEIva foi aberta pelo ícone da tela inicial? (navigator.standalone é a reserva para iPhone antigo.) */
export function appInstalado(): boolean {
  try {
    if (window.matchMedia("(display-mode: standalone)").matches) return true;
  } catch {
    // Sem matchMedia: fica a reserva.
  }
  return (navigator as Navigator & { standalone?: boolean }).standalone === true;
}
