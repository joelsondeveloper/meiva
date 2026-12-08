import { chamarApi, ErroApi } from "@/lib/chat/api";
import type { Eco, Pergunta, RespostaEstoque } from "./textos";
import type { CamposPeca } from "./tipos";

/** Chamadas do navegador para produtos e estoque. Usado só em componentes "use client". */

const enviar = <T>(url: string, method: "POST" | "PATCH", corpo: unknown) =>
  chamarApi<T>(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) });

export const informarContagemDaPeca = (pecaId: string, contagem: number) =>
  enviar<{ contagem: number; eco?: Eco["texto"] }>(`/api/pecas/${pecaId}/contagem`, "POST", { contagem });

export const ajustarPeca = (pecaId: string, delta: 1 | -1) =>
  enviar<{ contagem: number }>(`/api/pecas/${pecaId}/contagem`, "POST", { delta });

export const salvarPeca = (pecaId: string, campos: Pick<CamposPeca, "estoque_minimo" | "preco_centavos">) =>
  enviar<unknown>(`/api/pecas/${pecaId}`, "PATCH", campos);

export const salvarProduto = (
  id: string,
  campos: { nome?: string; preco_centavos?: number | null; custo_centavos?: number | null; arquivado?: boolean },
) => enviar<unknown>(`/api/produtos/${id}`, "PATCH", campos);

export const adicionarProduto = (campos: { nome: string; preco_centavos: number | null; tamanho: string | null; cor: string | null }) =>
  enviar<{ produto_id: string }>("/api/produtos", "POST", campos);

export const adicionarPeca = (produtoId: string, campos: { tamanho: string | null; cor: string | null }) =>
  enviar<unknown>(`/api/produtos/${produtoId}/pecas`, "POST", campos);

/**
 * Botão de uma pergunta no chat. O servidor recusa pergunta encerrada ou
 * desatualizada; nesse caso vem só o desfecho para mostrar.
 */
export async function responderPendencia(
  id: string,
  corpo: { acao: string; contagem?: number },
): Promise<{ aplicada: boolean; desfecho: string; ecos: Eco[]; perguntas: Pergunta[] }> {
  try {
    const r = await enviar<{ desfecho: string } & RespostaEstoque>(`/api/pendencias/${id}`, "POST", corpo);
    return { aplicada: true, ...r };
  } catch (e) {
    if (e instanceof ErroApi && e.status === 409) {
      const desfecho = (e.corpo as { desfecho?: unknown } | null)?.desfecho;
      if (typeof desfecho === "string") return { aplicada: false, desfecho, ecos: [], perguntas: [] };
    }
    throw e;
  }
}
