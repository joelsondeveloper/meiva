"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { BOTAO_CHEIO, BOTAO_CONTORNO } from "@/components/habilidades/botao-ligar";
import { Valor } from "@/components/valor";
import { adicionarPeca, ajustarPeca, informarContagemDaPeca, salvarPeca, salvarProduto } from "@/lib/estoque/cliente";
import { pecaAcabando, pecasVisiveis } from "@/lib/estoque/consultas";
import { rotuloVariacao } from "@/lib/estoque/normalizacao";
import { ROTULO_MOVIMENTO } from "@/lib/estoque/textos";
import type { Movimento, Peca, ProdutoComPecas } from "@/lib/estoque/tipos";
import { centavosParaCampo, lerValorEmCentavos } from "@/lib/formatacao";
import { BOTAO_AMBAR, Campo, Erro, quantas, Selo, useAcao } from "./comum";
import { ConviteEstoque } from "./lista-produtos";

const quando = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "America/Sao_Paulo",
});

export type MovimentoNaTela = Movimento & { venda: string | null };

const nomeDaPeca = (p: Pick<Peca, "tamanho" | "cor">) => rotuloVariacao(p.tamanho, p.cor) || "Sem tamanho ou cor";

export function DetalheProduto({
  produto,
  movimentos,
  comEstoque,
}: {
  produto: ProdutoComPecas;
  movimentos: MovimentoNaTela[];
  comEstoque: boolean;
}) {
  const pecas = pecasVisiveis(produto);
  const porId = new Map(produto.pecas.map((p) => [p.id, p]));

  return (
    <div className="flex max-w-3xl flex-col gap-10">
      {produto.arquivado_em && (
        <p className="rounded-apoio border border-borda-forte bg-superficie px-4 py-3 font-bold">
          Este produto está arquivado. Ele não aparece na lista, mas nada foi apagado.
        </p>
      )}

      <FormProduto key={`${produto.nome}-${produto.preco_centavos}-${produto.custo_centavos}`} produto={produto} />

      <section aria-labelledby="pecas-titulo" className="flex flex-col gap-4">
        <h2 id="pecas-titulo" className="text-xl font-bold">
          {comEstoque ? "Quantas peças você tem" : "Tamanhos e cores"}
        </h2>
        {pecas.length === 0 && <p className="text-texto-suave">Nenhum tamanho ou cor ainda.</p>}
        <ul className="flex flex-col gap-3">
          {pecas.map((p) => (
            <li key={p.id}>
              <CartaoPeca peca={p} comEstoque={comEstoque} />
            </li>
          ))}
        </ul>
        <FormNovaPeca produtoId={produto.id} />
      </section>

      {!comEstoque && <ConviteEstoque />}

      {comEstoque && (
        <section aria-labelledby="historico-titulo">
          <h2 id="historico-titulo" className="text-xl font-bold">
            Histórico
          </h2>
          {movimentos.length === 0 ? (
            <p className="mt-2 text-texto-suave">Nada ainda. Vendas, chegadas e acertos aparecem aqui.</p>
          ) : (
            <ul className="mt-3 divide-y divide-borda border-y border-borda">
              {movimentos.map((m) => {
                const peca = porId.get(m.peca_id);
                return (
                  <li key={m.id} className="flex items-start justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <p className="font-bold">{ROTULO_MOVIMENTO[m.tipo]}</p>
                      <p className="break-words text-texto-suave">
                        <time dateTime={m.criado_em} className="numero">
                          {quando.format(new Date(m.criado_em))}
                        </time>
                        {peca && (peca.tamanho || peca.cor) ? ` · ${nomeDaPeca(peca)}` : ""}
                      </p>
                      {m.venda && <p className="break-words text-texto-suave">{m.venda}</p>}
                      {!m.contado && <p className="text-texto-suave">Não mudou a contagem.</p>}
                    </div>
                    <p className="numero shrink-0 text-lg font-bold">
                      <span aria-hidden="true">{m.quantidade > 0 ? `+${m.quantidade}` : m.quantidade < 0 ? `−${-m.quantidade}` : "0"}</span>
                      <span className="sr-only">
                        {m.quantidade >= 0 ? "somou " : "tirou "}
                        {quantas(Math.abs(m.quantidade))}
                      </span>
                    </p>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      <Arquivar produto={produto} />
    </div>
  );
}

/** Nome, preço e custo. */
function FormProduto({ produto }: { produto: ProdutoComPecas }) {
  const router = useRouter();
  const { ocupado, erro, setErro, agir } = useAcao();
  const [nome, setNome] = useState(produto.nome);
  const [preco, setPreco] = useState(produto.preco_centavos ? centavosParaCampo(produto.preco_centavos) : "");
  const [custo, setCusto] = useState(produto.custo_centavos ? centavosParaCampo(produto.custo_centavos) : "");
  const [salvo, setSalvo] = useState(false);

  async function salvar(e: FormEvent) {
    e.preventDefault();
    setSalvo(false);
    if (!nome.trim()) return setErro("Escreva o nome do produto.");
    const ler = (t: string) => (t.trim() ? lerValorEmCentavos(t) : null);
    if ((preco.trim() && !ler(preco)) || (custo.trim() && !ler(custo))) return setErro("Confira o valor. Exemplo: 49,90.");
    const ok = await agir(() =>
      salvarProduto(produto.id, {
        ...(nome.trim() !== produto.nome ? { nome: nome.trim() } : {}),
        preco_centavos: ler(preco),
        custo_centavos: ler(custo),
      }),
    );
    if (ok) {
      setSalvo(true);
      router.refresh();
    }
  }

  return (
    <form onSubmit={salvar} noValidate className="flex flex-col gap-4 rounded-bloco border border-borda bg-superficie p-4 sm:p-6">
      <Campo id="nome" rotulo="Nome" value={nome} maxLength={60} onChange={(e) => setNome(e.target.value)} />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Campo id="preco" rotulo="Preço de venda" inputMode="decimal" value={preco} onChange={(e) => setPreco(e.target.value)} />
        <Campo id="custo" rotulo="Quanto custou (se quiser)" dica="Só você vê." inputMode="decimal" value={custo} onChange={(e) => setCusto(e.target.value)} />
      </div>
      <Erro texto={erro} />
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className={BOTAO_AMBAR} disabled={ocupado} aria-busy={ocupado || undefined}>
          {ocupado ? "Salvando…" : "Salvar"}
        </button>
        <p role="status" className="text-texto-suave">
          {salvo ? "Salvo." : ""}
        </p>
      </div>
    </form>
  );
}

function CartaoPeca({ peca: p, comEstoque }: { peca: Peca; comEstoque: boolean }) {
  const router = useRouter();
  const { ocupado, erro, setErro, agir } = useAcao();
  const [aberto, setAberto] = useState<"contar" | "minimo" | null>(null);
  const [valor, setValor] = useState("");
  const nome = nomeDaPeca(p);

  async function fazer(acao: () => Promise<unknown>) {
    if (await agir(acao)) {
      setAberto(null);
      router.refresh();
    }
  }

  function salvar(e: FormEvent) {
    e.preventDefault();
    const t = valor.trim();
    if (aberto === "minimo" && !t) return void fazer(() => salvarPeca(p.id, { estoque_minimo: null }));
    if (!/^\d{1,4}$/.test(t)) return setErro("Escreva só o número de peças.");
    const n = Number(t);
    void fazer(() => (aberto === "contar" ? informarContagemDaPeca(p.id, n) : salvarPeca(p.id, { estoque_minimo: n })));
  }

  const abrir = (qual: "contar" | "minimo") => {
    setErro(null);
    setValor(qual === "minimo" && p.estoque_minimo !== null ? String(p.estoque_minimo) : "");
    setAberto(qual);
  };

  const grande = `${BOTAO_CONTORNO} size-14 px-0 text-2xl disabled:cursor-not-allowed disabled:opacity-50`;

  return (
    <article aria-label={nome} className="flex flex-col gap-3 rounded-apoio border border-borda bg-superficie px-4 py-4 sm:px-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h3 className="text-lg font-bold break-words">{nome}</h3>
        {p.preco_centavos !== null && <Valor centavos={p.preco_centavos} className="text-texto-suave" />}
      </div>

      {comEstoque && (
        <>
          {(p.conferir || pecaAcabando(p)) && (
            <p className="flex flex-wrap gap-2">
              {p.conferir && <Selo>Conferir contagem</Selo>}
              {pecaAcabando(p) && <Selo>Acabando</Selo>}
            </p>
          )}
          {p.contagem === null ? (
            <p className="text-texto-suave">Ainda não conto essa peça. Toque em “Contei agora” para começar.</p>
          ) : (
            <div className="flex items-center gap-4">
              <button
                type="button"
                className={grande}
                aria-label={`Tirar 1 de ${nome}`}
                disabled={ocupado || p.contagem <= 0}
                onClick={() => void fazer(() => ajustarPeca(p.id, -1))}
              >
                −
              </button>
              <p role="status" className="min-w-16 text-center">
                <span className="numero block text-3xl font-bold">{p.contagem}</span>
                <span className="sr-only"> peças de {nome}</span>
              </p>
              <button
                type="button"
                className={grande}
                aria-label={`Somar 1 em ${nome}`}
                disabled={ocupado}
                onClick={() => void fazer(() => ajustarPeca(p.id, 1))}
              >
                +
              </button>
            </div>
          )}
          {p.estoque_minimo !== null && <p className="text-texto-suave">Aviso quando tiver {p.estoque_minimo} ou menos.</p>}
          {aberto ? (
            <form onSubmit={salvar} noValidate className="flex flex-col gap-3">
              <Campo
                id={`${aberto}-${p.id}`}
                rotulo={aberto === "contar" ? "Quantas você contou?" : "Avisar quando tiver quantas ou menos?"}
                dica={aberto === "minimo" ? "Deixe vazio para não avisar." : undefined}
                inputMode="numeric"
                autoFocus
                value={valor}
                onChange={(e) => setValor(e.target.value)}
              />
              <div className="flex flex-wrap gap-2">
                <button type="submit" className={BOTAO_CHEIO} disabled={ocupado} aria-busy={ocupado || undefined}>
                  {ocupado ? "Salvando…" : "Salvar"}
                </button>
                <button type="button" className={BOTAO_CONTORNO} onClick={() => setAberto(null)}>
                  Cancelar
                </button>
              </div>
            </form>
          ) : (
            <div className="flex flex-wrap gap-2">
              <button type="button" className={p.conferir ? BOTAO_CHEIO : BOTAO_CONTORNO} onClick={() => abrir("contar")}>
                Contei agora
              </button>
              <button type="button" className={BOTAO_CONTORNO} onClick={() => abrir("minimo")}>
                {p.estoque_minimo === null ? "Definir mínimo" : "Mudar mínimo"}
              </button>
            </div>
          )}
        </>
      )}
      <Erro texto={erro} />
    </article>
  );
}

function FormNovaPeca({ produtoId }: { produtoId: string }) {
  const router = useRouter();
  const { ocupado, erro, agir } = useAcao();
  const [aberto, setAberto] = useState(false);
  const [tamanho, setTamanho] = useState("");
  const [cor, setCor] = useState("");

  async function salvar(e: FormEvent) {
    e.preventDefault();
    if (await agir(() => adicionarPeca(produtoId, { tamanho: tamanho.trim() || null, cor: cor.trim() || null }))) {
      setTamanho("");
      setCor("");
      setAberto(false);
      router.refresh();
    }
  }

  if (!aberto) {
    return (
      <button type="button" className={`${BOTAO_CONTORNO} self-start`} onClick={() => setAberto(true)}>
        Adicionar tamanho ou cor
      </button>
    );
  }
  return (
    <form onSubmit={salvar} noValidate className="flex flex-col gap-3 rounded-apoio border border-borda px-4 py-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Campo id="peca-tamanho" rotulo="Tamanho" value={tamanho} maxLength={20} autoFocus onChange={(e) => setTamanho(e.target.value)} />
        <Campo id="peca-cor" rotulo="Cor" value={cor} maxLength={30} onChange={(e) => setCor(e.target.value)} />
      </div>
      <Erro texto={erro} />
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={BOTAO_CHEIO} disabled={ocupado}>
          {ocupado ? "Salvando…" : "Adicionar"}
        </button>
        <button type="button" className={BOTAO_CONTORNO} onClick={() => setAberto(false)}>
          Cancelar
        </button>
      </div>
    </form>
  );
}

/** Arquivar (com confirmação) ou trazer de volta. Nada é apagado. */
function Arquivar({ produto }: { produto: ProdutoComPecas }) {
  const router = useRouter();
  const { ocupado, erro, agir } = useAcao();
  const [confirmando, setConfirmando] = useState(false);

  async function mudar(arquivado: boolean) {
    if (await agir(() => salvarProduto(produto.id, { arquivado }))) {
      setConfirmando(false);
      router.refresh();
    }
  }

  return (
    <section aria-label="Arquivar" className="flex flex-col items-start gap-3 border-t border-borda pt-6">
      {produto.arquivado_em ? (
        <button type="button" className={BOTAO_CHEIO} disabled={ocupado} onClick={() => void mudar(false)}>
          Trazer de volta
        </button>
      ) : confirmando ? (
        <div role="group" aria-label={`Arquivar ${produto.nome}`} className="flex flex-col gap-3">
          <p className="font-bold">Vou tirar {produto.nome} da lista. O histórico fica guardado e você pode trazer de volta.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={BOTAO_CHEIO} disabled={ocupado} autoFocus onClick={() => void mudar(true)}>
              {ocupado ? "Arquivando…" : "Sim, arquivar"}
            </button>
            <button type="button" className={BOTAO_CONTORNO} onClick={() => setConfirmando(false)}>
              Cancelar
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className={BOTAO_CONTORNO} onClick={() => setConfirmando(true)}>
          Arquivar produto
        </button>
      )}
      <Erro texto={erro} />
    </section>
  );
}
