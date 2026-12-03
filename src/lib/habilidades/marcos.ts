import { IDS_MARCOS, type IdMarco, type Marcos } from "./tipos";

/**
 * Marcos de uso: três primeiros passos que se marcam sozinhos pelo uso real.
 * Sem pontos, medalhas nem confete: um cartão discreto com "1 de 3" e, no
 * fim, uma frase simples.
 */

export const TEXTO_MARCO: Record<IdMarco, string> = {
  primeira_venda: "Anotar uma venda",
  primeira_despesa: "Anotar um gasto",
  primeira_pergunta: "Perguntar sobre o caixa (por exemplo: quanto tenho?)",
};

export const PARABENS_MARCOS = "Você já sabe o principal. Agora é só usar no dia a dia.";

export const marcosFeitos = (marcos: Marcos) => IDS_MARCOS.filter((id) => Boolean(marcos[id])).length;
export const marcosCompletos = (marcos: Marcos) => marcosFeitos(marcos) === IDS_MARCOS.length;

/** Ferramenta chamada pelo agente nesta mensagem (como em agente.ts). */
type Chamada = { nome: string; resultado: unknown };

const semErro = (r: unknown) => typeof r === "object" && r !== null && !("erro" in r);

function naturezasCriadas(resultado: unknown): string[] {
  if (!semErro(resultado)) return [];
  const criados = (resultado as { criados?: unknown }).criados;
  return Array.isArray(criados)
    ? criados.map((c) => (typeof c === "object" && c !== null ? String((c as { natureza?: unknown }).natureza) : ""))
    : [];
}

/**
 * Marcos novos a partir do que o agente fez com sucesso nesta mensagem.
 * null = nada mudou (não precisa gravar).
 */
export function marcosDasChamadas(marcos: Marcos, chamadas: readonly Chamada[], agora: string): Marcos | null {
  const novo: Marcos = { ...marcos };
  for (const c of chamadas) {
    if (c.nome === "registrar_lancamentos") {
      const naturezas = naturezasCriadas(c.resultado);
      if (naturezas.includes("venda")) novo.primeira_venda ??= agora;
      if (naturezas.includes("despesa")) novo.primeira_despesa ??= agora;
    }
    if ((c.nome === "consultar_resumo" || c.nome === "buscar_devedores") && semErro(c.resultado)) {
      novo.primeira_pergunta ??= agora;
    }
  }
  return IDS_MARCOS.some((id) => novo[id] !== marcos[id]) ? novo : null;
}
