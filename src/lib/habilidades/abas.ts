import { PAGINA_CONVERSA } from "@/lib/auth/rotas";
import { ORDEM_DAS_ABAS, type IdHabilidade } from "./catalogo";
import type { Visao } from "./servico";

/** Uma aba da navegação (barra de baixo no celular, lateral no computador). */
export type AbaNavegacao = {
  href: string;
  rotulo: string;
  /** Aba de uma função extra (null = núcleo ou "Mais"). */
  habilidade: IdHabilidade | null;
  /** Ligada e ainda não aberta: selo "Novo". */
  novo: boolean;
};

const NUCLEO: AbaNavegacao[] = [
  { href: PAGINA_CONVERSA, rotulo: "Conversa", habilidade: null, novo: false },
  { href: "/resumo", rotulo: "Resumo", habilidade: null, novo: false },
];
export const ABA_MAIS: AbaNavegacao = { href: "/ferramentas", rotulo: "Mais", habilidade: null, novo: false };

/**
 * Abas da pessoa, sempre na ordem FIXA de ORDEM_DAS_ABAS: Conversa, Resumo,
 * as funções ligadas (Fiados, ...) e "Mais" por último. Uma aba ligada sempre
 * entra no mesmo lugar e nunca muda de posição sozinha.
 * Sem visão (sem sessão): só o núcleo e "Mais".
 */
export function abasDaPessoa(visao: Pick<Visao, "habilidades"> | null): AbaNavegacao[] {
  const extras: AbaNavegacao[] = (visao?.habilidades ?? [])
    .filter((h) => h.ligada && h.aba)
    .map((h) => ({ href: h.aba!.href, rotulo: h.aba!.rotulo, habilidade: h.id, novo: h.novo }));
  const posicao = (a: AbaNavegacao) => {
    const i = ORDEM_DAS_ABAS.indexOf(a.href);
    return i === -1 ? ORDEM_DAS_ABAS.length - 1.5 : i;
  };
  return [...NUCLEO, ...extras, ABA_MAIS].sort((a, b) => posicao(a) - posicao(b));
}
