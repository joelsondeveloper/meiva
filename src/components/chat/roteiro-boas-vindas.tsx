"use client";

import { useState, type ReactNode } from "react";
import { ConferirCnpj } from "@/components/mei/conferir-cnpj";
import { TextoComNumeros } from "@/components/texto-com-numeros";
import {
  ATALHOS_SEGMENTO,
  primeiroNome,
  RESPOSTAS_FIADO,
  RESPOSTAS_MEI,
  ROTEIRO,
  type EntradaBoasVindas,
  type RespostaFiado,
  type RespostaMei,
} from "@/lib/habilidades/boas-vindas";
import type { Visao } from "@/lib/habilidades/servico";
import type { Perfil } from "@/lib/habilidades/tipos";

/** Mesmo visual da conversa: a MEIva sem bolha, a pessoa com bolha. */
function DaMeiva({ children }: { children: ReactNode }) {
  return (
    <li className="mr-auto flex w-full max-w-[36rem] animate-entrar flex-col gap-1">
      <span className="sr-only">MEIva: </span>
      {children}
    </li>
  );
}

function DaPessoa({ children }: { children: ReactNode }) {
  return (
    <li className="ml-auto max-w-[85%] animate-entrar rounded-apoio rounded-br-md bg-primaria px-5 py-3 break-words text-sobre-primaria sm:max-w-[28rem]">
      <span className="sr-only">Você: </span>
      {children}
    </li>
  );
}

const RESPOSTA_RAPIDA =
  "flex min-h-12 items-center justify-center rounded-controle border border-borda-forte bg-superficie px-5 text-lg font-bold transition-[background-color,scale] duration-150 hover:bg-primaria-suave active:scale-[0.98] disabled:cursor-wait";

/**
 * Boas-vindas do primeiro acesso, dentro da Conversa. Mensagens fixas do app
 * (não são da IA), com botões grandes e o campo de baixo para escrever ou
 * falar nos passos de nome e "o que você vende". O que já foi respondido
 * continua na tela, como numa conversa.
 */
export type RespostaDoPassoMei = RespostaMei | { cnpj: string; ehMei: boolean };

export function RoteiroBoasVindas({
  perfil,
  fiadoLigado,
  respostaFiado,
  respostaMei,
  cnpjDoCampo,
  ocupado,
  erro,
  onResponder,
  onCnpjConfirmado,
  onExemplo,
}: {
  perfil: Perfil;
  fiadoLigado: boolean;
  /** O que a pessoa tocou no passo do fiado (só nesta aba; depois de recarregar, vale o fiadoLigado). */
  respostaFiado: RespostaFiado | null;
  /** O que a pessoa respondeu no passo do CNPJ (só nesta aba). */
  respostaMei: RespostaDoPassoMei | null;
  /** CNPJ escrito no campo de baixo no passo do CNPJ: abre a consulta já com ele. */
  cnpjDoCampo: string | null;
  ocupado: boolean;
  erro: string | null;
  onResponder: (entrada: EntradaBoasVindas) => void;
  onCnpjConfirmado: (visao: Visao, cnpj: string, ehMei: boolean) => void;
  onExemplo: (frase: string) => void;
}) {
  const passo = perfil.boas_vindas_passo;
  const nome = primeiroNome(perfil.nome);
  const rotuloFiado = RESPOSTAS_FIADO.find((r) => r.valor === respostaFiado)?.rotulo;
  const [informando, setInformando] = useState(false);
  const abrirCnpj = informando || cnpjDoCampo !== null;
  const rotuloMei =
    respostaMei === null
      ? null
      : typeof respostaMei === "object"
        ? respostaMei.cnpj
        : RESPOSTAS_MEI.find((r) => r.valor === respostaMei)?.rotulo;
  const textoMei =
    respostaMei === null
      ? null
      : typeof respostaMei === "object"
        ? respostaMei.ehMei
          ? "Pronto, guardei seu CNPJ e liguei o MEI em dia. O limite de faturamento aparece no Resumo e eu lembro do DAS aqui na conversa."
          : "Pronto, guardei seu CNPJ. Você pode ver ou apagar em Mais > Meu MEI."
        : respostaMei === "nao_tenho"
          ? ROTEIRO.meiNaoTem
          : ROTEIRO.meiDepois;

  return (
    <section aria-label="Boas-vindas" className="flex flex-col gap-4">
      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => onResponder({ acao: "pular" })}
          disabled={ocupado}
          className="flex min-h-12 items-center rounded-controle border border-borda px-4 text-texto-suave transition-colors duration-150 hover:bg-superficie hover:text-texto"
        >
          Pular
        </button>
      </div>

      <ol role="log" aria-live="polite" className="flex flex-col gap-5">
        <DaMeiva>
          {ROTEIRO.apresentacao.map((t) => (
            <p key={t} className="text-lg">
              {t}
            </p>
          ))}
          {passo === 1 && (
            <div className="mt-3">
              <button type="button" className={RESPOSTA_RAPIDA} disabled={ocupado} onClick={() => onResponder({ acao: "entendi" })}>
                Entendi
              </button>
            </div>
          )}
        </DaMeiva>
        {passo > 1 && <DaPessoa>Entendi</DaPessoa>}

        {passo >= 2 && (
          <DaMeiva>
            <p className="text-lg">{ROTEIRO.nome}</p>
            {passo === 2 && <p className="text-texto-suave">Escreva ou fale no campo aqui embaixo.</p>}
          </DaMeiva>
        )}
        {passo > 2 && perfil.nome && <DaPessoa>{perfil.nome}</DaPessoa>}

        {passo >= 3 && (
          <DaMeiva>
            <p className="text-lg">{ROTEIRO.segmento(nome)}</p>
            {passo === 3 && (
              <>
                <div className="mt-3 flex flex-wrap gap-2">
                  {ATALHOS_SEGMENTO.map((s) => (
                    <button
                      key={s}
                      type="button"
                      className={RESPOSTA_RAPIDA}
                      disabled={ocupado}
                      onClick={() => onResponder({ acao: "segmento", segmento: s })}
                    >
                      {s}
                    </button>
                  ))}
                </div>
                <p className="mt-1 text-texto-suave">Ou escreva no campo aqui embaixo.</p>
              </>
            )}
          </DaMeiva>
        )}
        {passo > 3 && perfil.segmento && <DaPessoa>{perfil.segmento}</DaPessoa>}

        {passo >= 4 && (
          <DaMeiva>
            <p className="text-lg">{ROTEIRO.fiado}</p>
            {passo === 4 && (
              <div className="mt-3 flex flex-wrap gap-2">
                {RESPOSTAS_FIADO.map((r) => (
                  <button
                    key={r.valor}
                    type="button"
                    className={RESPOSTA_RAPIDA}
                    disabled={ocupado}
                    onClick={() => onResponder({ acao: "fiado", resposta: r.valor })}
                  >
                    {r.rotulo}
                  </button>
                ))}
              </div>
            )}
          </DaMeiva>
        )}
        {passo > 4 && rotuloFiado && <DaPessoa>{rotuloFiado}</DaPessoa>}

        {passo >= 5 && (
          <DaMeiva>
            {fiadoLigado ? (
              <p className="text-lg">
                {ROTEIRO.fiadoLigado} {ROTEIRO.fiadoLigadoAba}
              </p>
            ) : (
              <p className="text-lg">{ROTEIRO.fiadoDesligado}</p>
            )}
            <p className="mt-3 text-lg">{ROTEIRO.mei}</p>
            {passo === 5 && !abrirCnpj && (
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" className={RESPOSTA_RAPIDA} disabled={ocupado} onClick={() => setInformando(true)}>
                  Informar CNPJ
                </button>
                {RESPOSTAS_MEI.map((r) => (
                  <button
                    key={r.valor}
                    type="button"
                    className={RESPOSTA_RAPIDA}
                    disabled={ocupado}
                    onClick={() => onResponder({ acao: "mei", resposta: r.valor })}
                  >
                    {r.rotulo}
                  </button>
                ))}
              </div>
            )}
            {passo === 5 && abrirCnpj && (
              <div className="mt-3">
                <ConferirCnpj
                  key={cnpjDoCampo ?? "botao"}
                  cnpjInicial={cnpjDoCampo ?? undefined}
                  onConfirmado={(v, emp) => onCnpjConfirmado(v, emp.cnpjFormatado, emp.meiOptante === true)}
                  onDepois={() => onResponder({ acao: "mei", resposta: "depois" })}
                />
              </div>
            )}
          </DaMeiva>
        )}
        {passo > 5 && rotuloMei && <DaPessoa>{rotuloMei}</DaPessoa>}

        {passo >= 6 && (
          <DaMeiva>
            {textoMei && <p className="text-lg">{textoMei}</p>}
            <p className={textoMei ? "mt-3 text-lg" : "text-lg"}>{ROTEIRO.teste}</p>
            <div className="mt-2 sm:max-w-md">
              <button
                type="button"
                onClick={() => onExemplo(ROTEIRO.exemploTeste)}
                className="flex min-h-12 w-full items-center rounded-controle border border-borda-forte bg-superficie px-4 py-2 text-left transition-[background-color,scale] duration-150 hover:bg-primaria-suave active:scale-[0.98]"
              >
                <span>
                  Exemplo: “<TextoComNumeros>{ROTEIRO.exemploTeste}</TextoComNumeros>”
                </span>
              </button>
            </div>
          </DaMeiva>
        )}
      </ol>

      {erro && (
        <p role="alert" className="rounded-apoio border border-erro bg-erro-suave px-4 py-3">
          {erro}
        </p>
      )}
    </section>
  );
}
