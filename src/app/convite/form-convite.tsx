"use client";

import { useActionState, useEffect, useId, useRef } from "react";
import { MENSAGENS_CONVITE, type MotivoConvite } from "@/lib/auth/codigo-convite";
import { resgatarConvite } from "./acoes";

/** Campo do código: grande, em maiúsculas, aceita colar o código ou o link inteiro do convite. */
export function FormConvite({ codigo, motivo }: { codigo: string; motivo: MotivoConvite | null }) {
  const id = useId();
  const campo = useRef<HTMLInputElement>(null);
  const [estado, acao, enviando] = useActionState(resgatarConvite, { motivo, codigo, vez: 0 });

  useEffect(() => {
    if (estado.vez > 0) campo.current?.focus();
  }, [estado.vez]);

  return (
    <form action={acao} className="flex flex-col gap-4" noValidate>
      <div className="flex flex-col gap-2">
        <label htmlFor={`${id}-campo`} className="text-lg font-bold">
          Código do convite
        </label>
        <input
          ref={campo}
          id={`${id}-campo`}
          name="codigo"
          type="text"
          defaultValue={estado.codigo}
          autoComplete="off"
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="go"
          aria-invalid={estado.motivo ? true : undefined}
          aria-describedby={estado.motivo ? `${id}-erro ${id}-dica` : `${id}-dica`}
          // As maiúsculas são só na tela (o cursor não pula ao corrigir no meio); o servidor converte.
          className="block min-h-16 w-full rounded-controle border-2 border-borda-forte bg-superficie px-4 text-2xl font-bold tracking-wider uppercase aria-invalid:border-erro"
        />
        <p id={`${id}-dica`} className="text-texto-suave">
          Letras e números. Pode digitar ou colar.
        </p>
      </div>

      <div role="alert" key={estado.vez} className="empty:hidden">
        {estado.motivo && (
          <p id={`${id}-erro`} className="rounded-controle border border-erro bg-erro-suave px-4 py-3">
            {MENSAGENS_CONVITE[estado.motivo]}
          </p>
        )}
      </div>

      <button
        type="submit"
        aria-busy={enviando || undefined}
        onClick={(e) => enviando && e.preventDefault()}
        className="flex min-h-14 w-full items-center justify-center rounded-controle bg-acento px-4 text-lg font-bold text-sobre-acento transition-[background-color,scale] duration-150 hover:bg-acento-forte active:scale-[0.98] aria-busy:cursor-wait"
      >
        {enviando ? "Conferindo…" : "Continuar"}
      </button>
    </form>
  );
}
