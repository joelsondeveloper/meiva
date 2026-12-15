import { chamarApi } from "@/lib/chat/api";
import type { LancamentoSalvo } from "@/lib/lancamentos/tipos";
import type { DadosLembrete, FormaConta } from "./tipos";

/** Chamadas do navegador para as contas do mês. Usado só em componentes "use client". */

const json = (corpo: unknown): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(corpo),
});

export type LembreteNaTela = { id: string; dados: DadosLembrete };

export const prepararLembretesApi = () =>
  chamarApi<{ lembretes: LembreteNaTela[] }>("/api/contas/lembretes", { method: "POST" });

export const responderLembreteApi = (id: string, corpo: { acao: "paguei" | "ainda_nao"; valor?: number; forma?: FormaConta }) =>
  chamarApi<{ desfecho: string; lancamento: LancamentoSalvo | null }>(`/api/contas/lembretes/${id}`, json(corpo));

export const pagarContaApi = (id: string, corpo: { competencia?: string; valor?: number; forma?: FormaConta }) =>
  chamarApi<{ lancamento: LancamentoSalvo | null; mensagem: string }>(`/api/contas/${id}`, json({ acao: "pagar", ...corpo }));

export const mudarValorContaApi = (id: string, valor: number | null) =>
  chamarApi<{ mensagem: string }>(`/api/contas/${id}`, json({ acao: "valor", valor }));

export const encerrarContaApi = (id: string) => chamarApi<{ mensagem: string }>(`/api/contas/${id}`, json({ acao: "encerrar" }));

/** "800", "800,50", "R$ 1.200" → centavos, ou null. */
export function lerReais(texto: string): number | null {
  const s = texto.replace(/[R$\s]/gi, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const c = Math.round(Number(s) * 100);
  return c > 0 && c <= 100_000_000 ? c : null;
}
