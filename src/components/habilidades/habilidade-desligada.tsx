"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ligarOuDesligar, textoDoErro } from "@/lib/chat/api";
import { habilidade, type IdHabilidade } from "@/lib/habilidades/catalogo";

/**
 * Rota de uma função desligada (ex.: /fiados com os Fiados desligados): não
 * quebra, explica e oferece ligar. Os dados continuam guardados.
 */
export function HabilidadeDesligada({ id }: { id: IdHabilidade }) {
  const router = useRouter();
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const h = habilidade(id);

  async function ligar() {
    setOcupado(true);
    setErro(null);
    try {
      await ligarOuDesligar(id, "ligar");
      router.refresh();
    } catch (e) {
      setErro(textoDoErro(e));
      setOcupado(false);
    }
  }

  return (
    <section className="flex flex-col items-start gap-3 rounded-bloco border border-borda bg-superficie p-6 sm:p-8">
      <h2 className="text-2xl font-bold">{h.tituloDesligada}</h2>
      <p className="max-w-prose text-texto-suave">{h.frase}</p>
      <p className="max-w-prose text-texto-suave">Nada foi apagado: o que você já anotou continua guardado.</p>
      <button
        type="button"
        onClick={() => void ligar()}
        disabled={ocupado}
        aria-busy={ocupado || undefined}
        className="mt-2 inline-flex min-h-14 w-full items-center justify-center rounded-controle bg-acento px-6 text-lg font-bold text-sobre-acento transition-[background-color,scale] duration-150 hover:bg-acento-forte active:scale-[0.98] disabled:cursor-wait sm:w-auto"
      >
        {ocupado ? "Ligando…" : "Ligar"}
      </button>
      {erro && (
        <p role="alert" className="text-erro">
          {erro}
        </p>
      )}
    </section>
  );
}
