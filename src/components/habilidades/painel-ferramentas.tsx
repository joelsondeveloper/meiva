"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { BotaoSair } from "@/components/auth/botao-sair";
import { SeusDados } from "@/components/conta/seus-dados";
import { LinkTexto } from "@/components/entrada/link-texto";
import { IconeAvancar, IconeMarco } from "@/components/icones";
import { SecaoInstalar } from "@/components/instalar/secao-instalar";
import { PAGINA_PRIVACIDADE, PAGINA_TERMOS } from "@/lib/auth/rotas";
import { salvarPreferencias, textoDoErro } from "@/lib/chat/api";
import { marcosFeitos } from "@/lib/habilidades/marcos";
import type { Visao } from "@/lib/habilidades/servico";
import { IDS_MARCOS } from "@/lib/habilidades/tipos";
import { Atalhos } from "./atalhos";
import { BOTAO_CONTORNO, BotaoLigarDesligar, EstadoLigada } from "./botao-ligar";

/**
 * Conteúdo do menu "Mais": as funções prontas com Ligar/Desligar, o
 * interruptor "Sugestões da MEIva", "Ver meus marcos", "Colocar na tela
 * inicial", "Sair" e, no fim,
 * "Seus dados" (começar do zero e apagar a conta).
 */
export function PainelFerramentas({ inicial }: { inicial: Visao }) {
  const router = useRouter();
  const [visao, setVisao] = useState(inicial);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  function mudou(nova: Visao) {
    setVisao(nova);
    // Atualiza as abas (a barra é desenhada no servidor).
    router.refresh();
  }

  async function preferir(p: { sugestoes?: boolean; marcosEscondidos?: boolean }, depois?: () => void) {
    setSalvando(true);
    setErro(null);
    try {
      setVisao(await salvarPreferencias(p));
      depois?.();
    } catch (e) {
      setErro(textoDoErro(e));
    } finally {
      setSalvando(false);
    }
  }

  const sugestoes = visao.perfil.sugestoes_ligadas;
  const feitos = marcosFeitos(visao.perfil.marcos);

  return (
    <div className="flex max-w-3xl flex-col gap-10">
      <Atalhos visao={visao} />
      <section aria-labelledby="funcoes-titulo">
        <h2 id="funcoes-titulo" className="text-xl font-bold">
          Funções
        </h2>
        <p className="mt-1 text-texto-suave">Ligue só o que você usa. Desligar só esconde: nada é apagado.</p>
        {visao.legado && (
          <p className="mt-3 rounded-apoio border border-borda bg-superficie px-4 py-3">
            Por enquanto todas as funções ficam ligadas. Logo dá para escolher aqui.
          </p>
        )}
        <ul className="mt-4 divide-y divide-borda border-y border-borda">
          {visao.habilidades.map((h) => (
            <li key={h.id} className="flex flex-col gap-3 py-5 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
              <div className="min-w-0">
                <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span className="text-xl font-bold">{h.nome}</span>
                  <EstadoLigada ligada={h.ligada} />
                </p>
                <p className="mt-1 max-w-prose text-texto-suave">{h.frase}</p>
                {h.precisa && <p className="mt-1 text-texto-suave">Só funciona junto: {h.precisa}.</p>}
                {h.ligada && <p className="mt-1 text-texto-suave">Aparece {h.ondeAparece}.</p>}
                {/* Meu MEI abre sempre (ver e apagar o CNPJ); Contas do mês só ligada. */}
                {(h.id === "mei" || (h.id === "contas" && h.ligada)) && (
                  <Link
                    href={h.id === "mei" ? "/mei" : "/contas"}
                    className="-ml-2 mt-1 inline-flex min-h-12 items-center gap-1 rounded-controle px-2 font-bold text-primaria underline underline-offset-4 transition-colors duration-150 hover:bg-primaria-suave"
                  >
                    {h.id === "mei" ? "Meu MEI" : "Abrir Contas do mês"}
                    <IconeAvancar className="size-5" />
                  </Link>
                )}
              </div>
              {!visao.legado && (
                <div className="shrink-0 sm:min-w-44 [&_button]:w-full">
                  <BotaoLigarDesligar id={h.id} ligada={h.ligada} desligaJunto={h.desligaJunto} onMudou={mudou} />
                </div>
              )}
            </li>
          ))}
        </ul>
      </section>

      {!visao.legado && (
        <section aria-labelledby="sugestoes-titulo">
          <h2 id="sugestoes-titulo" className="text-xl font-bold">
            Sugestões da MEIva
          </h2>
          <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
            <p id="sugestoes-texto" className="max-w-prose text-texto-suave">
              Quando perceber que uma função pode ajudar, a MEIva pergunta se você quer. Ela nunca liga nada sozinha.
            </p>
            <button
              type="button"
              role="switch"
              aria-checked={sugestoes}
              aria-describedby="sugestoes-texto"
              aria-busy={salvando || undefined}
              disabled={salvando}
              onClick={() => void preferir({ sugestoes: !sugestoes })}
              className="flex min-h-12 shrink-0 items-center gap-3 self-start rounded-controle px-2 text-lg transition-colors duration-150 hover:bg-fundo disabled:cursor-wait sm:self-auto"
            >
              <span
                aria-hidden="true"
                className={`relative h-8 w-14 rounded-full border-2 transition-colors duration-150 ${
                  sugestoes ? "border-primaria bg-primaria" : "border-borda-forte bg-fundo"
                }`}
              >
                <span
                  className={`absolute top-0.5 size-6 rounded-full transition-[left] duration-150 ${
                    sugestoes ? "left-[1.625rem] bg-sobre-primaria" : "left-0.5 bg-borda-forte"
                  }`}
                />
              </span>
              <span className={sugestoes ? "font-bold" : ""}>{sugestoes ? "Ligadas" : "Desligadas"}</span>
              <span className="sr-only">Sugestões da MEIva</span>
            </button>
          </div>
        </section>
      )}

      {!visao.legado && (
        <section aria-labelledby="marcos-titulo">
          <h2 id="marcos-titulo" className="text-xl font-bold">
            Seus primeiros passos
          </h2>
          <p className="mt-1 text-texto-suave">
            {feitos} de {IDS_MARCOS.length} feitos. Eles aparecem no topo da Conversa.
          </p>
          <button
            type="button"
            className={`${BOTAO_CONTORNO} mt-3`}
            disabled={salvando}
            onClick={() => void preferir({ marcosEscondidos: false }, () => router.push("/conversa"))}
          >
            <IconeMarco className="size-5" />
            Ver meus marcos
          </button>
        </section>
      )}

      <SecaoInstalar />

      {erro && (
        <p role="alert" className="text-erro">
          {erro}
        </p>
      )}

      <section aria-labelledby="conta-titulo" className="border-t border-borda pt-6">
        <h2 id="conta-titulo" className="sr-only">
          Sua conta
        </h2>
        <BotaoSair className="-ml-3 text-lg" />
      </section>

      <SeusDados />

      <nav aria-label="Textos legais" className="flex flex-wrap gap-x-5">
        <LinkTexto href={`${PAGINA_TERMOS}?de=mais`}>Termos de uso</LinkTexto>
        <LinkTexto href={`${PAGINA_PRIVACIDADE}?de=mais`}>Política de Privacidade</LinkTexto>
      </nav>
    </div>
  );
}
