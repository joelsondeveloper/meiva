import type { Lancamento } from "@/lib/interpreter/schema";
import type {
  CamposCorrecao,
  FiltroLancamentos,
  LancamentoSalvo,
  RepositorioLancamentos,
  Substituicao,
} from "@/lib/lancamentos/tipos";

/** Linha guardada com o dono, como no banco (user_id). */
type Linha = LancamentoSalvo & { user_id: string };

/**
 * "Banco" em memória compartilhado por vários repositórios, um por pessoa.
 * Serve para os testes provarem que a conta A não vê nem mexe na conta B.
 */
export class BancoMemoria {
  linhas: Linha[] = [];
  seq = 0;
}

/** Dono padrão quando ninguém diz (testes antigos, comparador de modelos). */
export const USUARIO_PADRAO_MEMORIA = "00000000-0000-4000-8000-0000000000aa";

const copia = ({ user_id: _dono, ...l }: Linha): LancamentoSalvo => {
  void _dono;
  return { ...l };
};

/**
 * Repositório em memória com o mesmo contrato do Supabase. Usado nos testes,
 * no modo demonstração e no scripts/comparar-modelos.ts.
 *
 * Cada instância enxerga só as linhas do seu `userId`, como o RLS faz no
 * banco. Para simular duas contas, passe o mesmo `banco` com userIds diferentes.
 * `created_at` é um relógio fictício crescente, para a ordem ser determinística.
 */
export class RepositorioMemoria implements RepositorioLancamentos {
  readonly userId: string;
  private readonly banco: BancoMemoria;

  /** `created_at` opcional nos iniciais: os dados de demonstração usam horas de verdade. */
  constructor(
    iniciais: readonly (Lancamento & { created_at?: string })[] = [],
    opcoes: { banco?: BancoMemoria; userId?: string } = {},
  ) {
    this.banco = opcoes.banco ?? new BancoMemoria();
    this.userId = opcoes.userId ?? USUARIO_PADRAO_MEMORIA;
    for (const { created_at, ...l } of iniciais) this.criar(l, created_at);
  }

  private minhas(): Linha[] {
    return this.banco.linhas.filter((l) => l.user_id === this.userId);
  }

  /** Estado completo desta conta, incluindo anulados (para conferir o resultado de um cenário). */
  todos(): LancamentoSalvo[] {
    return this.minhas().map(copia);
  }

  private criar(l: Lancamento, createdAt?: string): LancamentoSalvo {
    const seq = ++this.banco.seq;
    const salvo: Linha = {
      ...l,
      id: `00000000-0000-4000-8000-${String(seq).padStart(12, "0")}`,
      created_at: createdAt ?? new Date(Date.UTC(2026, 0, 1, 0, 0, seq)).toISOString(),
      anulado_em: null,
      user_id: this.userId,
    };
    this.banco.linhas.push(salvo);
    return copia(salvo);
  }

  /** Como o delete por user_id no banco: some tudo desta conta, só dela. */
  apagarTudoDaConta(): void {
    this.banco.linhas = this.banco.linhas.filter((l) => l.user_id !== this.userId);
  }

  private ativos(): Linha[] {
    return this.minhas().filter((l) => !l.anulado_em);
  }

  private achar(id: string): Linha | undefined {
    return this.minhas().find((x) => x.id === id);
  }

  async inserir(lancamentos: readonly Lancamento[]) {
    return lancamentos.map((l) => this.criar(l));
  }

  async listar(filtro: FiltroLancamentos = {}) {
    return (filtro.incluirAnulados ? this.minhas() : this.ativos())
      .filter((l) => (!filtro.de || l.data >= filtro.de) && (!filtro.ate || l.data <= filtro.ate))
      .sort((a, b) => a.data.localeCompare(b.data) || a.created_at.localeCompare(b.created_at))
      .map(copia);
  }

  async listarFiados() {
    return this.ativos()
      .filter((l) => l.forma_pagamento === "fiado" || l.natureza === "recebimento_fiado")
      .map(copia);
  }

  async ultimos(n: number) {
    return this.ativos()
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, n)
      .map(copia);
  }

  async buscarPorId(id: string) {
    const l = this.achar(id);
    return l ? copia(l) : null;
  }

  async anular(id: string) {
    const l = this.achar(id);
    if (!l || l.anulado_em) return null;
    l.anulado_em = new Date(Date.UTC(2026, 0, 1, 1, 0, ++this.banco.seq)).toISOString();
    return copia(l);
  }

  async restaurar(id: string) {
    const l = this.achar(id);
    if (!l || !l.anulado_em) return null;
    l.anulado_em = null;
    return copia(l);
  }

  async substituir(id: string, novo: Lancamento): Promise<Substituicao | null> {
    const anulado = await this.anular(id);
    if (!anulado) return null;
    return { anulado, criado: this.criar(novo, anulado.created_at) };
  }

  async atualizar(id: string, campos: CamposCorrecao) {
    const l = this.achar(id);
    if (!l || l.anulado_em) return null;
    Object.assign(l, campos);
    return copia(l);
  }
}
