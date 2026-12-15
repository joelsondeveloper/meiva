import { mesDe } from "./datas";
import type { Ocorrencia, ServicoContas } from "./servico";

/** O que o cartão "Contas do mês" do Resumo mostra. */
export type ResumoContas = {
  /** Nenhuma conta cadastrada (ativa). */
  vazio: boolean;
  /** A próxima conta a vencer que ainda não foi paga (hoje em diante). */
  proxima: Ocorrencia | null;
  /** Contas deste mês ainda não pagas (atrasadas do mês incluídas). */
  faltamNoMes: number;
  /** Atrasadas, de qualquer mês. */
  atrasadas: number;
};

/** `ocorrencias` em ordem de vencimento, como o serviço devolve. */
export function resumirContas(ocorrencias: readonly Ocorrencia[], hoje: string): ResumoContas {
  const mes = mesDe(hoje);
  const abertas = ocorrencias.filter((o) => o.estado !== "paga");
  const proxima =
    [...abertas]
      .filter((o) => o.estado !== "atrasada")
      .sort((a, b) => a.vence.localeCompare(b.vence))[0] ?? null;
  return {
    vazio: ocorrencias.length === 0,
    proxima,
    faltamNoMes: abertas.filter((o) => mesDe(o.vence) === mes).length,
    atrasadas: abertas.filter((o) => o.estado === "atrasada").length,
  };
}

/**
 * O cartão do Resumo: só com Contas do mês ligada (null = não mostra). O DAS
 * entra se MEI em dia estiver ligado, como na tela de contas. Erro não
 * derruba o Resumo.
 */
export async function resumoDoCartao(
  contas: Pick<ServicoContas, "ocorrencias">,
  hoje: string,
  ligadas: { contas: boolean; mei: boolean },
): Promise<ResumoContas | null> {
  if (!ligadas.contas) return null;
  try {
    const oc = await contas.ocorrencias(hoje);
    return resumirContas(oc.filter((o) => o.conta.tipo !== "das" || ligadas.mei), hoje);
  } catch (e) {
    console.error("[contas] resumo", e);
    return null;
  }
}
