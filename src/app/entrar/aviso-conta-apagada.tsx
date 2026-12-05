"use client";

import { useSearchParams } from "next/navigation";

/** Depois de "Apagar minha conta": a confirmação na tela de entrar (?conta=apagada). */
export function AvisoContaApagada() {
  if (useSearchParams().get("conta") !== "apagada") return null;
  return (
    <p role="status" className="mt-6 rounded-controle border border-primaria bg-primaria-suave px-4 py-3 text-center text-lg font-bold">
      Sua conta foi apagada.
    </p>
  );
}
