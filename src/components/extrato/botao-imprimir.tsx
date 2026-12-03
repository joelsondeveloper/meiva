"use client";

import { IconeImprimir } from "@/components/icones";

/** Abre a impressão do navegador (que também salva em PDF). */
export function BotaoImprimir() {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="inline-flex min-h-14 items-center justify-center gap-2 rounded-controle bg-acento px-6 text-lg font-bold text-sobre-acento transition-[background-color,scale] duration-150 hover:bg-acento-forte active:scale-[0.98]"
    >
      <IconeImprimir className="size-5" />
      Imprimir ou salvar PDF
    </button>
  );
}
