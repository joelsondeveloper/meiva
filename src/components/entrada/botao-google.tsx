"use client";

import { useState, useTransition } from "react";
import { entrarComGoogle } from "@/app/entrar/acoes";
import { IconeGoogle } from "@/components/icones";
import { limparConversa } from "@/lib/chat/conversa";

/**
 * "Entrar com Google" da página inicial. `principal` (âmbar) é o normal;
 * dentro de um navegador embutido fica neutro, porque ali o caminho que
 * funciona é o do aviso.
 */
export function BotaoGoogle({ principal = true }: { principal?: boolean }) {
  const [ocupado, iniciar] = useTransition();
  const [erro, setErro] = useState<string | null>(null);

  const entrar = () => {
    setErro(null);
    iniciar(async () => {
      // Conversa de outra conta nesta aba não pode aparecer para quem entra.
      limparConversa();
      const r = await entrarComGoogle();
      if (r && !r.ok) setErro(r.mensagem);
    });
  };

  return (
    <div className="flex flex-col gap-3">
      <button
        type="button"
        onClick={entrar}
        aria-busy={ocupado || undefined}
        className={`flex min-h-14 w-full items-center justify-center gap-2 rounded-controle px-4 text-lg font-bold transition-[background-color,scale] duration-150 active:scale-[0.98] aria-busy:cursor-wait ${
          principal
            ? "bg-acento text-sobre-acento hover:bg-acento-forte"
            : "border border-borda-forte bg-superficie text-texto hover:bg-fundo"
        }`}
      >
        <IconeGoogle />
        {ocupado ? "Abrindo o Google…" : "Entrar com Google"}
      </button>
      {erro && (
        <p role="alert" className="rounded-controle border border-erro bg-erro-suave px-4 py-3">
          {erro}
        </p>
      )}
    </div>
  );
}
