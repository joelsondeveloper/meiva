import { limparConversa } from "./conversa";

/** Tudo o que o app guarda no navegador usa este começo de chave (conversa, chave Pix…). */
export const PREFIXO_STORAGE = "meiva:";

/**
 * Lê uma anotação deste aparelho. null = nada guardado; undefined = o navegador
 * não deixa guardar (modo privado, bloqueado). Quem pergunta "já mostrei isto?"
 * precisa saber a diferença: sem storage, a resposta nunca vai ficar guardada.
 */
export function lerDoAparelho(chave: string): string | null | undefined {
  try {
    return window.localStorage.getItem(chave);
  } catch {
    return undefined;
  }
}

/** Guarda uma anotação neste aparelho. false = o navegador não deixou. */
export function guardarNoAparelho(chave: string, valor: string): boolean {
  try {
    window.localStorage.setItem(chave, valor);
    return true;
  } catch {
    return false;
  }
}

/**
 * Depois de zerar ou apagar a conta: tira deste aparelho tudo o que o app
 * guardou (conversa da aba, chave Pix da cobrança e o que vier com o mesmo prefixo).
 */
export function limparAparelho(): void {
  limparConversa();
  for (const nome of ["sessionStorage", "localStorage"] as const) {
    try {
      const storage = window[nome];
      const chaves = Array.from({ length: storage.length }, (_, i) => storage.key(i));
      for (const chave of chaves) if (chave?.startsWith(PREFIXO_STORAGE)) storage.removeItem(chave);
    } catch {
      // Sem storage (modo privado, bloqueado): nada ficou guardado.
    }
  }
}
