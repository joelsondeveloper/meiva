"use client";

import { useEffect, useRef, useState } from "react";
import { IconeCerto, IconeCirculo } from "@/components/icones";
import { ligarOuDesligar, textoDoErro } from "@/lib/chat/api";
import { habilidade, type IdHabilidade } from "@/lib/habilidades/catalogo";
import type { Visao } from "@/lib/habilidades/servico";

const BOTAO =
  "inline-flex min-h-12 items-center justify-center gap-2 rounded-controle px-5 text-lg font-bold transition-[background-color,scale] duration-150 active:scale-[0.98] disabled:cursor-wait";
export const BOTAO_CHEIO = `${BOTAO} bg-primaria text-sobre-primaria hover:bg-primaria-forte`;
export const BOTAO_CONTORNO = `${BOTAO} border border-borda-forte hover:bg-fundo`;

/** "Ligada" / "Desligada" com ícone (nunca só cor). */
export function EstadoLigada({ ligada }: { ligada: boolean }) {
  return ligada ? (
    <span className="inline-flex items-center gap-1.5 font-bold text-primaria">
      <IconeCerto className="size-5" />
      Ligada
    </span>
  ) : (
    <span className="inline-flex items-center gap-1.5 text-texto-suave">
      <IconeCirculo className="size-5" />
      Desligada
    </span>
  );
}

/**
 * Ligar / Desligar uma função. Ligar é na hora; desligar pede confirmação
 * ali mesmo, com o resumo do que acontece ("Os registros ficam guardados").
 * Usado no menu Mais e no cartão de funções do chat.
 */
export function BotaoLigarDesligar({
  id,
  ligada,
  desligaJunto = [],
  onMudou,
}: {
  id: IdHabilidade;
  ligada: boolean;
  /** Nomes das funções ligadas que dependem desta (desligam junto). */
  desligaJunto?: string[];
  onMudou: (visao: Visao) => void;
}) {
  const [confirmando, setConfirmando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const confirmarRef = useRef<HTMLParagraphElement>(null);
  const botaoRef = useRef<HTMLButtonElement>(null);
  const h = habilidade(id);

  useEffect(() => {
    if (confirmando) confirmarRef.current?.focus();
  }, [confirmando]);

  async function mudar(acao: "ligar" | "desligar") {
    setOcupado(true);
    setErro(null);
    try {
      onMudou(await ligarOuDesligar(id, acao));
      setConfirmando(false);
      requestAnimationFrame(() => botaoRef.current?.focus());
    } catch (e) {
      setErro(textoDoErro(e));
    } finally {
      setOcupado(false);
    }
  }

  if (confirmando) {
    return (
      <div role="group" aria-label={`Desligar ${h.nome}`} className="flex flex-col gap-3">
        <p ref={confirmarRef} tabIndex={-1} className="font-bold outline-none">
          Vou esconder {h.nomeComArtigo}.
          {desligaJunto.length > 0 && ` ${desligaJunto.join(" e ")} precisa dessa função e desliga junto.`} Os registros ficam guardados.
        </p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={BOTAO_CHEIO} aria-busy={ocupado || undefined} disabled={ocupado} onClick={() => void mudar("desligar")}>
            {ocupado ? "Escondendo…" : "Sim, esconder"}
          </button>
          <button
            type="button"
            className={BOTAO_CONTORNO}
            disabled={ocupado}
            onClick={() => {
              setConfirmando(false);
              requestAnimationFrame(() => botaoRef.current?.focus());
            }}
          >
            Cancelar
          </button>
        </div>
        {erro && <p role="alert" className="text-erro">{erro}</p>}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      {ligada ? (
        <button ref={botaoRef} type="button" className={BOTAO_CONTORNO} onClick={() => setConfirmando(true)} aria-label={`Desligar ${h.nome}`}>
          Desligar
        </button>
      ) : (
        <button
          ref={botaoRef}
          type="button"
          className={BOTAO_CHEIO}
          aria-busy={ocupado || undefined}
          disabled={ocupado}
          onClick={() => void mudar("ligar")}
          aria-label={`Ligar ${h.nome}`}
        >
          {ocupado ? "Ligando…" : "Ligar"}
        </button>
      )}
      {erro && <p role="alert" className="text-erro">{erro}</p>}
    </div>
  );
}
