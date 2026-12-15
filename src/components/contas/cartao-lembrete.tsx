"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { BOTAO_CHEIO, BOTAO_CONTORNO } from "@/components/habilidades/botao-ligar";
import { TextoComNumeros } from "@/components/texto-com-numeros";
import { ErroApi, textoDoErro } from "@/lib/chat/api";
import { lerReais, responderLembreteApi, type LembreteNaTela } from "@/lib/contas/cliente";
import { FORMAS_CONTA, ROTULO_FORMA, type FormaConta } from "@/lib/contas/tipos";
import type { LancamentoSalvo } from "@/lib/lancamentos/tipos";
import { PGMEI } from "@/lib/mei/parametros";

const CAMPO =
  "block min-h-12 w-40 rounded-controle border border-borda-forte bg-fundo px-4 py-2 text-lg text-texto placeholder:text-texto-suave";

/** O que falta perguntar antes de anotar o pagamento. */
type Etapa = "botoes" | "valor" | "forma";

/**
 * Lembrete de conta na Conversa ("Hoje vence o aluguel, R$ 800,00. Já pagou?").
 * Só no app (sem push). Nunca anota saída sem um toque: "Paguei" anota a saída
 * e marca o mês como pago, uma vez só. "Ainda não" esconde até amanhã. Se a
 * pessoa responder por texto, o servidor fecha o cartão (lembrete de uso único).
 */
export function CartaoLembrete({
  lembrete,
  onFeito,
}: {
  lembrete: LembreteNaTela;
  /** Respondido: tira o cartão. Com lançamento, a conversa mostra o comprovante (com Desfazer). */
  onFeito: (desfecho: string, lancamento: LancamentoSalvo | null) => void;
}) {
  const d = lembrete.dados;
  const das = d.tipo === "das";
  const [etapa, setEtapa] = useState<Etapa>("botoes");
  const [valor, setValor] = useState<number | null>(null);
  const [textoValor, setTextoValor] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function enviar(acao: "paguei" | "ainda_nao", extra: { valor?: number; forma?: FormaConta } = {}) {
    setOcupado(true);
    setErro(null);
    try {
      const r = await responderLembreteApi(lembrete.id, { acao, ...extra });
      onFeito(r.desfecho, r.lancamento);
    } catch (e) {
      const falta = e instanceof ErroApi && typeof e.corpo === "object" && e.corpo !== null ? (e.corpo as { falta?: string }).falta : undefined;
      if (falta === "forma") {
        if (extra.valor) setValor(extra.valor);
        setEtapa("forma");
      } else if (falta === "valor" || falta === "portal") setEtapa("valor");
      else if (e instanceof ErroApi && e.status === 409) onFeito(e.message, null);
      else setErro(textoDoErro(e));
    } finally {
      setOcupado(false);
    }
  }

  function paguei() {
    if (d.valor === null) return setEtapa("valor");
    if (d.precisaForma) return setEtapa("forma");
    void enviar("paguei");
  }

  function salvarValor(e: FormEvent) {
    e.preventDefault();
    const c = lerReais(textoValor);
    if (!c) return setErro("Escreva o valor, por exemplo 800 ou 99,90.");
    setValor(c);
    if (d.precisaForma) return setEtapa("forma");
    void enviar("paguei", { valor: c });
  }

  return (
    <section aria-label={das ? "Lembrete do DAS" : `Lembrete: ${d.nome}`} className="flex flex-col gap-3 rounded-apoio border border-borda-forte bg-superficie px-4 py-4 sm:px-5">
      <p className="text-lg font-bold break-words">
        <TextoComNumeros>{d.texto}</TextoComNumeros>
      </p>

      {etapa === "botoes" && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className={BOTAO_CHEIO} disabled={ocupado} aria-busy={ocupado || undefined} onClick={paguei}>
            {das ? "Já paguei" : "Paguei"}
          </button>
          {das ? (
            <a href={d.portal ?? PGMEI} target="_blank" rel="noopener noreferrer" className={BOTAO_CONTORNO}>
              Abrir o portal para pagar
              <span className="sr-only"> (abre em outra aba)</span>
            </a>
          ) : (
            <>
              <button type="button" className={BOTAO_CONTORNO} disabled={ocupado} onClick={() => void enviar("ainda_nao")}>
                Ainda não
              </button>
              <button type="button" className={BOTAO_CONTORNO} disabled={ocupado} onClick={() => setEtapa("valor")}>
                O valor mudou
              </button>
            </>
          )}
          <Link href="/contas" className={BOTAO_CONTORNO}>
            Ver contas
          </Link>
        </div>
      )}

      {etapa === "valor" && (
        <form onSubmit={salvarValor} className="flex flex-col gap-2" noValidate>
          <label htmlFor={`valor-${lembrete.id}`} className="font-bold">
            {das ? "Quanto você pagou?" : `Quanto deu ${d.nome.toLowerCase()} este mês?`}
          </label>
          <div className="flex flex-wrap gap-2">
            <input
              id={`valor-${lembrete.id}`}
              className={CAMPO}
              inputMode="decimal"
              autoComplete="off"
              placeholder="R$"
              autoFocus
              value={textoValor}
              onChange={(e) => setTextoValor(e.target.value)}
            />
            <button type="submit" className={BOTAO_CHEIO} disabled={ocupado} aria-busy={ocupado || undefined}>
              {ocupado ? "Anotando…" : "Anotar"}
            </button>
            <button type="button" className={BOTAO_CONTORNO} disabled={ocupado} onClick={() => setEtapa("botoes")}>
              Voltar
            </button>
          </div>
        </form>
      )}

      {etapa === "forma" && (
        <div className="flex flex-col gap-2">
          <p className="font-bold">Como você pagou?</p>
          <div className="flex flex-wrap gap-2">
            {FORMAS_CONTA.map((f) => (
              <button
                key={f}
                type="button"
                className={BOTAO_CONTORNO}
                disabled={ocupado}
                onClick={() => void enviar("paguei", { forma: f, ...(valor ? { valor } : {}) })}
              >
                {ROTULO_FORMA[f]}
              </button>
            ))}
          </div>
        </div>
      )}

      {erro && (
        <p role="alert" className="text-erro">
          {erro}
        </p>
      )}
    </section>
  );
}
