"use client";

import { useEffect, useRef, useState } from "react";
import { IconeFechar } from "@/components/icones";
import { TextoComNumeros } from "@/components/texto-com-numeros";
import { limparAparelho } from "@/lib/chat/aparelho";
import { apagarDados, buscarResumoDosDados, textoDoErro } from "@/lib/chat/api";
import { fraseDoQueSeraApagado } from "@/lib/conta/textos";
import type { ResumoDosDados } from "@/lib/conta/tipos";
import { PAGINA_CONVERSA, PAGINA_ENTRAR_CONTA_APAGADA } from "@/lib/auth/rotas";

type Acao = "zerar" | "apagar";

const BOTAO =
  "flex min-h-14 w-full items-center justify-center gap-2 rounded-controle px-4 text-center text-lg font-bold max-[359px]:min-h-12 max-[359px]:px-2 max-[359px]:text-base transition-[background-color,filter,scale] duration-150 active:scale-[0.98] disabled:cursor-wait";
const CHEIO = `${BOTAO} bg-primaria text-sobre-primaria hover:bg-primaria-forte`;
const CONTORNO = `${BOTAO} border border-borda-forte hover:bg-fundo`;
const PERIGO = `${BOTAO} bg-erro text-sobre-erro hover:brightness-95`;

/** Um toque duplo em "Continuar" não pode cair no "Sim, apagar tudo". */
const ESPERA_ANTES_DE_APAGAR_MS = 600;

const OPCOES = [
  {
    acao: "zerar",
    titulo: "Começar do zero",
    frase: "Apaga tudo o que você anotou. Sua conta e seu jeito de entrar continuam.",
  },
  {
    acao: "apagar",
    titulo: "Apagar minha conta",
    frase: "Apaga a sua conta e tudo o que está nela, de vez.",
  },
] as const;

/** Seção "Seus dados", no fim do menu Mais. Nada é apagado sem duas confirmações. */
export function SeusDados() {
  const [acao, setAcao] = useState<Acao | null>(null);
  const secaoRef = useRef<HTMLElement>(null);

  // O link do chat (/ferramentas#seus-dados) chega antes do conteúdo: rola aqui.
  useEffect(() => {
    if (window.location.hash === "#seus-dados") secaoRef.current?.scrollIntoView();
  }, []);

  return (
    <section id="seus-dados" ref={secaoRef} aria-labelledby="dados-titulo" className="mt-8 scroll-mt-4 border-t border-borda pt-8">
      <h2 id="dados-titulo" className="text-xl font-bold">
        Seus dados
      </h2>
      <p className="mt-1 max-w-prose text-texto-suave">Antes de apagar, eu pergunto duas vezes.</p>
      <ul className="mt-4 divide-y divide-borda border-y border-borda">
        {OPCOES.map((o) => (
          <li key={o.acao} className="flex flex-col gap-3 py-5 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
            <p className="max-w-prose text-texto-suave">{o.frase}</p>
            <button type="button" className={`${CONTORNO} shrink-0 sm:w-64`} onClick={() => setAcao(o.acao)}>
              {o.titulo}
            </button>
          </li>
        ))}
      </ul>
      <Confirmacao acao={acao} onFechar={() => setAcao(null)} />
    </section>
  );
}

/** Folha modal (<dialog> nativo, como a folha de ações do extrato). */
function Confirmacao({ acao, onFechar }: { acao: Acao | null; onFechar: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  // Enquanto apaga, e depois de apagar, a folha não fecha por Esc nem pelo véu.
  const travada = useRef(false);
  const zerou = useRef(false);

  useEffect(() => {
    const d = ref.current;
    if (acao && d && !d.open) d.showModal();
  }, [acao]);

  return (
    <dialog
      ref={ref}
      onClose={() => {
        // Depois de zerar, qualquer jeito de sair leva às boas-vindas. Recarga
        // completa de propósito: nada do que estava em memória pode voltar.
        if (zerou.current) {
          window.location.replace(PAGINA_CONVERSA);
          return;
        }
        travada.current = false;
        onFechar();
      }}
      onCancel={(e) => travada.current && e.preventDefault()}
      onClick={(e) => e.target === ref.current && !travada.current && ref.current?.close()}
      aria-labelledby="apagar-titulo"
      className="m-0 mt-auto max-h-[96dvh] w-full max-w-none overflow-y-auto rounded-t-bloco border border-borda bg-superficie p-0 text-texto backdrop:bg-veu/50 open:animate-subir-folha sm:m-auto sm:max-w-md sm:rounded-bloco"
    >
      {acao && (
        <Passos
          key={acao}
          acao={acao}
          fechar={() => ref.current?.close()}
          travar={(t) => {
            travada.current = t;
          }}
          aoZerar={() => {
            zerou.current = true;
          }}
        />
      )}
    </dialog>
  );
}

type Passo = "resumo" | "certeza" | "feito";

type PropsDosPassos = {
  acao: Acao;
  fechar: () => void;
  travar: (t: boolean) => void;
  aoZerar: () => void;
};

function Passos({ acao, fechar, travar, aoZerar }: PropsDosPassos) {
  const [passo, setPasso] = useState<Passo>("resumo");
  /** undefined = contando; null = não deu para contar (dá para apagar mesmo assim). */
  const [resumo, setResumo] = useState<ResumoDosDados | null | undefined>(undefined);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const tituloRef = useRef<HTMLHeadingElement>(null);
  const certezaDesde = useRef(0);
  const opcao = OPCOES.find((o) => o.acao === acao)!;

  useEffect(() => {
    let ativo = true;
    buscarResumoDosDados().then(
      (r) => ativo && setResumo(r),
      () => ativo && setResumo(null),
    );
    return () => {
      ativo = false;
    };
  }, []);

  // O foco vai para o título de cada passo: o leitor de tela lê onde a pessoa está.
  useEffect(() => {
    tituloRef.current?.focus();
  }, [passo]);

  async function apagarDeVez() {
    if (Date.now() - certezaDesde.current < ESPERA_ANTES_DE_APAGAR_MS) return;
    travar(true);
    setEnviando(true);
    setErro(null);
    try {
      await apagarDados(acao);
      limparAparelho();
      if (acao === "apagar") {
        window.location.replace(PAGINA_ENTRAR_CONTA_APAGADA);
        return;
      }
      aoZerar();
      travar(false);
      setEnviando(false);
      setPasso("feito");
    } catch (e) {
      travar(false);
      setEnviando(false);
      setErro(textoDoErro(e));
    }
  }

  const titulo = passo === "resumo" ? opcao.titulo : passo === "certeza" ? "Tem certeza?" : "Pronto, apaguei tudo.";

  return (
    <div className="flex flex-col gap-4 px-5 pt-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:px-6 sm:pb-6">
      <div className="flex items-start justify-between gap-3">
        <h2 id="apagar-titulo" ref={tituloRef} tabIndex={-1} className="pt-2 text-2xl font-bold outline-none max-[359px]:text-xl">
          {titulo}
        </h2>
        {passo !== "feito" && (
          <button
            type="button"
            onClick={fechar}
            disabled={enviando}
            aria-label="Fechar"
            className="-mt-1 -mr-2 flex size-12 shrink-0 items-center justify-center rounded-controle text-texto-suave transition-colors duration-150 hover:bg-fundo hover:text-texto"
          >
            <IconeFechar />
          </button>
        )}
      </div>

      {passo === "resumo" && (
        <>
          <div aria-live="polite" className="flex flex-col gap-3">
            {resumo === undefined ? (
              <p className="text-texto-suave">Contando o que você tem guardado…</p>
            ) : (
              <p className="text-xl max-[359px]:text-lg">
                <TextoComNumeros>{fraseDoQueSeraApagado(resumo)}</TextoComNumeros> <strong>Isso não tem volta.</strong>
              </p>
            )}
            <p className="text-texto-suave">
              Somem também seu nome, o que você vende, as funções ligadas e a chave Pix deste aparelho.{" "}
              {acao === "zerar" ? "Sua conta continua." : "Sua conta também. Para voltar, use o mesmo e-mail."}
            </p>
          </div>
          <div className="mt-2 flex flex-col gap-3">
            {resumo?.anotacoes !== 0 && (
              <a href="/api/conta/csv" download className={`${CONTORNO} text-primaria`}>
                Baixar meus dados antes
              </a>
            )}
            <button
              type="button"
              className={CONTORNO}
              disabled={resumo === undefined}
              onClick={() => {
                certezaDesde.current = Date.now();
                setPasso("certeza");
              }}
            >
              Continuar
            </button>
            <button type="button" className={CHEIO} onClick={fechar}>
              Cancelar
            </button>
          </div>
        </>
      )}

      {passo === "certeza" && (
        <>
          <p className="text-xl">Não dá para desfazer.</p>
          {erro && (
            <p role="alert" className="rounded-controle border border-erro bg-erro-suave px-4 py-3">
              {erro}
            </p>
          )}
          <div className="mt-2 flex flex-col gap-3">
            <button type="button" className={PERIGO} disabled={enviando} aria-busy={enviando || undefined} onClick={() => void apagarDeVez()}>
              {enviando ? "Apagando…" : "Sim, apagar tudo"}
            </button>
            <button
              type="button"
              className={CONTORNO}
              disabled={enviando}
              onClick={() => {
                setErro(null);
                setPasso("resumo");
              }}
            >
              Não, voltar
            </button>
          </div>
        </>
      )}

      {passo === "feito" && (
        <>
          <p role="status" className="text-xl">
            Sua conta continua. Vamos começar de novo?
          </p>
          <button type="button" className={`${CHEIO} mt-2`} onClick={fechar}>
            Começar
          </button>
        </>
      )}
    </div>
  );
}
