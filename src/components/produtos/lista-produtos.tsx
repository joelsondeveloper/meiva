"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { BOTAO_CONTORNO, BotaoLigarDesligar } from "@/components/habilidades/botao-ligar";
import { IconeAlerta, IconeAvancar } from "@/components/icones";
import { Valor } from "@/components/valor";
import { adicionarProduto } from "@/lib/estoque/cliente";
import { atencaoDoProduto, detalhesDoProduto, filtrarProdutos, variacoesDoProduto, type FiltroProdutos } from "@/lib/estoque/consultas";
import type { ProdutoComPecas } from "@/lib/estoque/tipos";
import { lerValorEmCentavos } from "@/lib/formatacao";
import { BOTAO_AMBAR, Campo, Erro, useAcao } from "./comum";

const FILTROS: { id: FiltroProdutos; rotulo: string }[] = [
  { id: "todos", rotulo: "Todos" },
  { id: "acabando", rotulo: "Acabando" },
  { id: "conferir", rotulo: "Conferir" },
];

/** Aba Produtos: busca, filtro rápido, lista com preço e (com o Estoque) quantidades. */
export function ListaProdutos({ produtos, comEstoque }: { produtos: ProdutoComPecas[]; comEstoque: boolean }) {
  const [busca, setBusca] = useState("");
  const [filtro, setFiltro] = useState<FiltroProdutos>("todos");
  const [arquivados, setArquivados] = useState(false);
  const [adicionando, setAdicionando] = useState(false);

  const quantosArquivados = produtos.filter((p) => p.arquivado_em).length;
  const ativos = produtos.length - quantosArquivados;
  const mostrados = filtrarProdutos(produtos, { busca, filtro: comEstoque && !arquivados ? filtro : "todos", arquivados });

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      {adicionando ? (
        <FormNovoProduto onFechar={() => setAdicionando(false)} />
      ) : (
        <button type="button" className={`${BOTAO_AMBAR} sm:self-start`} onClick={() => setAdicionando(true)}>
          Adicionar produto
        </button>
      )}

      {ativos === 0 && !arquivados ? (
        <section className="flex flex-col gap-2 rounded-bloco border border-dashed border-borda-forte px-5 py-8 sm:px-8">
          <h2 className="text-2xl font-bold">Seus produtos aparecem aqui sozinhos</h2>
          <p className="max-w-prose text-texto-suave">
            Conte uma venda na Conversa, como “vendi 2 blusas M a 50 no pix”. O produto e o preço ficam guardados. Não precisa cadastrar antes.
          </p>
          <Link href="/conversa" className={`${BOTAO_CONTORNO} mt-2 self-start`}>
            Ir para a Conversa
          </Link>
        </section>
      ) : (
        <section aria-labelledby="produtos-titulo" className="flex flex-col gap-4">
          <h2 id="produtos-titulo" className="sr-only">
            {arquivados ? "Produtos arquivados" : "Seus produtos"}
          </h2>
          <Campo id="busca-produto" rotulo="Procurar produto" type="search" value={busca} onChange={(e) => setBusca(e.target.value)} />
          {comEstoque && !arquivados && (
            <div role="group" aria-label="Mostrar" className="flex flex-wrap gap-2">
              {FILTROS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  aria-pressed={filtro === f.id}
                  onClick={() => setFiltro(f.id)}
                  className={`min-h-12 rounded-controle border px-4 text-lg transition-colors duration-150 ${
                    filtro === f.id ? "border-primaria bg-primaria-suave font-bold text-primaria" : "border-borda-forte hover:bg-superficie"
                  }`}
                >
                  {f.rotulo}
                </button>
              ))}
            </div>
          )}
          <p role="status" className="text-texto-suave">
            {mostrados.length === 1 ? "1 produto" : `${mostrados.length} produtos`}
            {arquivados ? " no arquivo" : ""}
          </p>
          <ul className="divide-y divide-borda border-y border-borda">
            {mostrados.map((p) => (
              <li key={p.id}>
                <LinhaProduto produto={p} comEstoque={comEstoque} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {(quantosArquivados > 0 || arquivados) && (
        <button type="button" className={`${BOTAO_CONTORNO} self-start`} onClick={() => setArquivados(!arquivados)}>
          {arquivados ? "Voltar aos produtos" : `Ver arquivados (${quantosArquivados})`}
        </button>
      )}

      {!comEstoque && <ConviteEstoque />}
    </div>
  );
}

/** Com o Estoque desligado: um convite discreto, que não atrapalha a lista. */
export function ConviteEstoque() {
  const router = useRouter();
  return (
    <section aria-labelledby="convite-estoque" className="flex flex-col gap-3 rounded-apoio border border-borda bg-superficie px-4 py-4 sm:px-5">
      <h2 id="convite-estoque" className="text-lg font-bold">
        Quer contar as peças também?
      </h2>
      <p className="text-texto-suave">Com o Estoque, a MEIva dá baixa quando vende, soma quando chega e avisa o que está acabando.</p>
      <div className="[&_button]:w-full sm:self-start">
        <BotaoLigarDesligar id="estoque" ligada={false} onMudou={() => router.refresh()} />
      </div>
    </section>
  );
}

/**
 * Uma linha da lista, no máximo 3 linhas de conteúdo e nenhum texto cortado
 * (se faltar largura, o texto quebra):
 *   1. nome e preço;
 *   2. tamanhos e cores, se houver ("P · M · G · azul, preta");
 *   3. com o Estoque: total de peças, o que precisa de atenção por extenso e as
 *      vendas do mês; sem o Estoque, só as vendas do mês.
 */
function LinhaProduto({ produto: p, comEstoque }: { produto: ProdutoComPecas; comEstoque: boolean }) {
  const variacoes = variacoesDoProduto(p);
  const detalhes = detalhesDoProduto(p, comEstoque);
  const atencao = new Set(atencaoDoProduto(p));
  return (
    <Link
      href={`/produtos/${p.id}`}
      className="-mx-2 my-1 flex min-h-18 items-center gap-3 rounded-controle px-2 py-3 transition-colors duration-150 hover:bg-superficie"
    >
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex flex-wrap items-baseline gap-x-3">
          <span className="text-lg font-bold break-words">{p.nome}</span>
          <span className="text-texto-suave">
            {p.preco_centavos === null ? "Sem preço guardado" : <Valor centavos={p.preco_centavos} className="text-texto" />}
          </span>
        </span>
        {variacoes && <span className="text-texto-suave break-words">{variacoes}</span>}
        {detalhes.length > 0 && (
          <span className="flex flex-wrap items-center gap-x-2 text-texto-suave">
            {detalhes.map((d, i) => (
              <span key={d} className="flex items-center gap-2">
                {atencao.has(d) ? (
                  <span className="inline-flex items-center gap-1.5 font-bold text-texto">
                    <IconeAlerta className="size-5 shrink-0 text-erro" />
                    {d}
                  </span>
                ) : (
                  d
                )}
                {i < detalhes.length - 1 && <span aria-hidden="true">·</span>}
              </span>
            ))}
          </span>
        )}
      </span>
      <IconeAvancar className="size-5 shrink-0 text-texto-suave" />
    </Link>
  );
}

function FormNovoProduto({ onFechar }: { onFechar: () => void }) {
  const router = useRouter();
  const { ocupado, erro, setErro, agir } = useAcao();
  const [nome, setNome] = useState("");
  const [preco, setPreco] = useState("");
  const [tamanho, setTamanho] = useState("");
  const [cor, setCor] = useState("");

  async function salvar(e: FormEvent) {
    e.preventDefault();
    if (!nome.trim()) return setErro("Escreva o nome do produto.");
    const centavos = preco.trim() ? lerValorEmCentavos(preco) : null;
    if (preco.trim() && !centavos) return setErro("Confira o preço. Exemplo: 49,90.");
    const ok = await agir(async () => {
      const { produto_id } = await adicionarProduto({ nome, preco_centavos: centavos, tamanho: tamanho.trim() || null, cor: cor.trim() || null });
      router.push(`/produtos/${produto_id}`);
      router.refresh();
    });
    if (ok) onFechar();
  }

  return (
    <form onSubmit={salvar} noValidate aria-labelledby="novo-titulo" className="flex flex-col gap-4 rounded-bloco border border-borda bg-superficie p-4 sm:p-6">
      <h2 id="novo-titulo" className="text-xl font-bold">
        Novo produto
      </h2>
      <Campo id="novo-nome" rotulo="Nome" value={nome} maxLength={60} autoFocus onChange={(e) => setNome(e.target.value)} />
      <Campo id="novo-preco" rotulo="Preço (se quiser)" inputMode="decimal" value={preco} onChange={(e) => setPreco(e.target.value)} />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Campo id="novo-tamanho" rotulo="Tamanho (se tiver)" value={tamanho} maxLength={20} onChange={(e) => setTamanho(e.target.value)} />
        <Campo id="novo-cor" rotulo="Cor (se tiver)" value={cor} maxLength={30} onChange={(e) => setCor(e.target.value)} />
      </div>
      <Erro texto={erro} />
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={BOTAO_AMBAR} disabled={ocupado} aria-busy={ocupado || undefined}>
          {ocupado ? "Salvando…" : "Salvar produto"}
        </button>
        <button type="button" className={`${BOTAO_CONTORNO} min-h-14`} onClick={onFechar}>
          Cancelar
        </button>
      </div>
    </form>
  );
}
