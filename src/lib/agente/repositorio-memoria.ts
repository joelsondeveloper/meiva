import { maisNovoPrimeiro, paginar, passaNosFiltros, somarTotais } from "@/lib/extrato/extrato";
import { contaDaPessoa } from "@/lib/fiados/cobranca";
import type { Lancamento } from "@/lib/interpreter/schema";
import { agruparEntradasPorForma } from "@/lib/lancamentos/formas";
import { normalizarPessoa } from "@/lib/lancamentos/pessoa";
import { agruparDevedores, calcularSaldo } from "@/lib/lancamentos/saldo";
import type {
  CamposCorrecao,
  FiltroDoExtrato,
  FiltroLancamentos,
  LancamentoSalvo,
  OpcoesDaLista,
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
 * Aqui as somas são as funções puras sobre todas as linhas; no Supabase, são as
 * funções do banco que repetem as mesmas regras (migração 0007).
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

  /** Vendas fiado e recebimentos, do mais antigo para o mais novo. */
  private fiados(): LancamentoSalvo[] {
    return this.ativos()
      .filter((l) => l.forma_pagamento === "fiado" || l.natureza === "recebimento_fiado")
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .map(copia);
  }

  async somarPeriodo(de: string | undefined, ate: string) {
    const periodo = await this.listar({ de, ate });
    const porForma = { pix: 0, dinheiro: 0, cartao: 0, outro: 0, sem_forma: 0 };
    for (const f of agruparEntradasPorForma(periodo).formas) porForma[f.forma] = f.valor_centavos;
    return { resumo: calcularSaldo(periodo), quantidade: periodo.length, porForma };
  }

  async aReceber() {
    return agruparDevedores(this.fiados());
  }

  async listarFiadosDaPessoa(chave: string) {
    return this.fiados()
      .filter((l) => normalizarPessoa(l.pessoa?.trim() || "Sem nome") === chave)
      .sort(maisNovoPrimeiro);
  }

  async contaEmAberto(chave: string) {
    return contaDaPessoa(await this.listarFiadosDaPessoa(chave));
  }

  private filtradas(f: FiltroDoExtrato, incluirAnulados: boolean): LancamentoSalvo[] {
    return (incluirAnulados ? this.minhas() : this.ativos())
      .filter((l) => l.data >= f.de && l.data <= f.ate && passaNosFiltros(l, f))
      .map(copia)
      .sort(maisNovoPrimeiro);
  }

  async totaisDoExtrato(f: FiltroDoExtrato) {
    return somarTotais(this.filtradas(f, false));
  }

  async paginaDoExtrato(f: FiltroDoExtrato, antes: string | null, porPagina: number) {
    const { dias, proximo } = paginar(this.filtradas(f, true), antes, porPagina);
    return { dias, proximo };
  }

  async listarExtrato(f: FiltroDoExtrato, opcoes: OpcoesDaLista = {}) {
    return this.filtradas(f, opcoes.incluirAnulados ?? true).slice(0, opcoes.limite);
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
