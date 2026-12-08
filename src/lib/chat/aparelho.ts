import { limparConversa } from "./conversa";

/** Tudo o que o app guarda no navegador usa este começo de chave (conversa, chave Pix…). */
export const PREFIXO_STORAGE = "meiva:";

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
