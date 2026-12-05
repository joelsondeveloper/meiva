/**
 * Como a MEIva compara nomes de produto, tamanhos e cores. Funções puras.
 * Produto: minúsculas, sem acento, singular quando é simples ("blusas" ->
 * "blusa"). Na dúvida, a palavra fica como está.
 */

export const semAcento = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "");

const limpar = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();

/** Palavras que já terminam em "s" no singular (ou que ficam melhor assim). */
const SEMPRE_ASSIM = new Set(["jeans", "tenis", "lapis", "onibus", "oculos", "cos", "mais", "gas"]);

function singular(palavra: string): string {
  const chave = semAcento(palavra);
  if (palavra.length <= 3 || SEMPRE_ASSIM.has(chave) || !palavra.endsWith("s")) return palavra;
  if (chave.endsWith("oes")) return `${palavra.slice(0, -3)}ão`; // calções -> calção
  if (palavra.length > 4 && /[rz]es$/.test(chave)) return palavra.slice(0, -2); // blazeres -> blazer
  if (chave.endsWith("ns")) return `${palavra.slice(0, -2)}m`; // bottons -> bottom
  return palavra.slice(0, -1);
}

/** Nome para a tela: singular, com acento, primeira letra maiúscula ("calças" -> "Calça"). */
export function nomeDeProduto(texto: string): string {
  const nome = limpar(texto).split(" ").map(singular).join(" ").slice(0, 80);
  return nome.charAt(0).toUpperCase() + nome.slice(1);
}

/** Chave de comparação: o nome acima, sem acento e em minúsculas. */
export const normalizarProduto = (texto: string) => semAcento(nomeDeProduto(texto)).toLowerCase();

const TAMANHOS: Record<string, string> = {
  pp: "PP",
  p: "P",
  pequeno: "P",
  pequena: "P",
  m: "M",
  medio: "M",
  media: "M",
  g: "G",
  grande: "G",
  gg: "GG",
  u: "único",
  un: "único",
  unico: "único",
  "tamanho unico": "único",
};

/** P, M, G, GG, PP, números (34 a 48 e outros) e "único". Vazio = sem tamanho. */
export function normalizarTamanho(texto: string | null | undefined): string | null {
  if (!texto) return null;
  const t = semAcento(limpar(texto)).replace(/^(tamanho|tam\.?|numero|n[ºo°]\.?)\s+(?!unico)/, "");
  if (!t) return null;
  return TAMANHOS[t] ?? t.toUpperCase().slice(0, 20);
}

const CORES: Record<string, string> = {
  preta: "preto",
  branca: "branco",
  vermelha: "vermelho",
  amarela: "amarelo",
  roxa: "roxo",
  pretos: "preto",
  pretas: "preto",
  brancos: "branco",
  brancas: "branco",
  vermelhos: "vermelho",
  vermelhas: "vermelho",
  amarelos: "amarelo",
  amarelas: "amarelo",
  roxos: "roxo",
  roxas: "roxo",
  azuis: "azul",
  verdes: "verde",
  rosas: "rosa",
};

/** Cor em minúsculas, no masculino singular quando é uma das comuns. Vazio = sem cor. */
export function normalizarCor(texto: string | null | undefined): string | null {
  if (!texto) return null;
  const c = limpar(texto);
  if (!c) return null;
  return (CORES[c] ?? c).slice(0, 30);
}

/** "Blusa M preto", "Calça 38", "Saia". */
export function rotuloPeca(produto: string, tamanho: string | null, cor: string | null): string {
  return [produto, tamanho, cor].filter(Boolean).join(" ");
}

/** Só a parte da peça: "M preto", "38", ou "sem tamanho". */
export function rotuloVariacao(tamanho: string | null, cor: string | null): string {
  return [tamanho, cor].filter(Boolean).join(" ") || "Sem tamanho";
}
