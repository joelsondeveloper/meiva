import { guardarNoAparelho, lerDoAparelho } from "@/lib/chat/aparelho";
import { appInstalado, navegadorEmbutido, sistemaDaqui, type Sistema } from "@/lib/navegador";

/**
 * "Colocar na tela inicial": quando convidar e por qual caminho.
 *
 * - Android (Chrome, Samsung Internet…): o navegador manda o `beforeinstallprompt`
 *   e o nosso botão abre o pedido dele. Sem o evento, passo a passo.
 * - iPhone: não existe pedido de instalação. Só passo a passo.
 *
 * O que a pessoa respondeu fica no aparelho (cada celular instala o seu).
 */
export const CHAVE_INSTALAR = "meiva:instalar";
const EVENTO = "meiva:instalar";
export const DIAS_PARA_VOLTAR = 3;
/** Aparece, e volta no máximo uma vez. */
const MAXIMO_DE_CONVITES = 2;

export type RespostaGuardada = {
  /** Quantas vezes a pessoa já respondeu ao cartão. */
  respostas: number;
  /** Quando foi a última (ms). */
  em: number;
  /** O navegador avisou que instalou: não convidar mais, nem na aba comum. */
  instalou?: boolean;
};

/** O evento do Chrome (não está nos tipos do TypeScript). Só dá para usar uma vez. */
type PedidoDeInstalar = Event & {
  prompt: () => Promise<unknown>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};
declare global {
  interface Window {
    __meivaInstalar?: PedidoDeInstalar | null;
  }
}

/**
 * Vai no HTML do layout: o evento pode chegar antes do React. O preventDefault
 * tira a faixa automática do Chrome; quem convida é o cartão, na hora certa.
 */
export const SCRIPT_INSTALAR = `(function(w){function avisa(){w.dispatchEvent(new Event("${EVENTO}"))}w.addEventListener("beforeinstallprompt",function(e){e.preventDefault();w.__meivaInstalar=e;avisa()});w.addEventListener("appinstalled",function(){w.__meivaInstalar=null;try{localStorage.setItem("${CHAVE_INSTALAR}",JSON.stringify({respostas:${MAXIMO_DE_CONVITES},em:Date.now(),instalou:true}))}catch(e){}avisa()})})(window)`;

/** Texto guardado → resposta. Algo estragado vale como "nunca respondeu". */
export function lerResposta(texto: string | null): RespostaGuardada | null {
  if (!texto) return null;
  try {
    const r = JSON.parse(texto) as Partial<RespostaGuardada> | null;
    if (typeof r?.respostas !== "number" || typeof r.em !== "number") return null;
    return { respostas: r.respostas, em: r.em, ...(r.instalou === true ? { instalou: true } : {}) };
  } catch {
    return null;
  }
}

export type EstadoInstalar = {
  sistema: Sistema;
  /** Aberta dentro do WhatsApp, Instagram etc.: ali não dá para instalar. */
  embutido: boolean;
  instalado: boolean;
  /** O navegador deixou o pedido de instalação pronto. */
  temBotao: boolean;
  /** undefined = o aparelho não deixa guardar. */
  resposta: RespostaGuardada | null | undefined;
  lidoEm: number;
};

/**
 * Regra do cartão da conversa. Sem poder guardar a resposta ele não aparece:
 * voltaria toda vez, mesmo depois do "Agora não". No computador também não (a
 * ajuda fica só no menu Mais).
 */
export function mostrarCartaoInstalar(primeiraVenda: boolean, e: EstadoInstalar): boolean {
  if (!primeiraVenda || e.instalado || e.embutido || e.sistema === "outro") return false;
  if (e.resposta === undefined) return false;
  if (e.resposta === null) return true;
  if (e.resposta.instalou || e.resposta.respostas >= MAXIMO_DE_CONVITES) return false;
  return e.lidoEm - e.resposta.em >= DIAS_PARA_VOLTAR * 24 * 60 * 60 * 1000;
}

// ---------------------------------------------------------------------------
// Estado no navegador (para o useSyncExternalStore)
// ---------------------------------------------------------------------------

let atual: EstadoInstalar | null = null;

export function lerEstadoInstalar(): EstadoInstalar {
  if (atual) return atual;
  const guardado = lerDoAparelho(CHAVE_INSTALAR);
  atual = {
    sistema: sistemaDaqui(),
    embutido: navegadorEmbutido(navigator.userAgent) !== null,
    instalado: appInstalado(),
    temBotao: Boolean(window.__meivaInstalar),
    resposta: guardado === undefined ? undefined : lerResposta(guardado),
    lidoEm: Date.now(),
  };
  return atual;
}

/** No servidor e na hidratação ainda não se sabe nada. */
export const estadoInstalarNoServidor = () => null;

export function assinarInstalar(avisar: () => void): () => void {
  const mudou = () => {
    atual = null;
    avisar();
  };
  // Abriu a tela de novo: relê (os 3 dias podem ter passado).
  atual = null;
  window.addEventListener(EVENTO, mudou);
  return () => window.removeEventListener(EVENTO, mudou);
}

/** A pessoa respondeu ao cartão: "Agora não", viu o passo a passo ou recusou o pedido do navegador. */
export function guardarRespostaInstalar(): void {
  const antes = lerResposta(lerDoAparelho(CHAVE_INSTALAR) ?? null);
  const nova: RespostaGuardada = { respostas: (antes?.respostas ?? 0) + 1, em: Date.now() };
  if (antes?.instalou) nova.instalou = true;
  guardarNoAparelho(CHAVE_INSTALAR, JSON.stringify(nova));
  window.dispatchEvent(new Event(EVENTO));
}

/** Abre o pedido do navegador. "sem_pedido" = não há evento pronto: mostrar o passo a passo. */
export async function pedirInstalacao(): Promise<"aceitou" | "recusou" | "sem_pedido"> {
  const pedido = window.__meivaInstalar;
  if (!pedido) return "sem_pedido";
  window.__meivaInstalar = null;
  try {
    await pedido.prompt();
    return (await pedido.userChoice).outcome === "accepted" ? "aceitou" : "recusou";
  } catch {
    return "sem_pedido";
  } finally {
    window.dispatchEvent(new Event(EVENTO));
  }
}
