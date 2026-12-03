import type { IdHabilidade } from "./catalogo";

/** De onde veio o "ligar" (coluna origem). */
export type Origem = "boas_vindas" | "sugestao" | "pedido" | "menu" | "migracao";

export type RespostaSugestao = "aceitou" | "recusou" | "ignorou";

/** Marcos de uso: cada um guarda quando aconteceu (ISO). */
export type Marcos = {
  primeira_venda?: string;
  primeira_despesa?: string;
  primeira_pergunta?: string;
  /** A pessoa escondeu o cartão (dá para reabrir no menu Mais). */
  escondido?: boolean;
};

export const IDS_MARCOS = ["primeira_venda", "primeira_despesa", "primeira_pergunta"] as const;
export type IdMarco = (typeof IDS_MARCOS)[number];

/** Linha de perfil_usuario (sem user_id: o repositório já é de uma pessoa). */
export type Perfil = {
  nome: string | null;
  segmento: string | null;
  boas_vindas_concluida_em: string | null;
  /** 1 a 5 (ver boas-vindas.ts). */
  boas_vindas_passo: number;
  sugestoes_ligadas: boolean;
  ignoradas_seguidas: number;
  /** Dia (YYYY-MM-DD, Brasília) em que as sugestões pausaram. */
  sugestoes_pausadas_em: string | null;
  marcos: Marcos;
};

/** Linha de habilidades_usuario. */
export type LinhaHabilidade = {
  habilidade: IdHabilidade;
  ligada: boolean;
  ligada_em: string | null;
  origem: Origem | null;
  recusas: number;
  ultima_recusa_em: string | null;
  bloqueada_ate: string | null;
  ultima_sugestao_em: string | null;
  aba_aberta_em: string | null;
};

/** Linha de sugestoes_log. */
export type RegistroSugestao = {
  id: string;
  habilidade: IdHabilidade;
  sugerida_em: string;
  resposta: RespostaSugestao | null;
  respondida_em: string | null;
};

/**
 * Acesso às tabelas de habilidades de UMA pessoa. Implementado pelo Supabase
 * (repositorio-supabase.ts, com o login da pessoa e o RLS) e em memória
 * (repositorio-memoria.ts, para testes e o modo demonstração).
 */
export interface RepositorioHabilidades {
  /** null = a pessoa ainda não tem perfil (conta nova). */
  lerPerfil(): Promise<Perfil | null>;
  /** Cria ou altera o perfil (só os campos passados). */
  salvarPerfil(campos: Partial<Perfil>): Promise<void>;
  listar(): Promise<LinhaHabilidade[]>;
  /** Cria ou substitui a linha da habilidade. */
  salvar(linha: LinhaHabilidade): Promise<void>;
  registrarSugestao(habilidade: IdHabilidade, sugeridaEm: string): Promise<RegistroSugestao>;
  /** Sugestões sem resposta (mais antigas primeiro). */
  pendentes(): Promise<RegistroSugestao[]>;
  /** A mais recente de uma habilidade (com ou sem resposta), ou null. */
  ultimaSugestao(habilidade: IdHabilidade): Promise<RegistroSugestao | null>;
  responderSugestao(id: string, resposta: RespostaSugestao, respondidaEm: string): Promise<void>;
}

export const PERFIL_NOVO: Perfil = {
  nome: null,
  segmento: null,
  boas_vindas_concluida_em: null,
  boas_vindas_passo: 1,
  sugestoes_ligadas: true,
  ignoradas_seguidas: 0,
  sugestoes_pausadas_em: null,
  marcos: {},
};

export function linhaNova(habilidade: IdHabilidade): LinhaHabilidade {
  return {
    habilidade,
    ligada: false,
    ligada_em: null,
    origem: null,
    recusas: 0,
    ultima_recusa_em: null,
    bloqueada_ate: null,
    ultima_sugestao_em: null,
    aba_aberta_em: null,
  };
}
