"use client";

import Link from "next/link";
import { useState } from "react";
import { BOTAO_CHEIO, BOTAO_CONTORNO, BotaoLigarDesligar, EstadoLigada } from "@/components/habilidades/botao-ligar";
import { IconeAvancar, IconeCerto, IconeCirculo, IconeExtrato, IconeMarco } from "@/components/icones";
import { ehLinkDoCartao, LINK_SEUS_DADOS } from "@/lib/habilidades/cartao";
import { dependentesDe } from "@/lib/habilidades/catalogo";
import type { Cartao } from "@/lib/habilidades/cartao";
import { marcosCompletos, marcosFeitos, PARABENS_MARCOS, TEXTO_MARCO } from "@/lib/habilidades/marcos";
import type { Visao } from "@/lib/habilidades/servico";
import { IDS_MARCOS, type Marcos } from "@/lib/habilidades/tipos";

/**
 * Cartão de sugestão: a frase vem do agente (texto acima do cartão); aqui
 * ficam o nome da função, o que ela faz e os dois botões. Nunca liga
 * sozinho. Depois da resposta, os botões dão lugar ao que foi escolhido.
 */
export function CartaoSugestao({
  cartao,
  onResponder,
}: {
  cartao: Extract<Cartao, { tipo: "sugestao" }>;
  onResponder: (aceitou: boolean) => Promise<void>;
}) {
  const [ocupado, setOcupado] = useState<"sim" | "nao" | null>(null);

  async function responder(aceitou: boolean) {
    setOcupado(aceitou ? "sim" : "nao");
    try {
      await onResponder(aceitou);
    } finally {
      setOcupado(null);
    }
  }

  return (
    <section
      aria-label={`Sugestão: ${cartao.nome}`}
      className="flex flex-col gap-3 rounded-apoio border border-borda bg-superficie px-4 py-4 sm:px-5"
    >
      <div>
        <p className="text-lg font-bold">{cartao.nome}</p>
        <p className="text-texto-suave">{cartao.frase}</p>
      </div>
      {cartao.resposta === null ? (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={BOTAO_CHEIO}
            disabled={ocupado !== null}
            aria-busy={ocupado === "sim" || undefined}
            onClick={() => void responder(true)}
          >
            {ocupado === "sim" ? "Ligando…" : "Sim, quero"}
          </button>
          <button
            type="button"
            className={BOTAO_CONTORNO}
            disabled={ocupado !== null}
            aria-busy={ocupado === "nao" || undefined}
            onClick={() => void responder(false)}
          >
            Agora não
          </button>
        </div>
      ) : (
        <p className="flex items-center gap-2 text-texto-suave">
          {cartao.resposta === "aceitou" ? (
            <>
              <IconeCerto className="size-5 text-primaria" />
              Você ligou {cartao.nome}.
            </>
          ) : (
            <>Você respondeu: agora não.</>
          )}
        </p>
      )}
    </section>
  );
}

/** "O que mais você faz?": todas as funções prontas, com Ligar/Desligar. Não é sugestão. */
export function CartaoHabilidades({
  cartao,
  onMudou,
}: {
  cartao: Extract<Cartao, { tipo: "habilidades" }>;
  onMudou: (visao: Visao) => void;
}) {
  return (
    <section aria-label="Funções da MEIva" className="rounded-apoio border border-borda bg-superficie px-4 sm:px-5">
      <ul className="divide-y divide-borda">
        {cartao.itens.map((i) => (
          <li key={i.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="flex flex-wrap items-baseline gap-x-3">
                <span className="text-lg font-bold">{i.nome}</span>
                <EstadoLigada ligada={i.ligada} />
              </p>
              <p className="text-texto-suave">{i.frase}</p>
              {i.precisa && <p className="text-texto-suave">Só funciona junto: {i.precisa}.</p>}
            </div>
            <div className="shrink-0 [&_button]:w-full sm:[&_button]:w-auto">
              <BotaoLigarDesligar
                id={i.id}
                ligada={i.ligada}
                desligaJunto={dependentesDe(i.id)
                  .filter((d) => cartao.itens.some((x) => x.id === d.id && x.ligada))
                  .map((d) => d.nome)}
                onMudou={onMudou}
              />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Marcos de uso, no topo da Conversa: três primeiros passos que se marcam
 * sozinhos. Discreto, com "1 de 3" e botão para esconder (reabre no menu
 * Mais). Ao completar, uma frase simples: sem confete, pontos ou medalhas.
 */
export function CartaoMarcos({
  marcos,
  onEsconder,
}: {
  marcos: Marcos;
  onEsconder: () => void;
}) {
  const feitos = marcosFeitos(marcos);
  const completos = marcosCompletos(marcos);
  return (
    <section
      aria-labelledby="marcos-cartao-titulo"
      className="mb-5 rounded-apoio border border-borda bg-superficie px-4 py-3 sm:px-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <h2 id="marcos-cartao-titulo" className="flex items-center gap-2 font-bold">
          <IconeMarco className="size-5 text-primaria" />
          Primeiros passos
        </h2>
        <p className="text-texto-suave">
          {feitos} de {IDS_MARCOS.length}
        </p>
      </div>
      {completos ? (
        <p className="mt-2" role="status">
          {PARABENS_MARCOS}
        </p>
      ) : (
        <ul className="mt-2 flex flex-col gap-1">
          {IDS_MARCOS.map((id) => {
            const feito = Boolean(marcos[id]);
            return (
              <li key={id} className={`flex items-start gap-2 ${feito ? "text-texto-suave" : ""}`}>
                {feito ? (
                  <IconeCerto className="mt-0.5 size-5 text-primaria" />
                ) : (
                  <IconeCirculo className="mt-0.5 size-5 text-texto-suave" />
                )}
                <span>
                  {TEXTO_MARCO[id]}
                  <span className="sr-only">{feito ? ": feito" : ": falta"}</span>
                </span>
              </li>
            );
          })}
        </ul>
      )}
      <button
        type="button"
        onClick={onEsconder}
        className="-ml-2 mt-1 flex min-h-12 items-center rounded-controle px-2 text-texto-suave underline-offset-4 hover:text-texto hover:underline"
      >
        {completos ? "Fechar" : "Esconder"}
      </button>
    </section>
  );
}

/** Botão para o Extrato já filtrado ou para "Seus dados" (só links internos). */
export function CartaoLink({ cartao }: { cartao: Extract<Cartao, { tipo: "link" }> }) {
  if (!ehLinkDoCartao(cartao.href)) return null;
  return (
    <Link
      href={cartao.href}
      className="inline-flex min-h-12 items-center gap-2 self-start rounded-controle border border-borda-forte bg-superficie px-4 text-lg font-bold transition-[background-color,scale] duration-150 hover:bg-primaria-suave active:scale-[0.98]"
    >
      {cartao.href !== LINK_SEUS_DADOS && <IconeExtrato className="size-5 text-primaria" />}
      {cartao.rotulo}
      <IconeAvancar className="size-5" />
    </Link>
  );
}
