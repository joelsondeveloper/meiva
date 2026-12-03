"use client";

import { useState } from "react";
import { IconeBaixar, IconeImprimir } from "@/components/icones";
import { Valor } from "@/components/valor";
import type { PaginaExtrato } from "@/lib/extrato/extrato";
import { linkDoExtrato, type FiltrosExtrato } from "@/lib/extrato/filtros";
import { FiltrosDoExtrato } from "./filtros-extrato";
import { ListaDoExtrato } from "./lista-extrato";

const LINK_EXPORTAR =
  "inline-flex min-h-12 items-center justify-center gap-2 rounded-controle border border-borda-forte bg-superficie px-4 text-lg font-bold transition-[background-color,scale] duration-150 hover:bg-primaria-suave active:scale-[0.98]";

/**
 * Saldo no topo (como no extrato do banco), totais do período, exportar e a
 * lista. O pai troca a `key` quando os filtros mudam: tudo recomeça com a
 * página nova que o servidor mandou.
 */
export function ExtratoCompleto({
  filtros,
  query,
  saldoAtual,
  inicial,
}: {
  filtros: FiltrosExtrato;
  query: string;
  saldoAtual: number;
  inicial: PaginaExtrato;
}) {
  const [saldo, setSaldo] = useState(saldoAtual);

  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] lg:gap-12">
      <div className="flex flex-col gap-8">
        <section aria-labelledby="saldo-titulo" className="flex flex-col gap-1">
          <h2 id="saldo-titulo" className="text-texto-suave">
            Dinheiro no caixa agora
          </h2>
          <p
            className={`text-4xl font-bold sm:text-5xl ${saldo < 0 ? "text-saida" : ""}`}
          >
            <Valor centavos={saldo} destaque />
          </p>
          <p className="text-texto-suave">
            Tudo que entrou menos tudo que saiu, desde o começo. Fiado só conta
            quando é pago.
          </p>
        </section>

        <FiltrosDoExtrato filtros={filtros} />

        <section
          aria-labelledby="exportar-titulo"
          className="hidden flex-col gap-2 border-t border-borda pt-6 lg:flex"
          data-sem-impressao
        >
          <Exportar filtros={filtros} />
        </section>
      </div>

      <div className="flex flex-col gap-6">
        <ListaDoExtrato
          filtros={filtros}
          query={query}
          inicial={inicial}
          onSaldo={setSaldo}
        />
        <section
          aria-labelledby="exportar-titulo-celular"
          className="flex flex-col gap-2 border-t border-borda pt-6 lg:hidden"
          data-sem-impressao
        >
          <Exportar filtros={filtros} celular />
        </section>
      </div>
    </div>
  );
}

/** Baixar CSV e imprimir/PDF, com os filtros marcados. */
function Exportar({
  filtros,
  celular = false,
}: {
  filtros: FiltrosExtrato;
  celular?: boolean;
}) {
  return (
    <>
      <h2
        id={celular ? "exportar-titulo-celular" : "exportar-titulo"}
        className="text-xl font-bold"
      >
        Levar para fora
      </h2>
      <p className="text-texto-suave">
        Com os filtros que estão marcados agora.
      </p>
      <div className="flex flex-col gap-2">
        <a
          href={linkDoExtrato(filtros, "/api/extrato/csv")}
          download
          className={LINK_EXPORTAR}
        >
          <IconeBaixar className="size-5" />
          Baixar planilha (CSV)
        </a>
        <a
          href={linkDoExtrato(filtros, "/extrato/imprimir")}
          className={LINK_EXPORTAR}
        >
          <IconeImprimir className="size-5" />
          Imprimir ou salvar PDF
        </a>
      </div>
    </>
  );
}
