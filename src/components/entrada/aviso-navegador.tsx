"use client";

import { useId, useRef, useState } from "react";
import {
  IconeAbrirFora,
  IconeAlerta,
  IconeCerto,
  IconeCopiar,
  IconePontosDeitados,
  IconePontosEmPe,
} from "@/components/icones";
import { BotaoDesenhado } from "./botao-desenhado";
import type { NavegadorEmbutido } from "@/lib/navegador";

/**
 * "Para entrar, abra no navegador": aparece antes do botão do Google quando a
 * página foi aberta dentro do WhatsApp, do Instagram etc. (lib/navegador.ts),
 * onde o Google costuma barrar o login.
 *
 * O link copiado leva o código do convite junto (/c/<CODIGO>), porque o cookie
 * que o QR deixou fica preso dentro daquele app.
 */
export function AvisoNavegador({ navegador, codigo }: { navegador: NavegadorEmbutido; codigo: string | null }) {
  const id = useId();
  const campo = useRef<HTMLInputElement>(null);
  const [copiou, setCopiou] = useState<"sim" | "nao" | null>(null);
  /** Só aparece se a cópia falhar: aí a pessoa copia segurando o dedo no link. */
  const [link, setLink] = useState<string | null>(null);

  async function copiar() {
    const endereco = `${window.location.origin}${codigo ? `/c/${codigo}` : "/"}`;
    try {
      await navigator.clipboard.writeText(endereco);
      setCopiou("sim");
    } catch {
      // Muitos navegadores embutidos não deixam copiar: mostra o link já selecionado.
      setLink(endereco);
      setCopiou("nao");
      requestAnimationFrame(() => campo.current?.select());
    }
  }

  const Pontos = navegador.sistema === "iphone" ? IconePontosDeitados : IconePontosEmPe;

  return (
    <section
      aria-labelledby={`${id}-titulo`}
      className="flex flex-col gap-3 rounded-apoio border-2 border-primaria bg-superficie p-4 text-left"
    >
      <h2 id={`${id}-titulo`} className="flex items-start gap-2 text-xl font-bold">
        <IconeAlerta className="mt-1 size-5 text-primaria" />
        Para entrar, abra no navegador
      </h2>
      <p>
        {navegador.app ? `Você abriu a MEIva dentro do ${navegador.app}.` : "Você abriu a MEIva dentro de outro app."} Ali o
        Google pode não deixar entrar.
      </p>
      <ol className="flex list-decimal flex-col gap-1 pl-6 marker:font-bold">
        <li>
          Toque em <BotaoDesenhado Icone={Pontos} nome="três pontinhos" />, no canto da tela.
        </li>
        <li>
          Toque em <strong>Abrir no navegador</strong>.
        </li>
      </ol>
      <button
        type="button"
        onClick={() => void copiar()}
        className="flex min-h-14 w-full items-center justify-center gap-2 rounded-controle bg-acento px-4 text-lg font-bold text-sobre-acento transition-[background-color,scale] duration-150 hover:bg-acento-forte active:scale-[0.98]"
      >
        <IconeCopiar className="size-5" />
        Copiar link
      </button>
      <p role="status" className="empty:hidden">
        {copiou === "sim" && (
          <span className="flex items-start gap-2 text-entrada">
            <IconeCerto className="mt-0.5 size-5" />
            Link copiado. Abra o navegador do celular e cole no endereço.
          </span>
        )}
        {copiou === "nao" && (
          <span className="flex items-start gap-2">
            <IconeAbrirFora className="mt-0.5 size-5" />
            Não deu para copiar sozinho. Toque e segure no link abaixo para copiar.
          </span>
        )}
      </p>
      {link && (
        <input
          ref={campo}
          readOnly
          value={link}
          aria-label="Link da MEIva"
          onFocus={(e) => e.currentTarget.select()}
          className="min-h-12 w-full rounded-controle border border-borda-forte bg-fundo px-4"
        />
      )}
    </section>
  );
}
