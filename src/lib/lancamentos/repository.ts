import type { Lancamento } from "@/lib/interpreter/schema";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import type {
  CamposCorrecao,
  FiltroLancamentos,
  LancamentoSalvo,
  RepositorioLancamentos,
  Substituicao,
} from "./tipos";

const TABELA = "lancamentos";
const COLUNAS =
  "id, tipo, natureza, valor_centavos, descricao, forma_pagamento, pessoa, data, created_at, anulado_em";

/** Falha de leitura/escrita no banco. */
export class RepositoryError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "RepositoryError";
  }
}

const db = () => getSupabaseServerClient().from(TABELA);

function falha(acao: string, error: { message: string }): never {
  throw new RepositoryError(`Falha ao ${acao}: ${error.message}`, { cause: error });
}

const paraLinha = (l: Lancamento) => ({
  tipo: l.tipo,
  natureza: l.natureza,
  valor_centavos: l.valor_centavos,
  descricao: l.descricao,
  forma_pagamento: l.forma_pagamento,
  pessoa: l.pessoa,
  data: l.data,
});

async function anular(id: string) {
  const { data, error } = await db()
    .update({ anulado_em: new Date().toISOString() })
    .eq("id", id)
    .is("anulado_em", null)
    .select(COLUNAS)
    .maybeSingle();
  if (error) falha("desfazer lançamento", error);
  return (data ?? null) as LancamentoSalvo | null;
}

async function restaurar(id: string) {
  const { data, error } = await db()
    .update({ anulado_em: null })
    .eq("id", id)
    .not("anulado_em", "is", null)
    .select(COLUNAS)
    .maybeSingle();
  if (error) falha("restaurar lançamento", error);
  return (data ?? null) as LancamentoSalvo | null;
}

/**
 * Anula o antigo e cria o novo. O supabase-js não tem transação; sem uma
 * função no banco (exigiria migração), a atomicidade vem de compensação:
 *  1. anula o antigo só se ainda estiver ativo (o update condicional impede
 *     duas correções simultâneas do mesmo lançamento);
 *  2. cria o novo com o created_at do antigo;
 *  3. se o passo 2 falhar, restaura o antigo e repassa o erro.
 * Pior caso (queda entre 2 e 3): o antigo fica anulado e visível com
 * "Restaurar" no extrato; nada some.
 */
async function substituir(id: string, novo: Lancamento): Promise<Substituicao | null> {
  const anulado = await anular(id);
  if (!anulado) return null;
  const { data, error } = await db()
    .insert({ ...paraLinha(novo), created_at: anulado.created_at })
    .select(COLUNAS)
    .single();
  if (error) {
    await restaurar(id).catch(() => undefined);
    falha("corrigir lançamento", error);
  }
  return { anulado, criado: data as LancamentoSalvo };
}

/** Repositório real (Supabase). Consultas com `anulado_em is null`, salvo pedido explícito. */
export const repositorioSupabase: RepositorioLancamentos = {
  async inserir(lancamentos: readonly Lancamento[]) {
    if (lancamentos.length === 0) return [];
    const { data, error } = await db().insert(lancamentos.map(paraLinha)).select(COLUNAS);
    if (error) falha("salvar lançamentos", error);
    return (data ?? []) as LancamentoSalvo[];
  },

  async listar(filtro: FiltroLancamentos = {}) {
    let q = db().select(COLUNAS);
    if (!filtro.incluirAnulados) q = q.is("anulado_em", null);
    if (filtro.de) q = q.gte("data", filtro.de);
    if (filtro.ate) q = q.lte("data", filtro.ate);
    const { data, error } = await q
      .order("data", { ascending: true })
      .order("created_at", { ascending: true });
    if (error) falha("listar lançamentos", error);
    return (data ?? []) as LancamentoSalvo[];
  },

  async listarFiados() {
    const { data, error } = await db()
      .select(COLUNAS)
      .is("anulado_em", null)
      .or("forma_pagamento.eq.fiado,natureza.eq.recebimento_fiado")
      .order("created_at", { ascending: true });
    if (error) falha("listar fiados", error);
    return (data ?? []) as LancamentoSalvo[];
  },

  async ultimos(n: number) {
    const { data, error } = await db()
      .select(COLUNAS)
      .is("anulado_em", null)
      .order("created_at", { ascending: false })
      .limit(n);
    if (error) falha("listar últimos lançamentos", error);
    return (data ?? []) as LancamentoSalvo[];
  },

  async buscarPorId(id: string) {
    const { data, error } = await db().select(COLUNAS).eq("id", id).maybeSingle();
    if (error) falha("buscar lançamento", error);
    return (data ?? null) as LancamentoSalvo | null;
  },

  anular,
  restaurar,
  substituir,

  async atualizar(id: string, campos: CamposCorrecao) {
    const { data, error } = await db()
      .update(campos)
      .eq("id", id)
      .is("anulado_em", null)
      .select(COLUNAS)
      .maybeSingle();
    if (error) falha("corrigir lançamento", error);
    return (data ?? null) as LancamentoSalvo | null;
  },
};
