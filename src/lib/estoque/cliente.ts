import { chamarApi } from "@/lib/chat/api";
import type { Eco, RespostaEstoque } from "./textos";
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

export const vincularVenda = (corpo: {
  lancamentoId: string;
  produtoId: string | null;
  nome: string;
  tamanho: string | null;
  cor: string | null;
  quantidade: number;
  precoUnit: number;
}) => enviar<RespostaEstoque>("/api/estoque/vincular", "POST", corpo);
