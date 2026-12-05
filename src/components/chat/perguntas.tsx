"use client";

import { useState, type FormEvent } from "react";
import { BOTAO_CHEIO, BOTAO_CONTORNO } from "@/components/habilidades/botao-ligar";
import { IconeCerto } from "@/components/icones";
import { TextoComNumeros } from "@/components/texto-com-numeros";
import { textoDoErro } from "@/lib/chat/api";
import type { Pergunta } from "@/lib/estoque/textos";

/** O que a pessoa tocou. "informar" leva o número de peças contado. */
export type Toque = { acao: "informar"; contagem: number } | { acao: "depois" | "atualizar" | "so_desta_vez" | "mesmo" | "novo" };

const CAMPO =
  "block min-h-12 w-28 rounded-controle border border-borda-forte bg-fundo px-4 py-2 text-lg text-texto placeholder:text-texto-suave";

function jaRespondida(p: Pergunta): string | null {
  if (p.resposta === null) return null;
  if (p.tipo === "contagem") {
    return p.resposta === "depois" ? "Ficou para depois. Está em “Conferir contagem”." : `Anotado: você tem ${p.resposta} ${p.nome}.`;
  }
  if (p.tipo === "preco") return p.resposta === "atualizado" ? "Preço guardado atualizado." : "O preço guardado continua o mesmo.";
  return p.resposta === "mesmo" ? `Juntei com ${p.candidato.nome}.` : `Ficou como outro produto: ${p.falado}.`;
}

/**
 * Pergunta de produtos ou estoque embaixo da resposta, com botões. A venda já
 * está salva: responder (ou não) nunca muda o caixa.
 */
export function CartaoPergunta({ pergunta: p, onResponder }: { pergunta: Pergunta; onResponder: (t: Toque) => Promise<void> }) {
  const [ocupado, setOcupado] = useState(false);
  const [informando, setInformando] = useState(false);
  const [valor, setValor] = useState("");
  const [erro, setErro] = useState<string | null>(null);

  async function responder(t: Toque) {
    setOcupado(true);
    setErro(null);
    try {
      await onResponder(t);
    } catch (e) {
      setErro(textoDoErro(e));
    } finally {
      setOcupado(false);
    }
  }

  function salvar(e: FormEvent) {
    e.preventDefault();
    const n = Number(valor);
    if (!/^\d{1,5}$/.test(valor.trim())) return setErro("Escreva quantas peças você tem, só o número.");
    void responder({ acao: "informar", contagem: n });
  }

  const feito = jaRespondida(p);
  const botao = (rotulo: string, t: Toque, cheio = false) => (
    <button type="button" className={cheio ? BOTAO_CHEIO : BOTAO_CONTORNO} disabled={ocupado} onClick={() => void responder(t)}>
      {rotulo}
    </button>
  );

  return (
    <section aria-label="Pergunta da MEIva" className="flex flex-col gap-3 rounded-apoio border border-borda-forte bg-superficie px-4 py-4 sm:px-5">
      <p className="text-lg font-bold break-words">
        <TextoComNumeros>{p.texto}</TextoComNumeros>
      </p>
      {feito ? (
        <p className="flex items-start gap-2 text-texto-suave" role="status">
          <IconeCerto className="mt-1 size-5 shrink-0 text-primaria" />
          <span>{feito}</span>
        </p>
      ) : p.tipo === "contagem" && informando ? (
        <form onSubmit={salvar} className="flex flex-col gap-2" noValidate>
          <label htmlFor={`campo-${p.id}`} className="font-bold">
            Quantas {p.nome} você tem?
          </label>
          <div className="flex flex-wrap gap-2">
            <input
              id={`campo-${p.id}`}
              className={CAMPO}
              inputMode="numeric"
              autoComplete="off"
              autoFocus
              value={valor}
              onChange={(e) => setValor(e.target.value)}
            />
            <button type="submit" className={BOTAO_CHEIO} disabled={ocupado} aria-busy={ocupado || undefined}>
              {ocupado ? "Salvando…" : "Salvar"}
            </button>
            {botao("Depois", { acao: "depois" })}
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap gap-2">
          {p.tipo === "contagem" && (
            <>
              <button type="button" className={BOTAO_CHEIO} disabled={ocupado} onClick={() => setInformando(true)}>
                Informar
              </button>
              {botao("Depois", { acao: "depois" })}
            </>
          )}
          {p.tipo === "preco" && (
            <>
              {botao("Atualizar", { acao: "atualizar" }, true)}
              {botao("Só desta vez", { acao: "so_desta_vez" })}
            </>
          )}
          {p.tipo === "parecido" && (
            <>
              {botao("É o mesmo", { acao: "mesmo" }, true)}
              {botao("É outro produto", { acao: "novo" })}
            </>
          )}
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
