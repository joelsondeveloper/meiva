"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";

/**
 * Folha curta: sobe de baixo no celular, abre no meio no computador. É um
 * <dialog> modal nativo (prende o foco, fecha com Esc e com toque fora, devolve
 * o foco a quem abriu). Todo jeito de fechar passa por `onFechar`.
 */
export function Folha({
  aberta,
  onFechar,
  titulo,
  children,
}: {
  aberta: boolean;
  onFechar: () => void;
  titulo: string;
  children: ReactNode;
}) {
  const id = useId();
  const ref = useRef<HTMLDialogElement>(null);
  const tituloRef = useRef<HTMLHeadingElement>(null);
  // Depois da primeira vez fica montada: o conteúdo não some no quadro em que a folha fecha.
  const [montada, setMontada] = useState(aberta);
  if (aberta && !montada) setMontada(true);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (aberta && !d.open) {
      d.showModal();
      // O leitor de tela começa pelo título, e não pelo primeiro botão.
      tituloRef.current?.focus();
    }
    if (!aberta && d.open) d.close();
  }, [aberta]);

  return (
    <dialog
      ref={ref}
      onClose={onFechar}
      onClick={(e) => e.target === ref.current && ref.current?.close()}
      aria-labelledby={id}
      className="m-0 mt-auto max-h-[92dvh] w-full max-w-none overflow-y-auto rounded-t-bloco border border-borda bg-superficie p-0 text-texto backdrop:bg-veu/50 open:animate-subir-folha sm:m-auto sm:max-w-md sm:rounded-bloco"
    >
      {montada && (
        <div className="flex flex-col gap-4 px-5 pt-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:px-6 sm:pb-6">
          <h2 id={id} ref={tituloRef} tabIndex={-1} className="text-xl font-bold">
            {titulo}
          </h2>
          {children}
        </div>
      )}
    </dialog>
  );
}

const BOTAO =
  "flex min-h-14 flex-1 items-center justify-center rounded-controle px-4 text-lg font-bold transition-[background-color,scale] duration-150 active:scale-[0.98]";

/** Botão principal da folha (âmbar): um só. */
export function BotaoDaFolha({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className={`${BOTAO} bg-acento text-sobre-acento hover:bg-acento-forte`}>
      {children}
    </button>
  );
}

export function BotaoNeutroDaFolha({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className={`${BOTAO} border border-borda-forte hover:bg-fundo`}>
      {children}
    </button>
  );
}

/** Passo a passo numerado: um toque por linha. */
export function Passos({ children }: { children: ReactNode }) {
  return <ol className="flex list-decimal flex-col gap-2 pl-6 marker:font-bold">{children}</ol>;
}
