import type { IdHabilidade } from "./catalogo";

/**
 * Cartão que aparece no chat embaixo da resposta da MEIva.
 *   * sugestao: a frase do agente + [Sim, quero] [Agora não]. Nunca liga sozinho.
 *   * habilidades: todas as funções prontas, com Ligar/Desligar (pedido de
 *     "o que mais você faz?"; não conta como sugestão).
 */
export type ItemCartao = { id: IdHabilidade; nome: string; frase: string; ligada: boolean };

export type Cartao =
  | {
      tipo: "sugestao";
      habilidade: IdHabilidade;
      nome: string;
      frase: string;
      /** Preenchido pela tela quando a pessoa responde. */
      resposta: "aceitou" | "recusou" | null;
    }
  | { tipo: "habilidades"; itens: ItemCartao[] };
