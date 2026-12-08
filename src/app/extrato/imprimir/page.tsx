import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { BotaoImprimir } from "@/components/extrato/botao-imprimir";
import { IconeVoltar } from "@/components/icones";
import { LinhaLancamento, SeloAnulado } from "@/components/lancamento/linha";
import { Marca } from "@/components/marca";
import { Carregando } from "@/components/pagina";
import { Valor } from "@/components/valor";
import { horaDoLancamento } from "@/components/chat/extrato-hoje";
import { TotaisDoPeriodo } from "@/components/extrato/lista-extrato";
import { HabilidadeDesligada } from "@/components/habilidades/habilidade-desligada";
import { contextoDaPagina } from "@/lib/auth/pagina";
import { hojeBR } from "@/lib/datas";
import { anexarItens } from "@/lib/estoque/com-estoque";
import { dataCompleta, legendaDoIntervalo } from "@/lib/extrato/extrato";
import {
  FORMAS_EXTRATO,
  lerFiltros,
  linkDoExtrato,
  TIPOS_EXTRATO,
  type FiltrosExtrato,
} from "@/lib/extrato/filtros";
import { montarResumoCaixa } from "@/lib/lancamentos/resumo";

export const metadata: Metadata = {
  title: "Extrato para imprimir",
  description: "O extrato filtrado, limpo para imprimir ou salvar em PDF.",
};

/**
 * Versão para imprimir ou salvar em PDF: tudo o que passa nos filtros (sem
 * "Carregar mais"), sem barra de abas nem botões no papel. O botão chama a
 * impressão do navegador, que já oferece "Salvar como PDF".
 */
export default function PaginaImprimir({
  searchParams,
}: PageProps<"/extrato/imprimir">) {
  return (
    <main className="mx-auto w-full max-w-[52rem] px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[calc(var(--altura-abas)+2rem)] sm:px-8 lg:pt-10 print:max-w-none print:p-0">
      <Suspense fallback={<Carregando texto="Montando o extrato…" />}>
        <ConteudoImprimir searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

function descreverFiltros(f: FiltrosExtrato): string {
  const partes: string[] = [];
  if (f.tipo !== "tudo")
    partes.push(
      `só o que ${TIPOS_EXTRATO.find((t) => t.id === f.tipo)!.rotulo.toLowerCase()}`,
    );
  if (f.formas.length > 0)
    partes.push(
      `forma: ${f.formas.map((id) => FORMAS_EXTRATO.find((x) => x.id === id)!.rotulo).join(", ")}`,
    );
  if (f.busca) partes.push(`procurando "${f.busca}"`);
  return partes.join(" · ");
}

async function ConteudoImprimir({
  searchParams,
}: Pick<PageProps<"/extrato/imprimir">, "searchParams">) {
  await connection();
  const ctx = await contextoDaPagina();
  if (!(await ctx.habilidades.ligada("extrato_completo")))
    return <HabilidadeDesligada id="extrato_completo" />;

  const hoje = hojeBR();
  const filtros = lerFiltros(await searchParams, hoje);
  const [caixa, filtrados, totais] = await Promise.all([
    montarResumoCaixa(ctx.repo, hoje),
    ctx.repo.listarExtrato(filtros).then((l) => anexarItens(ctx.estoque, l)),
    ctx.repo.totaisDoExtrato(filtros),
  ]);
  // Já vêm do mais novo para o mais antigo.
  const dias = [...Map.groupBy(filtrados, (l) => l.data)];
  const outros = descreverFiltros(filtros);

  return (
    <div className="flex flex-col gap-6">
      <div
        className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
        data-sem-impressao
      >
        <Link
          href={linkDoExtrato(filtros)}
          className="-ml-2 inline-flex min-h-12 items-center gap-1 self-start rounded-controle px-2 font-bold text-primaria"
        >
          <IconeVoltar className="size-5" />
          Voltar ao extrato
        </Link>
        <BotaoImprimir />
      </div>

      <header className="flex flex-col gap-1 border-b-2 border-borda-forte pb-4">
        <Marca className="h-6 self-start" />
        <h1 className="mt-3 text-3xl font-bold">Extrato</h1>
        <p>
          {legendaDoIntervalo(filtros.de, filtros.ate).replace(/^./, (c) =>
            c.toUpperCase(),
          )}
        </p>
        {outros && <p className="text-texto-suave">{outros}</p>}
        <p className="flex flex-wrap items-baseline gap-x-2">
          <span className="text-texto-suave">
            Dinheiro no caixa em {dataCompleta(hoje).replace(/^[^,]+, /, "")}:
          </span>
          <Valor centavos={caixa.saldoAcumulado} className="font-bold" />
        </p>
      </header>

      <TotaisDoPeriodo
        totais={totais}
        de={filtros.de}
        ate={filtros.ate}
      />

      {dias.length === 0 ? (
        <p className="text-lg">Nada neste período com esses filtros.</p>
      ) : (
        dias.map(([data, lancamentos]) => (
          <section key={data} aria-labelledby={`p-${data}`}>
            <h2
              id={`p-${data}`}
              className="border-b-2 border-borda-forte pb-1 text-lg font-bold"
            >
              {dataCompleta(data)}
            </h2>
            <ul className="divide-y divide-borda">
              {lancamentos.map((l) => (
                <li key={l.id} data-impressao-linha>
                  <LinhaLancamento
                    lancamento={l}
                    hora={horaDoLancamento(l)}
                    riscado={Boolean(l.anulado_em)}
                    rotuloRiscado={<SeloAnulado />}
                  />
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
      <p className="border-t border-borda pt-3 text-texto-suave">
        Gerado pela MEIva. Anulados aparecem riscados e não entram nos totais.
        Fiado fica fora do saldo até ser pago.
      </p>
    </div>
  );
}
