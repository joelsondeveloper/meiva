"use client";

import { useEffect, useRef, useState } from "react";
import { IconeCerto, IconeDesfazer } from "@/components/icones";

/** Quanto tempo o aviso fica na tela. Pausa enquanto o dedo, o mouse ou o foco estão nele. */
export const DURACAO_AVISO_MS = 8000;

export type Aviso = {
  /** Muda a cada aviso, para reiniciar o tempo. */
  id: string;
  texto: string;
  /** Botão "Desfazer" (some quando a ação não tem volta pela tela). */
  onDesfazer?: () => void;
};

/**
 * Aviso curto embaixo, logo acima do campo (como os avisos de "desfazer" dos
 * apps de e-mail e banco). A região `aria-live` fica sempre montada, para o
 * leitor de tela anunciar o texto quando ele chega.
 */
export function AvisoDesfazer({ aviso, onFechar }: { aviso: Aviso | null; onFechar: () => void }) {
  const [pausado, setPausado] = useState(false);
  const fecharRef = useRef(onFechar);
  useEffect(() => {
    fecharRef.current = onFechar;
  });

  useEffect(() => {
    if (!aviso || pausado) return;
    const t = setTimeout(() => fecharRef.current(), DURACAO_AVISO_MS);
    return () => clearTimeout(t);
  }, [aviso, pausado]);

  return (
    <div
      aria-live="polite"
      aria-atomic="true"
      className="pointer-events-none absolute inset-x-3 bottom-full mb-3 flex justify-center sm:inset-x-6 lg:inset-x-8"
    >
      {aviso && (
        <div
          key={aviso.id}
          onPointerEnter={() => setPausado(true)}
          onPointerLeave={() => setPausado(false)}
          onFocus={() => setPausado(true)}
          onBlur={() => setPausado(false)}
          className="pointer-events-auto flex w-full max-w-[36rem] animate-entrar items-center gap-3 rounded-apoio bg-texto py-1 pr-1 pl-4 text-fundo"
        >
          <IconeCerto className="size-5 shrink-0" />
          <p className="min-w-0 flex-1 py-2">{aviso.texto}</p>
          {aviso.onDesfazer && (
            <button
              type="button"
              onClick={() => {
                aviso.onDesfazer?.();
                onFechar();
              }}
              className="flex min-h-12 shrink-0 items-center gap-1 rounded-controle px-3 font-bold underline-offset-4 transition-colors duration-150 hover:underline focus-visible:outline-fundo"
            >
              <IconeDesfazer className="size-5" />
              Desfazer
            </button>
          )}
        </div>
      )}
    </div>
  );
}
