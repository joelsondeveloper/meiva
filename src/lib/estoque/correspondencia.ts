import { normalizarProduto } from "./normalizacao";
import type { ProdutoComPecas } from "./tipos";

/**
 * O nome que a pessoa disse é um produto que já existe?
 *   * igual (depois de normalizar): usa;
 *   * parecido (diminutivo, uma letra de diferença, nome contido no outro):
 *     o agente pergunta antes de juntar ou criar;
 *   * diferente: produto novo.
 * Funções puras.
 */

export type Correspondencia =
  | { tipo: "igual"; produto: ProdutoComPecas }
  | { tipo: "parecido"; candidatos: ProdutoComPecas[] }
  | { tipo: "novo" };

export function distancia(a: string, b: string): number {
  let anterior = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const atual = [i];
    for (let j = 1; j <= b.length; j++) {
      atual[j] = Math.min(anterior[j] + 1, atual[j - 1] + 1, anterior[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    anterior = atual;
  }
  return anterior[b.length];
}

/** "blusinha" -> "blus", "blusa" -> "blus", "vestidinho" -> "vestid". */
function raiz(palavra: string): string {
  const semDiminutivo = palavra.replace(/(zinh|zit|inh|it)[oa]$/, "");
  const base = semDiminutivo.length >= 3 ? semDiminutivo : palavra;
  // "calcinha" e "calça": o c vira "qu"/"c"; só as vogais finais saem.
  return base.replace(/[aeo]$/, "");
}

const temDiminutivo = (p: string) => /(zinh|zit|inh|it)[oa]$/.test(p);

export function saoParecidos(a: string, b: string): boolean {
  if (a === b) return false;
  const pa = a.split(" ");
  const pb = b.split(" ");
  // "calça" e "calça jeans": um nome contido no outro.
  const [menor, maior] = pa.length <= pb.length ? [pa, pb] : [pb, pa];
  if (menor.length < maior.length) return menor.every((p) => maior.includes(p));
  if (pa.length !== pb.length) return false;

  let diferentes = 0;
  for (let i = 0; i < pa.length; i++) {
    const x = pa[i];
    const y = pb[i];
    if (x === y) continue;
    // Tamanhos, números e palavras curtas diferentes são outra coisa.
    if (/\d/.test(x + y)) return false;
    const diminutivo = (temDiminutivo(x) || temDiminutivo(y)) && raiz(x) === raiz(y);
    const curta = Math.min(x.length, y.length) < 4;
    const limite = Math.max(x.length, y.length) >= 8 ? 2 : 1;
    if (!diminutivo && (curta || distancia(x, y) > limite)) return false;
    diferentes++;
  }
  return diferentes === 1;
}

/** Procura entre os produtos ativos (arquivado não volta sozinho). */
export function procurarProduto(nome: string, produtos: readonly ProdutoComPecas[]): Correspondencia {
  const chave = normalizarProduto(nome);
  const ativos = produtos.filter((p) => !p.arquivado_em);
  const igual = ativos.find((p) => p.nome_normalizado === chave);
  if (igual) return { tipo: "igual", produto: igual };
  const candidatos = ativos.filter((p) => saoParecidos(chave, p.nome_normalizado)).slice(0, 3);
  return candidatos.length ? { tipo: "parecido", candidatos } : { tipo: "novo" };
}
