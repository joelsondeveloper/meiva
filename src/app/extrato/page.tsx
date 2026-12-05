import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { ExtratoCompleto } from "@/components/extrato/extrato-completo";
import { HabilidadeDesligada } from "@/components/habilidades/habilidade-desligada";
import { Carregando, Pagina } from "@/components/pagina";
import { contextoDaPagina } from "@/lib/auth/pagina";
import { hojeBR } from "@/lib/datas";
import { montarExtrato } from "@/lib/extrato/extrato";
import { lerFiltros, paraQuery } from "@/lib/extrato/filtros";
import { montarResumoCaixa } from "@/lib/lancamentos/resumo";

export const metadata: Metadata = {
  title: "Extrato",
  description:
    "Tudo o que entrou e saiu do caixa, dia por dia, com busca e filtros.",
};

/**
 * Extrato completo (função extra "extrato_completo"): como o extrato do
 * banco. Saldo no topo, filtros em botões grandes (estado na URL), totais do
 * período com o fiado à parte e a lista por dia, com as mesmas linhas e ações
 * do extrato de hoje. Sem aba própria: abre pelo Resumo e pelo link do agente.
 */
export default function PaginaExtrato({ searchParams }: PageProps<"/extrato">) {
  return (
    <Pagina titulo="Extrato" descricao="Tudo o que entrou e saiu, dia por dia.">
      <Suspense fallback={<Carregando texto="Juntando suas movimentações…" />}>
        <ConteudoExtrato searchParams={searchParams} />
      </Suspense>
    </Pagina>
  );
}

async function ConteudoExtrato({
  searchParams,
}: Pick<PageProps<"/extrato">, "searchParams">) {
  await connection();
  const ctx = await contextoDaPagina();
  // Desligado: a rota não quebra; explica e oferece ligar (os dados ficam).
  if (!(await ctx.habilidades.ligada("extrato_completo")))
    return <HabilidadeDesligada id="extrato_completo" />;

  const hoje = hojeBR();
  const filtros = lerFiltros(await searchParams, hoje);
  const [caixa, pagina] = await Promise.all([
    montarResumoCaixa(ctx.repo, hoje),
    montarExtrato(ctx.repo, filtros, null, ctx.estoque),
  ]);
  const query = paraQuery(filtros);

  return (
    <ExtratoCompleto
      key={query}
      filtros={filtros}
      query={query}
      saldoAtual={caixa.saldoAcumulado}
      inicial={pagina}
    />
  );
}
