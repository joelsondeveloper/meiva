"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { BOTAO_CHEIO, BOTAO_CONTORNO } from "@/components/habilidades/botao-ligar";
import { textoDoErro } from "@/lib/chat/api";
import type { Visao } from "@/lib/habilidades/servico";
import { ATIVIDADES, type AtividadeTipo } from "@/lib/mei/cnae";
import { cnpjValido, somenteDigitos } from "@/lib/mei/cnpj";
import { confirmarCnpjApi, consultarCnpjApi } from "@/lib/mei/cliente";
import type { EmpresaConsultada } from "@/lib/mei/consulta";

const CAMPO =
  "block min-h-12 w-full max-w-xs rounded-controle border border-borda-forte bg-fundo px-4 py-2 text-lg text-texto placeholder:text-texto-suave";

const dataBR = (iso: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "não informada");

export const TEXTO_NAO_EH_MEI =
  "Pelo cadastro público, este CNPJ não está como MEI agora. Por isso não vou mostrar limite nem DAS de MEI. Se achar que está errado, confira com um contador.";

type Fase =
  | { f: "digitar"; aviso?: string }
  | { f: "consultando" }
  | { f: "conferir"; empresa: EmpresaConsultada }
  | { f: "atividade"; empresa: EmpresaConsultada }
  | { f: "salvando"; empresa: EmpresaConsultada }
  | { f: "falhou"; mensagem: string };

/**
 * CNPJ opcional: digitar, consultar no servidor (API pública) e conferir
 * ("É você?"). Nada é guardado antes do "Sim", e o que aparece aqui não vai
 * para a IA. Usado nas boas-vindas, na Conversa (quando a pessoa diz o CNPJ) e
 * em Mais > Meu MEI.
 */
export function ConferirCnpj({
  empresa,
  cnpjInicial,
  onConfirmado,
  onDepois,
}: {
  /** A pessoa escreveu o CNPJ no campo da conversa: já consulta. */
  cnpjInicial?: string;
  /** Já consultada (a pessoa disse o CNPJ na conversa): começa no "É você?". */
  empresa?: EmpresaConsultada;
  onConfirmado: (visao: Visao, empresa: EmpresaConsultada) => void;
  /** "Depois" quando a consulta falha (nas boas-vindas, segue sem CNPJ). */
  onDepois?: () => void;
}) {
  const [fase, setFase] = useState<Fase>(empresa ? { f: "conferir", empresa } : { f: "digitar" });
  const [cnpj, setCnpj] = useState(cnpjInicial ?? "");
  const [erro, setErro] = useState<string | null>(null);
  const jaConsultou = useRef(false);

  useEffect(() => {
    if (!cnpjInicial || jaConsultou.current) return;
    jaConsultou.current = true;
    void consultar(undefined, cnpjInicial);
    // Só na montagem: quem troca o CNPJ inicial remonta com outra key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function consultar(e?: FormEvent, valor: string = cnpj) {
    e?.preventDefault();
    setErro(null);
    const d = somenteDigitos(valor);
    if (!cnpjValido(d)) return setErro("Esse CNPJ não está certo. Confira os 14 números.");
    setFase({ f: "consultando" });
    try {
      const r = await consultarCnpjApi(d);
      if (r.ok) setFase({ f: "conferir", empresa: r.empresa });
      else if (r.motivo === "indisponivel") setFase({ f: "falhou", mensagem: r.mensagem });
      else setFase({ f: "digitar", aviso: r.mensagem });
    } catch (err) {
      setFase({ f: "falhou", mensagem: textoDoErro(err) });
    }
  }

  async function confirmar(emp: EmpresaConsultada, atividade?: AtividadeTipo) {
    setErro(null);
    if (!atividade && emp.meiOptante && !emp.atividadeTipo) return setFase({ f: "atividade", empresa: emp });
    setFase({ f: "salvando", empresa: emp });
    try {
      onConfirmado(await confirmarCnpjApi(emp.cnpj, atividade), emp);
    } catch (err) {
      setErro(textoDoErro(err));
      setFase({ f: "conferir", empresa: emp });
    }
  }

  if (fase.f === "falhou") {
    return (
      <div className="flex flex-col gap-3">
        <p className="text-lg" role="alert">
          {fase.mensagem}
        </p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={BOTAO_CHEIO} onClick={() => setFase({ f: "digitar" })}>
            Tentar de novo
          </button>
          {onDepois && (
            <button type="button" className={BOTAO_CONTORNO} onClick={onDepois}>
              Depois
            </button>
          )}
        </div>
      </div>
    );
  }

  if (fase.f === "digitar" || fase.f === "consultando") {
    const ocupado = fase.f === "consultando";
    return (
      <form onSubmit={consultar} className="flex flex-col gap-2" noValidate>
        <label htmlFor="campo-cnpj" className="font-bold">
          CNPJ (14 números)
        </label>
        <input
          id="campo-cnpj"
          className={CAMPO}
          inputMode="numeric"
          autoComplete="off"
          placeholder="00.000.000/0000-00"
          maxLength={20}
          value={cnpj}
          onChange={(e) => {
            setCnpj(e.target.value);
            setErro(null);
          }}
        />
        {fase.f === "digitar" && fase.aviso && <p role="alert">{fase.aviso}</p>}
        {erro && (
          <p role="alert" className="text-erro">
            {erro}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <button type="submit" className={BOTAO_CHEIO} disabled={ocupado} aria-busy={ocupado || undefined}>
            {ocupado ? "Consultando…" : "Consultar"}
          </button>
          {onDepois && (
            <button type="button" className={BOTAO_CONTORNO} disabled={ocupado} onClick={onDepois}>
              Depois
            </button>
          )}
        </div>
        <p className="text-texto-suave">A consulta é no cadastro público da Receita. Nada é guardado antes de você confirmar.</p>
      </form>
    );
  }

  const emp = fase.empresa;
  const salvando = fase.f === "salvando";
  return (
    <section aria-label="Conferir CNPJ" className="flex flex-col gap-3 rounded-apoio border border-borda-forte bg-superficie px-4 py-4 sm:px-5">
      <p className="text-lg font-bold">É você?</p>
      <dl className="grid gap-x-4 gap-y-1 break-words sm:grid-cols-[auto_1fr]">
        <dt className="text-texto-suave">CNPJ</dt>
        <dd className="font-bold">{emp.cnpjFormatado}</dd>
        <dt className="text-texto-suave">Nome empresarial</dt>
        <dd className="font-bold">{emp.nomeEmpresarial}</dd>
        <dt className="text-texto-suave">Atividade principal</dt>
        <dd>{emp.atividadePrincipal}</dd>
        <dt className="text-texto-suave">Aberto em</dt>
        <dd>{dataBR(emp.dataAbertura)}</dd>
        <dt className="text-texto-suave">É MEI?</dt>
        <dd className="font-bold">{emp.meiOptante === true ? "Sim" : emp.meiOptante === false ? "Não" : "Não informado"}</dd>
      </dl>
      {emp.meiOptante === false && <p className="rounded-apoio bg-fundo px-4 py-3">{TEXTO_NAO_EH_MEI}</p>}

      {fase.f === "atividade" ? (
        <>
          <p className="text-lg font-bold">Você vende produtos, serviços ou os dois?</p>
          <p className="text-texto-suave">Pela atividade do cadastro não deu para saber. Isso muda o valor do DAS.</p>
          <div className="flex flex-wrap gap-2">
            {ATIVIDADES.map((a) => (
              <button key={a.valor} type="button" className={BOTAO_CONTORNO} onClick={() => void confirmar(emp, a.valor)}>
                {a.rotulo}
              </button>
            ))}
          </div>
        </>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={BOTAO_CHEIO}
            disabled={salvando}
            aria-busy={salvando || undefined}
            onClick={() => void confirmar(emp)}
          >
            {salvando ? "Salvando…" : "Sim, sou eu"}
          </button>
          <button
            type="button"
            className={BOTAO_CONTORNO}
            disabled={salvando}
            onClick={() => setFase({ f: "digitar", aviso: "Tudo bem, nada foi guardado. Confira os números e tente de novo." })}
          >
            Não
          </button>
        </div>
      )}
      {erro && (
        <p role="alert" className="text-erro">
          {erro}
        </p>
      )}
    </section>
  );
}
