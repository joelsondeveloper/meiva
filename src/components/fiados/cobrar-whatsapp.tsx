"use client";

import { useId, useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import { IconeAbrirFora, IconeCerto, IconeCopiar, IconeMensagem } from "@/components/icones";
import {
  linkCabe,
  linkWhatsApp,
  montarMensagemCobranca,
  type LancamentoDoFiado,
} from "@/lib/fiados/cobranca";

/** Chave Pix fica SÓ no aparelho (localStorage). Nunca vai para o servidor. */
export const CHAVE_STORAGE_PIX = "meiva:chave-pix";
/** A maior chave Pix possível é um e-mail de 77 caracteres. */
const MAX_CHAVE_PIX = 77;

function lerChavePix(): string {
  try {
    return window.localStorage.getItem(CHAVE_STORAGE_PIX) ?? "";
  } catch {
    return ""; // modo privado ou armazenamento bloqueado: segue sem chave
  }
}

function salvarChavePix(chave: string) {
  try {
    if (chave.trim()) window.localStorage.setItem(CHAVE_STORAGE_PIX, chave.trim());
    else window.localStorage.removeItem(CHAVE_STORAGE_PIX);
  } catch {
    // Sem armazenamento: a chave vale só enquanto a folha estiver aberta.
  }
}

async function copiar(texto: string, campo: HTMLTextAreaElement | null): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(texto);
    return true;
  } catch {
    // Sem a API (http, navegador antigo): seleciona o texto e usa o comando antigo.
    if (!campo) return false;
    campo.select();
    try {
      return document.execCommand("copy");
    } catch {
      return false;
    }
  }
}

const BOTAO =
  "inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-controle px-3 text-center text-lg font-bold transition-[background-color,scale] duration-150 active:scale-[0.98]";

type Aviso = { tipo: "ok" | "erro"; texto: string } | null;

/**
 * "Cobrar pelo WhatsApp": abre uma folha com a mensagem pronta e editável.
 * O link wa.me sem número deixa a pessoa escolher o contato no próprio
 * WhatsApp; nada é gravado e nenhum telefone é guardado.
 */
export function CobrarWhatsApp({
  pessoa,
  historico,
  hoje,
}: {
  pessoa: string;
  historico: LancamentoDoFiado[];
  hoje: string;
}) {
  const id = useId();
  const dialogo = useRef<HTMLDialogElement>(null);
  const titulo = useRef<HTMLHeadingElement>(null);
  const gatilho = useRef<HTMLButtonElement>(null);
  const campo = useRef<HTMLTextAreaElement>(null);

  const [aberto, setAberto] = useState(false);
  const [texto, setTexto] = useState("");
  const [chavePix, setChavePix] = useState("");
  const [editado, setEditado] = useState(false);
  const [chaveForaDoTexto, setChaveForaDoTexto] = useState(false);
  const [aviso, setAviso] = useState<Aviso>(null);

  const montar = (chave: string) => montarMensagemCobranca({ pessoa, historico, hoje, chavePix: chave });
  const cabe = linkCabe(texto);

  // Cresce com o texto até 6 linhas (o teto está no CSS) e depois rola por dentro.
  // À mão porque o field-sizing ainda não existe no Safari e no Firefox.
  useLayoutEffect(() => {
    const c = campo.current;
    if (!c || !aberto) return;
    c.style.height = "auto";
    c.style.height = `${c.scrollHeight + c.offsetHeight - c.clientHeight}px`;
  }, [texto, aberto]);

  function abrir() {
    const chave = lerChavePix();
    setChavePix(chave);
    setTexto(montar(chave));
    setEditado(false);
    setChaveForaDoTexto(false);
    setAviso(null);
    setAberto(true);
    dialogo.current?.showModal();
    // Foco no título: o leitor de tela anuncia a folha e o teclado do celular não abre sozinho.
    titulo.current?.focus();
  }

  function fechar() {
    dialogo.current?.close();
  }

  function aoFechar() {
    setAberto(false);
    gatilho.current?.focus(); // devolve o foco ao botão que abriu
  }

  function mudarChave(valor: string) {
    setChavePix(valor);
    salvarChavePix(valor);
    if (editado) setChaveForaDoTexto(true);
    else setTexto(montar(valor));
  }

  function refazer() {
    setTexto(montar(chavePix));
    setEditado(false);
    setChaveForaDoTexto(false);
    setAviso(null);
  }

  async function aoCopiar() {
    const ok = await copiar(texto, campo.current);
    setAviso(
      ok
        ? { tipo: "ok", texto: "Texto copiado. Cole no WhatsApp ou onde quiser." }
        : { tipo: "erro", texto: "Não deu para copiar sozinho. Toque e segure no texto para copiar." },
    );
  }

  function aoAbrirWhatsApp(e: MouseEvent<HTMLAnchorElement>) {
    if (!texto.trim()) {
      e.preventDefault();
      setAviso({ tipo: "erro", texto: "Escreva a mensagem antes de abrir o WhatsApp." });
    } else if (!cabe) {
      e.preventDefault();
      setAviso({ tipo: "erro", texto: "A mensagem ficou longa demais para o WhatsApp. Apague um pouco ou use Copiar texto." });
    }
  }

  // Toque fora da folha (no fundo escurecido) fecha, como nas folhas do sistema.
  function aoClicarNoDialogo(e: MouseEvent<HTMLDialogElement>) {
    if (e.target === dialogo.current) fechar();
  }

  return (
    <>
      <button
        ref={gatilho}
        type="button"
        onClick={abrir}
        aria-haspopup="dialog"
        className={`${BOTAO} min-h-14 border border-borda-forte bg-superficie hover:bg-fundo sm:w-auto sm:px-6`}
      >
        <IconeMensagem className="size-6" />
        Cobrar pelo WhatsApp
      </button>

      <dialog
        ref={dialogo}
        aria-labelledby={`${id}-titulo`}
        aria-describedby={`${id}-explica`}
        onClose={aoFechar}
        onClick={aoClicarNoDialogo}
        // Celular: folha que sobe de baixo. A partir de 640px: janela no centro.
        // O fundo escuro usa sobre-acento, o único token quase preto nos dois temas.
        className="m-0 mt-auto max-h-[92dvh] w-full max-w-full overflow-y-auto rounded-t-bloco border border-borda bg-superficie p-0 text-texto backdrop:bg-sobre-acento/60 sm:m-auto sm:max-w-xl sm:rounded-bloco"
      >
        <div className="flex flex-col gap-5 px-4 pt-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] animate-entrar sm:p-8">
          <div>
            <h2 id={`${id}-titulo`} ref={titulo} tabIndex={-1} className="text-xl font-bold focus:outline-none">
              Cobrar pelo WhatsApp
            </h2>
            <p id={`${id}-explica`} className="mt-1 text-texto-suave">
              Confira a mensagem. No WhatsApp, você escolhe para quem mandar. Nada fica gravado aqui.
            </p>
          </div>

          <div>
            <label htmlFor={`${id}-mensagem`} className="font-bold">
              Mensagem
            </label>
            <textarea
              id={`${id}-mensagem`}
              ref={campo}
              value={texto}
              onChange={(e) => {
                setTexto(e.target.value);
                setEditado(true);
                setAviso(null);
              }}
              rows={4}
              spellCheck
              aria-invalid={!cabe || undefined}
              aria-describedby={!cabe ? `${id}-longa` : undefined}
              className="mt-2 block max-h-[calc(6lh+1.5rem+2px)] min-h-[calc(3lh+1.5rem+2px)] w-full resize-none overflow-y-auto rounded-controle border border-borda-forte bg-fundo px-4 py-3 text-base leading-normal text-texto"
            />
            {!cabe && (
              <p id={`${id}-longa`} className="mt-2 font-bold text-erro">
                Ficou longa demais para o WhatsApp. Apague um pouco ou use Copiar texto.
              </p>
            )}
          </div>

          <div>
            <label htmlFor={`${id}-pix`} className="font-bold">
              Sua chave Pix (opcional)
            </label>
            <input
              id={`${id}-pix`}
              type="text"
              value={chavePix}
              onChange={(e) => mudarChave(e.target.value)}
              maxLength={MAX_CHAVE_PIX}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              aria-describedby={`${id}-pix-dica`}
              placeholder="E-mail, celular, CPF ou chave aleatória"
              className="mt-2 block min-h-12 w-full rounded-controle border border-borda-forte bg-fundo px-4 text-base text-texto placeholder:text-texto-suave"
            />
            <p id={`${id}-pix-dica`} className="mt-1 text-texto-suave">
              Fica salva só neste aparelho, nunca no servidor.
            </p>
            {chaveForaDoTexto && (
              <div className="mt-3 flex flex-col items-start gap-1">
                <p className="text-texto-suave">Você mudou a mensagem, então a chave não entrou nela.</p>
                <button
                  type="button"
                  onClick={refazer}
                  className="-ml-2 inline-flex min-h-12 items-center rounded-controle px-2 font-bold text-primaria underline underline-offset-4"
                >
                  Refazer a mensagem com a chave
                </button>
              </div>
            )}
          </div>

          <p
            role="status"
            aria-live="polite"
            className={`flex items-start gap-2 empty:hidden ${aviso?.tipo === "erro" ? "font-bold text-erro" : "text-entrada"}`}
          >
            {aviso?.tipo === "ok" && <IconeCerto className="mt-0.5 size-5" />}
            {aviso?.texto}
          </p>

          <div className="flex flex-col gap-3">
            <a
              href={linkWhatsApp(texto)}
              target="_blank"
              rel="noopener noreferrer"
              onClick={aoAbrirWhatsApp}
              className={`${BOTAO} min-h-14 bg-primaria text-sobre-primaria hover:bg-primaria-forte`}
            >
              <IconeAbrirFora className="size-6" />
              Abrir WhatsApp
              <span className="sr-only"> (abre em outra aba)</span>
            </a>
            <div className="grid grid-cols-1 gap-3 min-[24rem]:grid-cols-2">
              <button type="button" onClick={aoCopiar} className={`${BOTAO} border border-borda-forte hover:bg-fundo`}>
                <IconeCopiar className="size-5" />
                Copiar texto
              </button>
              <button type="button" onClick={fechar} className={`${BOTAO} border border-borda-forte hover:bg-fundo`}>
                Fechar
              </button>
            </div>
          </div>
        </div>
      </dialog>
    </>
  );
}
