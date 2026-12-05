import type { Lancamento } from "@/lib/interpreter/schema";
import type { LancamentoSalvo, Substituicao } from "@/lib/lancamentos/tipos";

/**
 * Produtos e estoque. "Peça" é a combinação produto + tamanho + cor; sem
 * tamanho e cor é a peça padrão. Valores em centavos.
 * contagem null = a pessoa nunca informou quantas tem (não se conta).
 */

export type Peca = {
  id: string;
  produto_id: string;
  tamanho: string | null;
  cor: string | null;
  /** Só quando diferente do preço do produto. */
  preco_centavos: number | null;
  contagem: number | null;
  estoque_minimo: number | null;
  /** Vendeu mais do que tinha: esperando a pessoa informar quantas tem. */
  conferir: boolean;
};

export type Produto = {
  id: string;
  nome: string;
  nome_normalizado: string;
  preco_centavos: number | null;
  custo_centavos: number | null;
  arquivado_em: string | null;
  criado_em: string;
};

export type ProdutoComPecas = Produto & {
  /** Soma das peças contadas, feita pelo repositório (no banco); null = nenhuma é contada. */
  total: number | null;
  pecas: Peca[];
};

export type ItemVenda = {
  id: string;
  lancamento_id: string;
  peca_id: string;
  quantidade: number;
  preco_unit_centavos: number;
  contada: boolean;
  produto_id: string;
  produto_nome: string;
  tamanho: string | null;
  cor: string | null;
};

export type TipoMovimento =
  | "contagem_inicial"
  | "entrada"
  | "venda"
  | "ajuste"
  | "devolucao"
  | "anulacao_venda"
  | "restauracao_venda"
  | "correcao_venda";

export type Movimento = {
  id: string;
  peca_id: string;
  tipo: TipoMovimento;
  /** Com sinal. */
  quantidade: number;
  /** false = só histórico: a peça não estava sendo contada. */
  contado: boolean;
  lancamento_id: string | null;
  observacao: string | null;
  criado_em: string;
};

/** Qual peça: pelo id, pelo produto, ou pelo nome (que cria o que faltar). */
export type RefPeca =
  | { peca_id: string }
  | { produto_id: string; tamanho: string | null; cor: string | null; preco_produto_novo?: number | null }
  | {
      nome: string;
      nome_normalizado: string;
      tamanho: string | null;
      cor: string | null;
      preco_produto_novo?: number | null;
    };

export type ItemNovo = RefPeca & { quantidade: number; preco_unit_centavos: number };
export type ItemEntrada = RefPeca & { quantidade: number };

/** Retrato de uma peça depois de uma operação (o que a tela e o agente ecoam). */
export type EfeitoPeca = {
  peca_id: string;
  produto_id: string;
  produto_nome: string;
  tamanho: string | null;
  cor: string | null;
  /** Preço que vale para a peça depois da operação. */
  preco_centavos: number | null;
  /** Com sinal. */
  quantidade: number;
  /** Mexeu na contagem. */
  contada: boolean;
  antes: number | null;
  contagem: number | null;
  estoque_minimo: number | null;
  produto_criado: boolean;
  peca_criada: boolean;
  lancamento_id: string | null;
};

export type VendaNova = { lancamento: Lancamento; itens: ItemNovo[] };

export type CamposProduto = Partial<{
  nome: string;
  nome_normalizado: string;
  preco_centavos: number | null;
  custo_centavos: number | null;
  arquivado_em: string | null;
}>;

export type CamposPeca = Partial<{ preco_centavos: number | null; estoque_minimo: number | null }>;

/**
 * Estoque de UMA pessoa. Implementado pelo Supabase (repositorio-supabase.ts,
 * uma função no banco por operação) e em memória (testes e demonstração).
 * Nada aqui apaga dado.
 */
export interface RepositorioEstoque {
  /** Todos os produtos com suas peças, inclusive os arquivados. */
  listar(): Promise<ProdutoComPecas[]>;
  itensDe(lancamentoIds: readonly string[]): Promise<ItemVenda[]>;
  /** Mais novos primeiro. */
  movimentos(pecaIds: readonly string[], limite: number): Promise<Movimento[]>;

  registrarVendas(vendas: readonly VendaNova[]): Promise<{ criados: LancamentoSalvo[]; efeitos: EfeitoPeca[] }>;
  /**
   * Peça que já está na venda é ignorada (efeitos vazio = nada mudou).
   * null = a venda não existe, está anulada ou não é venda.
   */
  vincularItens(lancamentoId: string, itens: readonly ItemNovo[]): Promise<{ efeitos: EfeitoPeca[] } | null>;
  anularVenda(id: string): Promise<{ lancamento: LancamentoSalvo; efeitos: EfeitoPeca[] } | null>;
  restaurarVenda(id: string): Promise<{ lancamento: LancamentoSalvo; efeitos: EfeitoPeca[] } | null>;
  substituirVenda(
    id: string,
    novo: Lancamento,
    itens: readonly ItemNovo[],
  ): Promise<(Substituicao & { efeitos: EfeitoPeca[] }) | null>;
  entrada(
    itens: readonly ItemEntrada[],
    tipo: "entrada" | "devolucao",
    despesa: Lancamento | null,
  ): Promise<{ despesa: LancamentoSalvo | null; efeitos: EfeitoPeca[] }>;
  /** "Tenho 8": começa a contar ou acerta. Tira o "conferir". */
  contar(peca: RefPeca, contagem: number): Promise<EfeitoPeca>;
  /** [−] [+]. null se a peça não é contada ou ficaria abaixo de zero ao tirar. */
  ajustar(pecaId: string, delta: number): Promise<EfeitoPeca | null>;
  criarPeca(peca: RefPeca): Promise<EfeitoPeca>;
  /** null se não existe. Lança ErroNomeRepetido se o nome já é de outro produto ativo. */
  atualizarProduto(id: string, campos: CamposProduto): Promise<Produto | null>;
  atualizarPeca(id: string, campos: CamposPeca): Promise<Peca | null>;
}

export class ErroEstoque extends Error {
  constructor(
    message: string,
    /** Código do Postgres/PostgREST. */
    readonly codigo?: string,
  ) {
    super(message);
    this.name = "ErroEstoque";
  }
}

export class ErroNomeRepetido extends ErroEstoque {
  constructor() {
    super("Já existe um produto com esse nome.", "23505");
    this.name = "ErroNomeRepetido";
  }
}

/** Migração 0008 não aplicada: tabela ou função não existe. Nada foi gravado. */
export const semEstoqueNoBanco = (e: unknown) =>
  e instanceof ErroEstoque && ["42P01", "42883", "PGRST200", "PGRST202", "PGRST205"].includes(e.codigo ?? "");
