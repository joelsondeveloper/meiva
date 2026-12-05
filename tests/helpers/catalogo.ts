import { HABILIDADES, type IdHabilidade } from "@/lib/habilidades/catalogo";

/**
 * Finge, só durante o teste, que uma função ainda não está pronta (hoje
 * todas estão). Devolve a função que desfaz; use em try/finally.
 */
export function fingirNaoPronta(id: IdHabilidade): () => void {
  const h = HABILIDADES.find((x) => x.id === id) as { pronta: boolean };
  const antes = h.pronta;
  h.pronta = false;
  return () => {
    h.pronta = antes;
  };
}
