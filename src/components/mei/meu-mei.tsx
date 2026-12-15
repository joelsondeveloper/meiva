"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { BotaoLigarDesligar, BOTAO_CHEIO, BOTAO_CONTORNO, EstadoLigada } from "@/components/habilidades/botao-ligar";
import { textoDoErro } from "@/lib/chat/api";
import { ATIVIDADES, rotuloDaAtividade, type AtividadeTipo } from "@/lib/mei/cnae";
import { apagarCnpjApi, definirAtividadeApi } from "@/lib/mei/cliente";
import { ConferirCnpj, TEXTO_NAO_EH_MEI } from "./conferir-cnpj";

const dataBR = (iso: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "não informada");

export function MeuMei({
  cnpj,
  meiOptante,
  meiDesde,
  dataAbertura,
  atividade,
  conferidoEm,
  ligado,
}: {
  cnpj: string | null;
  meiOptante: boolean | null;
  meiDesde: string | null;
  dataAbertura: string | null;
  atividade: AtividadeTipo | null;
  conferidoEm: string | null;
  ligado: boolean;
}) {
  const router = useRouter();
  const [trocando, setTrocando] = useState(false);
  const [apagando, setApagando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  async function agir(f: () => Promise<unknown>, texto: string) {
    setOcupado(true);
    setErro(null);
    try {
      await f();
      setAviso(texto);
      setApagando(false);
      router.refresh();
    } catch (e) {
      setErro(textoDoErro(e));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div className="flex max-w-2xl flex-col gap-8">
      {aviso && (
        <p role="status" className="rounded-apoio border border-borda-forte bg-superficie px-4 py-3">
          {aviso}
        </p>
      )}

      <section aria-labelledby="cnpj-titulo" className="flex flex-col gap-3">
        <h2 id="cnpj-titulo" className="text-xl font-bold">
          CNPJ
        </h2>
        {cnpj && !trocando ? (
          <>
            <dl className="grid gap-x-4 gap-y-1 break-words sm:grid-cols-[auto_1fr]">
              <dt className="text-texto-suave">CNPJ</dt>
              <dd className="font-bold">{cnpj}</dd>
              <dt className="text-texto-suave">É MEI?</dt>
              <dd className="font-bold">
                {meiOptante === true ? `Sim${meiDesde ? `, desde ${dataBR(meiDesde)}` : ""}` : meiOptante === false ? "Não" : "Não informado"}
              </dd>
              <dt className="text-texto-suave">Aberto em</dt>
              <dd>{dataBR(dataAbertura)}</dd>
              <dt className="text-texto-suave">Conferido em</dt>
              <dd>{dataBR(conferidoEm)}</dd>
            </dl>
            {meiOptante === false && <p className="rounded-apoio bg-fundo px-4 py-3">{TEXTO_NAO_EH_MEI}</p>}
            <p className="text-texto-suave">
              Guardo só isto: o CNPJ, se é MEI e desde quando, a data de abertura e o tipo de atividade. Endereço, sócios, telefone e e-mail
              não são guardados.
            </p>
            {apagando ? (
              <div role="group" aria-label="Apagar CNPJ" className="flex flex-col gap-3">
                <p className="font-bold">Apagar o CNPJ e o que veio dele? Suas anotações do caixa continuam.</p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className={BOTAO_CHEIO}
                    disabled={ocupado}
                    aria-busy={ocupado || undefined}
                    onClick={() => void agir(apagarCnpjApi, "Pronto, apaguei o CNPJ.")}
                  >
                    {ocupado ? "Apagando…" : "Sim, apagar"}
                  </button>
                  <button type="button" className={BOTAO_CONTORNO} disabled={ocupado} onClick={() => setApagando(false)}>
                    Cancelar
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                <button type="button" className={BOTAO_CONTORNO} onClick={() => setTrocando(true)}>
                  Trocar CNPJ
                </button>
                <button type="button" className={BOTAO_CONTORNO} onClick={() => setApagando(true)}>
                  Apagar CNPJ
                </button>
              </div>
            )}
          </>
        ) : (
          <>
            {!cnpj && <p>Você não informou CNPJ. É opcional: sem ele, o limite conta o ano inteiro.</p>}
            <ConferirCnpj
              onConfirmado={() => {
                setTrocando(false);
                setAviso("Pronto, guardei o CNPJ.");
                router.refresh();
              }}
              onDepois={trocando ? () => setTrocando(false) : undefined}
            />
          </>
        )}
      </section>

      <section aria-labelledby="atividade-titulo" className="flex flex-col gap-3 border-t border-borda pt-6">
        <h2 id="atividade-titulo" className="text-xl font-bold">
          Você vende produtos, serviços ou os dois?
        </h2>
        <p className="text-texto-suave">
          {atividade ? `Agora: ${rotuloDaAtividade(atividade)}.` : "Ainda não sei."} Isso muda o valor do DAS.
        </p>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Tipo de atividade">
          {ATIVIDADES.map((a) => (
            <button
              key={a.valor}
              type="button"
              aria-pressed={atividade === a.valor}
              className={atividade === a.valor ? BOTAO_CHEIO : BOTAO_CONTORNO}
              disabled={ocupado}
              onClick={() => void agir(() => definirAtividadeApi(a.valor), `Pronto: ${a.rotulo.toLowerCase()}.`)}
            >
              {a.rotulo}
            </button>
          ))}
        </div>
      </section>

      <section aria-labelledby="funcao-titulo" className="flex flex-col gap-3 border-t border-borda pt-6">
        <h2 id="funcao-titulo" className="flex flex-wrap items-center gap-3 text-xl font-bold">
          MEI em dia <EstadoLigada ligada={ligado} />
        </h2>
        <p className="text-texto-suave">
          Mostra no Resumo quanto você já faturou no ano perto do limite do MEI e lembra do DAS na Conversa. É uma estimativa pelo que você
          anota: não substitui um contador. A MEIva não emite nem paga a guia.
        </p>
        <BotaoLigarDesligar id="mei" ligada={ligado} onMudou={() => router.refresh()} />
      </section>

      {erro && (
        <p role="alert" className="text-erro">
          {erro}
        </p>
      )}
    </div>
  );
}
