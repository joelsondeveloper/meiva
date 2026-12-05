/**
 * Leitura de listas longas. A Data API (PostgREST) corta cada resposta (por
 * padrão em 1000 linhas) sem avisar; quem precisa da lista inteira pede em
 * lotes. Somas NÃO passam por aqui: são calculadas no banco (migração 0007).
 */

/** Linhas pedidas por vez. */
export const TAMANHO_DO_LOTE = 1000;

/**
 * Pede as posições `de`..`ate` (inclusive) até vir um lote vazio. Para no
 * vazio, e não no lote incompleto: se o limite do projeto for menor que o
 * lote, nada fica para trás. `pedir` precisa ordenar de forma total (desempate
 * por id). Linha repetida (anotada no meio da leitura) entra uma vez só.
 */
export async function lerEmLotes<T extends { id: string }>(
  pedir: (de: number, ate: number) => Promise<T[]>,
): Promise<T[]> {
  const porId = new Map<string, T>();
  let lidas = 0;
  for (;;) {
    const lote = await pedir(lidas, lidas + TAMANHO_DO_LOTE - 1);
    if (lote.length === 0) return [...porId.values()];
    lidas += lote.length;
    for (const linha of lote) porId.set(linha.id, linha);
  }
}
