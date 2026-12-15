import type { LancamentoSalvo } from "@/lib/lancamentos/tipos";

/** Formas de pagar uma conta (fiado não existe aqui). */
export const FORMAS_CONTA = ["pix", "dinheiro", "cartao", "outro"] as const;
export type FormaConta = (typeof FORMAS_CONTA)[number];
export const ehFormaConta = (v: unknown): v is FormaConta => FORMAS_CONTA.includes(v as FormaConta);

export const ROTULO_FORMA: Record<FormaConta, string> = {
  pix: "Pix",
  dinheiro: "Dinheiro",
  cartao: "Cartão",
  outro: "Outro",
};

/** Linha de contas_recorrentes (sem user_id: o repositório já é de uma pessoa). */
export type Conta = {
  id: string;
  nome: string;
  /** null = o valor muda todo mês. No DAS é sempre null: o valor vem de parametros_mei. */
  valor_centavos: number | null;
  dia_vencimento: number;
  forma_pagamento: FormaConta | null;
  tipo: "conta" | "das";
  ativa: boolean;
  criada_em: string;
  encerrada_em: string | null;
};

export type ContaNova = Pick<Conta, "nome" | "valor_centavos" | "dia_vencimento" | "forma_pagamento" | "tipo">;

/** Linha de contas_pagamentos, com o estado da saída no caixa. */
export type Pagamento = {
  id: string;
  conta_id: string;
  competencia: string;
  lancamento_id: string;
  valor_centavos: number;
  pago_em: string;
  /** A saída foi desfeita: a competência volta a não estar paga. */
  anulado: boolean;
};

export type ResultadoPagar = { jaPago: boolean; lancamento: LancamentoSalvo; pagamento: Omit<Pagamento, "anulado"> };

/** Lembrete no chat (linha de pendencias_estoque com tipo 'conta'). */
export type DadosLembrete = {
  texto: string;
  contaId: string;
  competencia: string;
  nome: string;
  tipo: "conta" | "das";
  /** null = valor muda (ou DAS sem parâmetros do ano). */
  valor: number | null;
  /** YYYY-MM-DD */
  vence: string;
  /** Pergunta a forma antes de lançar (a conta não tem forma guardada). */
  precisaForma: boolean;
  /** Link oficial para pagar (só no DAS). */
  portal?: string;
};

export type Lembrete = {
  id: string;
  chave: string;
  dados: DadosLembrete;
  estado: "aberta" | "resolvida";
  desfecho: string | null;
  criada_em: string;
  expira_em: string;
};

/**
 * Contas e pagamentos de UMA pessoa. Supabase (com o login dela e o RLS) e
 * memória (testes e modo demonstração).
 */
export interface RepositorioContas {
  /** Ativas (e as encerradas, se pedir), da mais antiga para a mais nova. */
  listar(incluirEncerradas?: boolean): Promise<Conta[]>;
  criar(nova: ContaNova): Promise<Conta>;
  /** null se não existe ou está encerrada. */
  atualizar(id: string, campos: Partial<Pick<Conta, "valor_centavos" | "dia_vencimento" | "forma_pagamento" | "nome">>): Promise<Conta | null>;
  /** Só marca encerrada_em. null se não existe ou já estava encerrada. */
  encerrar(id: string): Promise<Conta | null>;
  /** Pagamentos de competência >= `desde` (YYYY-MM). */
  pagamentos(desde: string): Promise<Pagamento[]>;
  /** Lançamento + pagamento numa operação só; já paga devolve o que existe (função pagar_conta). */
  pagar(contaId: string, competencia: string, valor: number, forma: FormaConta | null, data: string): Promise<ResultadoPagar>;

  /** Lembretes criados a partir de `desdeISO` (qualquer estado). */
  lembretesDesde(desdeISO: string): Promise<Lembrete[]>;
  lembretesAbertos(): Promise<Lembrete[]>;
  criarLembrete(chave: string, dados: DadosLembrete, expiraEm: string): Promise<Lembrete>;
  lembrete(id: string): Promise<Lembrete | null>;
  /** Fecha uma vez só: false se já estava fechado ou vencido. */
  fecharLembrete(id: string, desfecho: string): Promise<boolean>;
  concluirLembrete(id: string, desfecho: string): Promise<void>;
  reabrirLembrete(id: string): Promise<void>;
}

export class ErroContas extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ErroContas";
  }
}
