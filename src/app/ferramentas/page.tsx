import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { PainelFerramentas } from "@/components/habilidades/painel-ferramentas";
import { Carregando, Pagina } from "@/components/pagina";
import { contextoDaPagina } from "@/lib/auth/pagina";

export const metadata: Metadata = {
  title: "Mais ferramentas",
  description: "Ligue ou desligue funções, escolha se quer sugestões e saia da conta.",
};

/** Menu "Mais": sempre o último item da barra (celular) e o fim da lateral (computador). */
export default function PaginaFerramentas() {
  return (
    <Pagina titulo="Mais ferramentas" descricao="Escolha o que aparece no seu app.">
      <Suspense fallback={<Carregando texto="Abrindo as ferramentas…" />}>
        <ConteudoFerramentas />
      </Suspense>
    </Pagina>
  );
}

async function ConteudoFerramentas() {
  await connection();
  const ctx = await contextoDaPagina();
  return <PainelFerramentas inicial={await ctx.habilidades.visao()} />;
}
