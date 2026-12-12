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

/**
 * Quantidade que veio grudada no nome. Lanches com "x" são NOME de produto
 * (X-burguer, x burguer, X-salada, X-tudo, x-bacon), não multiplicação:
 *   "2x burguer"  -> "burguer"   (o "x" colado no número é "vezes")
 *   "2 x-salada"  -> "x-salada"  (a quantidade sai; o "x-" é do nome)
 *   "x burguer"   -> "x burguer"
 */
const semQuantidade = (s: string) => s.replace(/^\d+x\s+(?=\S)/, "").replace(/^\d+\s+(?=x[\s-]\S)/, "");

/** Nome para a tela: singular, com acento, primeira letra maiúscula ("calças" -> "Calça"). */
export function nomeDeProduto(texto: string): string {
  const nome = semQuantidade(limpar(texto)).split(" ").map(singular).join(" ").slice(0, 80);
  return nome.charAt(0).toUpperCase() + nome.slice(1);
}

/**
 * Chave de comparação: o nome acima, sem acento e em minúsculas. "x-burguer" e
 * "x burguer" são o mesmo produto (o hífen depois do x inicial não conta).
 */
export const normalizarProduto = (texto: string) =>
  semAcento(nomeDeProduto(texto)).toLowerCase().replace(/^x-(?=\S)/, "x ");

const escaparRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Troca o nome antigo pelo novo na descrição de uma venda ("Venda de burguer" ->
 * "Venda de X burguer"). Só a palavra inteira, sem diferenciar maiúscula: a
 * descrição que não foi feita a partir do nome antigo fica como está.
 */
export function trocarNomeNaDescricao(descricao: string, antigo: string, novo: string): string {
  if (!antigo.trim() || antigo === novo) return descricao;
  const re = new RegExp(`(?<![\\p{L}\\p{N}])${escaparRegex(antigo.trim())}(?![\\p{L}\\p{N}])`, "giu");
  return descricao.replace(re, () => novo.trim()).slice(0, 120);
}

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
