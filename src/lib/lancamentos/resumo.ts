import { hojeBR } from "@/lib/datas";
import { anexarItens } from "@/lib/estoque/com-estoque";
import type { RepositorioEstoque } from "@/lib/estoque/tipos";
import { semDetalhes, type ResumoCaixa } from "./saldo";
import type { RepositorioLancamentos, RespostaListagem } from "./tipos";

/**
 * Resumo da tela: dia, saldo acumulado até o dia e "a receber" global. As três
 * somas são feitas pelo repositório (no banco), sem ler as linhas.
 */
export async function montarResumoCaixa(
  repo: RepositorioLancamentos,
  data: string = hojeBR(),
): Promise<ResumoCaixa> {
  const [dia, ateData, aReceber] = await Promise.all([
    repo.somarPeriodo(data, data),
    repo.somarPeriodo(undefined, data),
    repo.aReceber(),
  ]);
  return {
    data,
    dia: dia.resumo,
    saldoAcumulado: ateData.resumo.saldo,
    aReceber: semDetalhes(aReceber),
  };
}

/** Lançamentos de uma data (inclusive os anulados, que não contam) + resumo (GET /api/lancamentos). */
export async function resumoDoDia(
  repo: RepositorioLancamentos,
  data: string = hojeBR(),
  estoque?: RepositorioEstoque,
): Promise<RespostaListagem> {
  const [lancamentos, resumo] = await Promise.all([
    repo.listar({ de: data, ate: data, incluirAnulados: true }),
    montarResumoCaixa(repo, data),
  ]);
  return { lancamentos: estoque ? await anexarItens(estoque, lancamentos) : lancamentos, resumo };
}
