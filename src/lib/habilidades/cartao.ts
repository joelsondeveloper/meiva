import { PGMEI, PORTAL_EMPREENDEDOR } from "@/lib/mei/parametros";
import type { IdHabilidade } from "./catalogo";

/**
 * Cartão que aparece no chat embaixo da resposta da MEIva.
 *   * sugestao: a frase do agente + [Sim, quero] [Agora não]. Nunca liga sozinho.
 *   * habilidades: todas as funções prontas, com Ligar/Desligar (pedido de
 *     "o que mais você faz?"; não conta como sugestão).
 *   * link: botão para uma tela do app com tudo já filtrado (ex.: o Extrato
 *     com "só o que saiu no Pix") ou para "Seus dados". Endereços internos e,
 *     fora deles, só os dois oficiais do MEI (Portal do Empreendedor e PGMEI),
 *     que abrem em outra aba.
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

/** A seção "Seus dados" do menu Mais (começar do zero e apagar a conta). */
export const LINK_SEUS_DADOS = "/ferramentas#seus-dados";

/** Telas de MEI em dia e Contas do mês (sem aba própria: o chat leva até elas). */
export const LINK_CONTAS = "/contas";
export const LINK_MEU_MEI = "/mei";

/** Links que um cartão pode ter: telas do app e, de fora, só os do governo. */
export function ehLinkDoCartao(href: unknown): href is string {
  return href === LINK_SEUS_DADOS || href === LINK_CONTAS || href === LINK_MEU_MEI || ehLinkDoExtrato(href) || ehLinkOficial(href);
}

/** Os únicos endereços de fora que um cartão pode ter (governo, abrem em outra aba). */
export function ehLinkOficial(href: unknown): href is string {
  return href === PORTAL_EMPREENDEDOR || href === PGMEI;
}

/** Só links internos do extrato. */
export function ehLinkDoExtrato(href: unknown): href is string {
  return typeof href === "string" && /^\/extrato(\/imprimir)?(\?[^\s#]*)?$/.test(href);
}
