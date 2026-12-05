import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { HabilidadeDesligada } from "@/components/habilidades/habilidade-desligada";
import { Carregando, Pagina, Vazio } from "@/components/pagina";
import { ListaProdutos } from "@/components/produtos/lista-produtos";
import { contextoDaPagina } from "@/lib/auth/pagina";
import { semEstoqueNoBanco } from "@/lib/estoque/tipos";

export const metadata: Metadata = {
  title: "Produtos",
  description: "Seus produtos, preços e peças.",
};

/** Aba Produtos (função "produtos"). Com o "estoque" ligado, mostra as quantidades. */
export default function PaginaProdutos() {
  return (
    <Pagina titulo="Produtos" descricao="O que você vende e por quanto.">
      <Suspense fallback={<Carregando texto="Arrumando a prateleira…" />}>
        <ConteudoProdutos />
      </Suspense>
    </Pagina>
  );
}

async function ConteudoProdutos() {
  await connection();
  const ctx = await contextoDaPagina();
  if (!(await ctx.habilidades.ligada("produtos"))) return <HabilidadeDesligada id="produtos" />;
  const comEstoque = await ctx.habilidades.ligada("estoque");
  const produtos = await ctx.estoque.listar().catch((e: unknown) => {
    if (semEstoqueNoBanco(e)) return null;
    throw e;
  });
  if (!produtos) return <Vazio titulo="Quase lá" texto="Os produtos ainda não estão disponíveis. Tente de novo mais tarde." />;
  return <ListaProdutos produtos={produtos} comEstoque={comEstoque} />;
}
