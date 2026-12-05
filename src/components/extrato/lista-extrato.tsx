"use client";

import Link from "next/link";
import { useState } from "react";
import { AvisoDesfazer, type Aviso } from "@/components/chat/aviso-desfazer";
import { LinhaComAcoes } from "@/components/chat/extrato-hoje";
import { FolhaAcoes } from "@/components/chat/folha-acoes";
import { IconeFiado } from "@/components/icones";
import { SeloAReceber } from "@/components/lancamento/linha";
import { Valor } from "@/components/valor";
import {
  buscarMaisExtrato,
  corrigirLancamento,
  desfazerLancamento,
  restaurarLancamento,
  textoDoErro,
} from "@/lib/chat/api";
import {
  agruparPorDia,
  ajustarTotais,
  dataCompleta,
  legendaDoIntervalo,
  passaNosFiltros,
  type PaginaExtrato,
  type Totais,
} from "@/lib/extrato/extrato";
import { temFiltro, type FiltrosExtrato } from "@/lib/extrato/filtros";
import type { Correcao } from "@/lib/lancamentos/acoes";
import type { LancamentoSalvo } from "@/lib/lancamentos/tipos";

const novoId = () => crypto.randomUUID();

/** Totais do período filtrado: entrou, saiu, saldo e, à parte, o fiado (fora do saldo). */
export function TotaisDoPeriodo({
  totais,
  de,
  ate,
}: {
  totais: Totais;
  de: string;
  ate: string;
}) {
  return (
    <section
      aria-labelledby="totais-titulo"
      className="rounded-apoio border border-borda bg-superficie px-4 py-4 sm:px-6"
    >
      <h2 id="totais-titulo" className="font-bold">
        {totais.quantidade === 1
          ? "1 anotação"
          : `${totais.quantidade} anotações`}{" "}
        <span className="font-normal text-texto-suave">
          {legendaDoIntervalo(de, ate)}
        </span>
      </h2>
      <dl className="mt-3 grid grid-cols-1 gap-x-6 gap-y-2 min-[420px]:grid-cols-2">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <dt className="text-texto-suave">Entrou</dt>
          <dd>
            <Valor
              centavos={totais.entrou}
              sinal="+"
              className="text-xl font-bold text-entrada"
            />
          </dd>
        </div>
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <dt className="text-texto-suave">Saiu</dt>
          <dd>
            <Valor
              centavos={totais.saiu}
              sinal="−"
              className="text-xl font-bold text-saida"
            />
          </dd>
        </div>
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 border-t border-borda pt-2 min-[420px]:col-span-2">
          <dt className="font-bold">Saldo do período</dt>
          <dd>
            <Valor
              centavos={totais.saldo}
              className={`text-xl font-bold ${totais.saldo < 0 ? "text-saida" : ""}`}
            />
          </dd>
        </div>
      </dl>
      {totais.fiado > 0 && (
        <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-dashed border-borda-forte pt-3">
          <IconeFiado className="size-5 text-fiado" />
          <span>Vendido fiado:</span>
          <Valor centavos={totais.fiado} className="font-bold text-fiado" />
          <SeloAReceber />
          <span className="block w-full text-texto-suave">
            Fora do saldo até a pessoa pagar.
          </span>
        </p>
      )}
    </section>
  );
}

/** Totais de um dia, no cabeçalho do dia (só o que tem valor). */
function TotaisDoDia({ totais }: { totais: Totais }) {
  const partes = [
    totais.entrou > 0 && (
      <Valor
        key="e"
        centavos={totais.entrou}
        sinal="+"
        className="font-bold text-entrada"
      />
    ),
    totais.saiu > 0 && (
      <Valor
        key="s"
        centavos={totais.saiu}
        sinal="−"
        className="font-bold text-saida"
      />
    ),
    totais.fiado > 0 && (
      <span key="f" className="whitespace-nowrap">
        <Valor centavos={totais.fiado} className="font-bold text-fiado" />{" "}
        <span className="text-fiado">fiado</span>
      </span>
    ),
  ].filter(Boolean);
  if (partes.length === 0) return null;
  return (
    <p className="flex flex-wrap items-baseline gap-x-3 text-base">{partes}</p>
  );
}

/**
 * Lista do Extrato completo, agrupada por dia (do mais novo para o mais
 * antigo), com as mesmas linhas e a mesma folha de ações do extrato de hoje.
 * "Carregar mais" busca os dias anteriores no servidor. Anular, restaurar e
 * corrigir mudam a linha aqui mesmo e acertam os totais, sem recarregar.
 */
export function ListaDoExtrato({
  filtros,
  query,
  inicial,
  onSaldo,
}: {
  filtros: FiltrosExtrato;
  /** Os filtros em query string (sem "?"), para o "Carregar mais". */
  query: string;
  inicial: PaginaExtrato;
  /** Novo "dinheiro no caixa" depois de uma ação. */
  onSaldo: (centavos: number) => void;
}) {
  const [lancamentos, setLancamentos] = useState<LancamentoSalvo[]>(() =>
    inicial.dias.flatMap((d) => d.lancamentos),
  );
  const [totais, setTotais] = useState(inicial.totais);
  const [proximo, setProximo] = useState(inicial.proximo);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [escolhido, setEscolhido] = useState<LancamentoSalvo | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [aviso, setAviso] = useState<Aviso | null>(null);

  const dias = agruparPorDia(lancamentos);

  async function carregarMais() {
    if (!proximo) return;
    setCarregando(true);
    setErro(null);
    try {
      const p = await buscarMaisExtrato(query, proximo);
      setLancamentos((atual) => [
        ...atual,
        ...p.dias.flatMap((d) => d.lancamentos),
      ]);
      setProximo(p.proximo);
    } catch (e) {
      setErro(textoDoErro(e));
    } finally {
      setCarregando(false);
    }
  }

  /** Troca linhas (pelo id) e põe as novas logo antes da primeira trocada. Acerta os totais. */
  function trocar(saem: LancamentoSalvo[], entram: LancamentoSalvo[]) {
    const ids = new Set(saem.map((l) => l.id));
    const validas = entram.filter(
      (l) => ids.has(l.id) || passaNosFiltros(l, filtros),
    );
    setLancamentos((atual) => {
      const i = atual.findIndex((l) => ids.has(l.id));
      const resto = atual.filter((l) => !ids.has(l.id));
      const pos = i === -1 ? resto.length : Math.min(i, resto.length);
      return [...resto.slice(0, pos), ...validas, ...resto.slice(pos)];
    });
    setTotais((t) => ajustarTotais(t, saem, validas));
  }

  async function anular(l: LancamentoSalvo) {
    const res = await desfazerLancamento(l.id);
    trocar([l], [res.lancamento]);
    onSaldo(res.resumo.saldoAcumulado);
    setAviso({
      id: novoId(),
      texto: ["Lançamento anulado.", ...(res.pecas ?? [])].join(" "),
      onDesfazer: () => void restaurar(res.lancamento, false),
    });
  }

  async function restaurar(l: LancamentoSalvo, comAviso = true) {
    setOcupado(l.id);
    try {
      const res = await restaurarLancamento(l.id);
      trocar([l], [res.lancamento]);
      onSaldo(res.resumo.saldoAcumulado);
      setAviso(
        comAviso
          ? {
              id: novoId(),
              texto: ["Lançamento restaurado. Voltou a contar no caixa.", ...(res.pecas ?? [])].join(" "),
            }
          : null,
      );
    } catch (e) {
      setAviso({ id: novoId(), texto: textoDoErro(e) });
    } finally {
      setOcupado(null);
    }
  }

  async function corrigir(l: LancamentoSalvo, correcao: Correcao) {
    const res = await corrigirLancamento(l.id, correcao);
    trocar([l], [res.criado, res.anulado]);
    onSaldo(res.resumo.saldoAcumulado);
    setAviso({
      id: novoId(),
      texto: "Lançamento corrigido.",
      onDesfazer: () => void desfazerCorrecao(res.anulado, res.criado),
    });
  }

  async function desfazerCorrecao(
    antigo: LancamentoSalvo,
    novo: LancamentoSalvo,
  ) {
    setOcupado(novo.id);
    try {
      const a = await desfazerLancamento(novo.id);
      const r = await restaurarLancamento(antigo.id);
      trocar([novo, antigo], [r.lancamento, a.lancamento]);
      onSaldo(r.resumo.saldoAcumulado);
    } catch (e) {
      setAviso({ id: novoId(), texto: textoDoErro(e) });
    } finally {
      setOcupado(null);
    }
  }

  return (
    <>
      <TotaisDoPeriodo totais={totais} de={filtros.de} ate={filtros.ate} />

      <section aria-labelledby="lista-titulo" className="flex flex-col">
        <h2 id="lista-titulo" className="sr-only">
          Movimentações, do dia mais novo para o mais antigo. Toque numa linha
          para anular ou corrigir.
        </h2>
        {dias.length === 0 && <ExtratoVazio filtrado={temFiltro(filtros)} />}
        {dias.map((d) => (
          <section
            key={d.data}
            aria-labelledby={`dia-${d.data}`}
            className="mt-6 first:mt-0"
          >
            <div className="flex flex-col gap-1 border-b-2 border-borda-forte pb-2 sm:flex-row sm:items-baseline sm:justify-between sm:gap-3">
              <h3 id={`dia-${d.data}`} className="text-lg font-bold">
                {dataCompleta(d.data)}
              </h3>
              <TotaisDoDia totais={d.totais} />
            </div>
            <ul className="divide-y divide-borda">
              {d.lancamentos.map((l) => (
                <LinhaComAcoes
                  key={l.id}
                  lancamento={l}
                  ocupado={ocupado}
                  onAbrir={setEscolhido}
                  onRestaurar={(x) => void restaurar(x)}
                />
              ))}
            </ul>
          </section>
        ))}

        {proximo && (
          <div
            className="mt-6 flex flex-col items-stretch gap-2 sm:items-start"
            data-sem-impressao
          >
            <button
              type="button"
              onClick={() => void carregarMais()}
              disabled={carregando}
              aria-busy={carregando || undefined}
              className="inline-flex min-h-14 items-center justify-center rounded-controle border border-borda-forte bg-superficie px-6 text-lg font-bold transition-[background-color,scale] duration-150 hover:bg-primaria-suave active:scale-[0.98] disabled:cursor-wait"
            >
              {carregando ? "Carregando…" : "Carregar mais"}
            </button>
            {erro && (
              <p role="alert" className="text-erro">
                {erro}
              </p>
            )}
          </div>
        )}
        {!proximo && dias.length > 0 && (
          <p className="mt-6 text-texto-suave">Isso é tudo neste período.</p>
        )}
      </section>

      {/* Aviso "Desfazer" logo acima da barra de abas (celular) ou do pé da tela. */}
      <div className="pointer-events-none fixed inset-x-0 bottom-[calc(var(--altura-abas)+0.5rem)] z-30 lg:bottom-6 lg:left-64">
        <div className="relative mx-auto max-w-[75rem]">
          <AvisoDesfazer aviso={aviso} onFechar={() => setAviso(null)} />
        </div>
      </div>

      <FolhaAcoes
        lancamento={escolhido}
        onFechar={() => setEscolhido(null)}
        onAnular={anular}
        onRestaurar={(l) => restaurar(l)}
        onCorrigir={corrigir}
      />
    </>
  );
}

/** Nada no período: com filtro, oferece limpar; sem filtro, convida a anotar. */
function ExtratoVazio({ filtrado }: { filtrado: boolean }) {
  return (
    <div className="flex flex-col items-start gap-3 rounded-bloco border border-dashed border-borda-forte px-5 py-8 sm:px-8">
      <p className="text-xl font-bold">
        {filtrado
          ? "Nada encontrado com esses filtros"
          : "Nada anotado neste período"}
      </p>
      <p className="max-w-prose text-texto-suave">
        {filtrado
          ? "Tente outro período, tire uma forma de pagamento ou procure com outra palavra."
          : "Quando você contar uma venda ou um gasto na Conversa, aparece aqui no dia certo."}
      </p>
      <Link
        href={filtrado ? "/extrato" : "/"}
        scroll={false}
        className="inline-flex min-h-12 items-center rounded-controle border border-borda-forte bg-superficie px-5 text-lg font-bold transition-colors duration-150 hover:bg-primaria-suave"
      >
        {filtrado ? "Limpar filtros" : "Ir para a Conversa"}
      </Link>
    </div>
  );
}
