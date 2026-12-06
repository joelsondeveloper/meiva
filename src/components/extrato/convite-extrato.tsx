"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { IconeExtrato } from "@/components/icones";
import { ligarOuDesligar, textoDoErro } from "@/lib/chat/api";

/**
 * Convite discreto no Resumo quando o Extrato completo está desligado: uma
 * frase e um botão de texto. Não é o botão principal da tela (esse continua
 * sendo "Anotar uma venda"). Tocar liga a função e abre o extrato.
 */
export function ConviteExtrato() {
  const router = useRouter();
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function ligar() {
    setOcupado(true);
    setErro(null);
    try {
      await ligarOuDesligar("extrato_completo", "ligar");
      router.push("/extrato");
    } catch (e) {
      setErro(textoDoErro(e));
      setOcupado(false);
    }
  }

  return (
    <div className="mt-2 flex flex-col items-start gap-1 border-t border-dashed border-borda-forte pt-3">
      <p className="text-texto-suave">
        Quer ver tudo, dia por dia, com busca e filtros?
      </p>
      <button
        type="button"
        onClick={() => void ligar()}
        disabled={ocupado}
        aria-busy={ocupado || undefined}
        className="-ml-2 inline-flex min-h-12 items-center gap-2 rounded-controle px-2 font-bold text-primaria underline underline-offset-4 transition-colors duration-150 hover:bg-primaria-suave disabled:cursor-wait"
      >
        <IconeExtrato className="size-5" />
        {ocupado ? "Ligando…" : "Ligar o Extrato completo"}
      </button>
      {erro && (
        <p role="alert" className="text-erro">
          {erro}
        </p>
      )}
    </div>
  );
}
