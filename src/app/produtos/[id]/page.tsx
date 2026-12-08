import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense, type ReactNode } from "react";
import { HabilidadeDesligada } from "@/components/habilidades/habilidade-desligada";
import { IconeVoltar } from "@/components/icones";
import { BotaoSecundario, Carregando, Pagina, Vazio } from "@/components/pagina";
import { DetalheProduto, type MovimentoNaTela } from "@/components/produtos/detalhe-produto";
import { contextoDaPagina } from "@/lib/auth/pagina";
import { semEstoqueNoBanco } from "@/lib/estoque/tipos";
import { formatarCentavos } from "@/lib/formatacao";

export const metadata: Metadata = {
  title: "Produto",
  description: "Preço, tamanhos, quantidades e histórico de um produto.",
};

const LIMITE_HISTORICO = 30;

/** Moldura de quando ainda não há produto para dar o título. */
const Simples = ({ children }: { children: ReactNode }) => (
  <Pagina titulo="Produto" descricao="Preço e peças.">
    {children}
  </Pagina>
);

export default function PaginaProduto({ params }: PageProps<"/produtos/[id]">) {
  return (
    <Suspense
      fallback={
        <Simples>
          <Carregando texto="Procurando o produto…" />
        </Simples>
      }
    >
      <ConteudoProduto params={params} />
    </Suspense>
  );
}

async function ConteudoProduto({ params }: Pick<PageProps<"/produtos/[id]">, "params">) {
  await connection();
  const { id } = await params;
  const ctx = await contextoDaPagina();
  if (!(await ctx.habilidades.ligada("produtos"))) {
    return (
      <Simples>
        <HabilidadeDesligada id="produtos" />
      </Simples>
    );
  }

  const produtos = await ctx.estoque.listar().catch((e: unknown) => {
    if (semEstoqueNoBanco(e)) return [];
    throw e;
  });
  const produto = produtos.find((p) => p.id === id);
  if (!produto) {
    return (
      <Simples>
        <Vazio titulo="Não achei esse produto" texto="Veja a lista de produtos." acao={<BotaoSecundario href="/produtos">Ver produtos</BotaoSecundario>} />
      </Simples>
    );
  }

  const comEstoque = await ctx.habilidades.ligada("estoque");
  let movimentos: MovimentoNaTela[] = [];
  if (comEstoque) {
    const lista = await ctx.estoque.movimentos(
      produto.pecas.map((p) => p.id),
      LIMITE_HISTORICO,
    );
    const ids = [...new Set(lista.flatMap((m) => (m.lancamento_id ? [m.lancamento_id] : [])))];
    const vendas = new Map(
      (await Promise.all(ids.map((i) => ctx.repo.buscarPorId(i)))).flatMap((l) =>
        l ? [[l.id, `${l.descricao} · ${formatarCentavos(l.valor_centavos)}`] as const] : [],
      ),
    );
    movimentos = lista.map((m) => ({ ...m, venda: (m.lancamento_id && vendas.get(m.lancamento_id)) || null }));
  }

  return (
    <Pagina titulo={produto.nome} descricao={comEstoque ? "Preço, peças e histórico." : "Preço, tamanhos e cores."}>
      <Link href="/produtos" className="-ml-2 mb-4 inline-flex min-h-12 items-center gap-1 rounded-controle px-2 font-bold text-primaria">
        <IconeVoltar className="size-5" />
        Todos os produtos
      </Link>
      <DetalheProduto produto={produto} movimentos={movimentos} comEstoque={comEstoque} />
    </Pagina>
  );
}
