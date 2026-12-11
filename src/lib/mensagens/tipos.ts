/**
 * Mensagens já processadas (idempotência do chat). A tela manda um id por
 * mensagem e reenvia o MESMO id se tentar de novo; o servidor reserva o id
 * antes de chamar a IA. Assim, reenviar nunca grava duas vezes.
 */

/** Passou disto, uma reserva "processando" é considerada abandonada e pode ser retomada. */
export const TEMPO_PROCESSANDO_MS = 90_000;
/** Reservas mais velhas que isto são apagadas (ao reservar). */
export const DIAS_GUARDADOS = 2;

export type Reserva =
  /** Primeira vez (ou reserva abandonada retomada): pode processar. */
  | { estado: "nova" }
  /** Já foi processada: devolva `resposta` sem chamar a IA. */
  | { estado: "concluida"; resposta: unknown }
  /** Outra requisição desta mesma mensagem está rodando agora. */
  | { estado: "processando" };

export interface RepositorioMensagens {
  reservar(chave: string): Promise<Reserva>;
  /** Guarda a resposta: reenviar a mesma chave devolve isto. */
  concluir(chave: string, resposta: unknown): Promise<void>;
  /** Nada foi gravado e a tentativa falhou: libera a chave para tentar de novo. */
  liberar(chave: string): Promise<void>;
}
