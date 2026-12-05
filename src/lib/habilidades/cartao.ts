import type { IdHabilidade } from "./catalogo";

/**
 * Cartão que aparece no chat embaixo da resposta da MEIva.
 *   * sugestao: a frase do agente + [Sim, quero] [Agora não]. Nunca liga sozinho.
 *   * habilidades: todas as funções prontas, com Ligar/Desligar (pedido de
 *     "o que mais você faz?"; não conta como sugestão).
 *   * link: botão para uma tela do app com tudo já filtrado (ex.: o Extrato
 *     com "só o que saiu no Pix"). Só endereços internos do extrato.
 */
export type ItemCartao = {
  id: IdHabilidade;
  nome: string;
  frase: string;
  ligada: boolean;
  /** "precisa de Produtos e preços". */
  precisa?: string;
};

export type Cartao =
  | {
      tipo: "sugestao";
      habilidade: IdHabilidade;
      nome: string;
      frase: string;
      /** Preenchido pela tela quando a pessoa responde. */
      resposta: "aceitou" | "recusou" | null;
    }
  | { tipo: "habilidades"; itens: ItemCartao[] }
  | { tipo: "link"; href: string; rotulo: string };

/** Só links internos do extrato (o cartão nunca leva para fora do app). */
export function ehLinkDoExtrato(href: unknown): href is string {
  return typeof href === "string" && /^\/extrato(\/imprimir)?(\?[^\s#]*)?$/.test(href);
}
