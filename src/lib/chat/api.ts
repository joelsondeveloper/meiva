import { PAGINA_ACEITE, PAGINA_CONVITE } from "@/lib/auth/rotas";
import type { ResumoDosDados } from "@/lib/conta/tipos";
import type { PaginaExtrato } from "@/lib/extrato/extrato";
import type { EntradaBoasVindas } from "@/lib/habilidades/boas-vindas";
import type { IdHabilidade } from "@/lib/habilidades/catalogo";
import type { Visao } from "@/lib/habilidades/servico";
import type { Correcao } from "@/lib/lancamentos/acoes";
import type {
  MensagemChat,
  RespostaCorrigir,
  RespostaDesfazer,
  RespostaRestaurar,
  RespostaInterpret,
  RespostaListagem,
} from "@/lib/lancamentos/tipos";

/**
 * Chamadas do navegador para a API, com erro sempre em português e curto.
 * Usado só em componentes "use client".
 */

export const ERRO_SEM_CONEXAO = "Sem internet. Confira a conexão e tente de novo.";

/** Erro já com a mensagem pronta para mostrar na tela. */
export class ErroApi extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** O corpo da resposta de erro, quando veio em JSON. */
    readonly corpo?: unknown,
  ) {
    super(message);
    this.name = "ErroApi";
  }
}

const MAX_CARACTERES_MENSAGEM = 140;

/**
 * Mensagem para o usuário a partir do status e do corpo da resposta.
 * Usa o `error` do servidor (que já é em português) quando ele existe e é
 * curto; senão, uma frase padrão pelo status (ex.: página HTML de erro da
 * Vercel, que não tem JSON).
 */
export function mensagemDeErro(status: number, corpo: unknown): string {
  if (status === 501) return "A MEIva ainda não está pronta para anotar. Tente mais tarde.";

  const doServidor =
    typeof corpo === "object" && corpo !== null && "error" in corpo ? corpo.error : undefined;
  if (
    typeof doServidor === "string" &&
    doServidor.trim() &&
    doServidor.length <= MAX_CARACTERES_MENSAGEM
  ) {
    return doServidor.trim();
  }

  // Só a gravação de áudio passa do limite da plataforma (que responde sem JSON).
  if (status === 413) return "A gravação ficou grande demais. Grave até 1 minuto.";
  if (status === 429) return "Muitas mensagens seguidas. Espere um pouco e tente de novo.";
  if (status === 408 || status === 504) return "A resposta demorou demais. Tente de novo.";
  if (status >= 500) return "Algo deu errado do nosso lado. Tente de novo.";
  return "Não deu certo. Tente de novo.";
}

/**
 * 403 do proxy com `ir`: falta o convite, ou os Termos mudaram enquanto a tela
 * estava aberta. A pessoa vai para a tela que resolve (só essas duas). A
 * conversa fica guardada na aba e continua lá na volta.
 */
function irParaOQueFalta(status: number, corpo: unknown): void {
  if (status !== 403 || typeof corpo !== "object" || corpo === null || !("ir" in corpo)) return;
  if (corpo.ir === PAGINA_CONVITE || corpo.ir === PAGINA_ACEITE) window.location.assign(corpo.ir);
}

export async function chamarApi<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    // O navegador só diz "Failed to fetch" (em inglês).
    throw new ErroApi(ERRO_SEM_CONEXAO, 0);
  }

  const corpo: unknown = await res.json().catch(() => null);
  if (!res.ok || corpo === null) {
    irParaOQueFalta(res.status, corpo);
    throw new ErroApi(mensagemDeErro(res.status, corpo), res.status, corpo);
  }
  return corpo as T;
}

/** Mensagem de qualquer erro (ErroApi ou inesperado) para mostrar na tela. */
export const textoDoErro = (erro: unknown): string =>
  erro instanceof ErroApi ? erro.message : "Algo deu errado. Tente de novo.";

const json = (method: string, corpo: unknown): RequestInit => ({
  method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(corpo),
});

/**
 * Manda as últimas mensagens da conversa para o agente (a última é do usuário).
 * `chave` identifica ESTA mensagem: ao tentar de novo a mesma, mande a mesma
 * chave, e o servidor não grava duas vezes.
 * `notas`: o que foi gravado ou feito pela tela; vão num bloco de contexto à parte,
 * sem gastar as vagas das mensagens.
 */
export const enviarMensagens = (mensagens: readonly MensagemChat[], chave?: string, notas?: readonly string[]) =>
  chamarApi<RespostaInterpret>(
    "/api/interpret",
    json("POST", { mensagens, ...(chave ? { chave } : {}), ...(notas?.length ? { notas } : {}) }),
  );

/**
 * Manda a gravação para virar texto. Só transcreve: o texto volta para o
 * campo e a pessoa confere antes de enviar. O áudio não fica guardado.
 */
export function transcreverAudio(audio: Blob, signal?: AbortSignal) {
  const corpo = new FormData();
  corpo.set("audio", audio);
  return chamarApi<{ texto: string }>("/api/transcrever", { method: "POST", body: corpo, signal });
}

export const buscarDia = () =>
  chamarApi<RespostaListagem>("/api/lancamentos", { cache: "no-store" });

/**
 * Desfaz (anula) um lançamento. No servidor é soft delete: a linha fica,
 * marcada como anulada. Anular de novo não muda nada.
 */
export const desfazerLancamento = (id: string) =>
  chamarApi<RespostaDesfazer>(`/api/lancamentos/${encodeURIComponent(id)}/desfazer`, {
    method: "POST",
  });

/** Traz de volta um lançamento anulado (o "Desfazer" do aviso e o "Restaurar" do extrato). */
export const restaurarLancamento = (id: string) =>
  chamarApi<RespostaRestaurar>(`/api/lancamentos/${encodeURIComponent(id)}/restaurar`, {
    method: "POST",
  });

/** Corrige: o servidor anula o antigo e cria o novo (o histórico fica). Valores em centavos. */
export const corrigirLancamento = (id: string, correcao: Correcao) =>
  chamarApi<RespostaCorrigir>(`/api/lancamentos/${encodeURIComponent(id)}/corrigir`, json("POST", correcao));

/** "Carregar mais" do Extrato completo: dias anteriores a `antes`, com os filtros da tela (query sem "?"). */
export const buscarMaisExtrato = (query: string, antes: string) =>
  chamarApi<PaginaExtrato>(`/api/extrato?${query ? `${query}&` : ""}antes=${encodeURIComponent(antes)}`, {
    cache: "no-store",
  });

// --- funções extras (habilidades), boas-vindas e preferências ----------------

/** Visão da pessoa: perfil (boas-vindas, marcos, preferências) e cada função pronta. */
export const buscarPerfil = () => chamarApi<Visao>("/api/perfil", { cache: "no-store" });

/** Uma resposta do roteiro de boas-vindas. */
export const responderBoasVindas = (entrada: EntradaBoasVindas) =>
  chamarApi<Visao>("/api/boas-vindas", json("POST", entrada));

/** Botões Ligar/Desligar (menu Mais, cartão de funções, tela de função desligada). */
export const ligarOuDesligar = (id: IdHabilidade, acao: "ligar" | "desligar") =>
  chamarApi<Visao>(`/api/habilidades/${encodeURIComponent(id)}`, json("POST", { acao }));

/** Botões [Sim, quero] e [Agora não] do cartão de sugestão. */
export const responderSugestao = (habilidade: IdHabilidade, aceitou: boolean) =>
  chamarApi<Visao>("/api/sugestoes", json("POST", { habilidade, aceitou }));

/** A pessoa abriu a aba nova: tira o selo "Novo". */
export const marcarAbaAberta = (id: IdHabilidade) =>
  chamarApi<Visao>(`/api/habilidades/${encodeURIComponent(id)}/aberta`, { method: "POST" });

/** Interruptor "Sugestões da MEIva" e esconder/mostrar o cartão de marcos. */
export const salvarPreferencias = (preferencias: { sugestoes?: boolean; marcosEscondidos?: boolean }) =>
  chamarApi<Visao>("/api/preferencias", json("POST", preferencias));

/** GET /api/conta: quanto a conta tem guardado (tela de confirmação de apagar). */
export const buscarResumoDosDados = () => chamarApi<ResumoDosDados>("/api/conta");

/** "Começar do zero" ou "Apagar minha conta". Sem id: o servidor usa a sessão. */
export const apagarDados = (acao: "zerar" | "apagar") =>
  chamarApi<{ ok: true }>(`/api/conta/${acao}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ confirmo: true }),
  });
