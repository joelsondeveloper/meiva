"use client";

import { useState, type InputHTMLAttributes } from "react";
import { IconeAlerta } from "@/components/icones";
import { textoDoErro } from "@/lib/chat/api";

/** Pedaços comuns da tela Produtos. */

export const CAMPO =
  "block min-h-12 w-full rounded-controle border border-borda-forte bg-fundo px-4 py-2 text-lg text-texto placeholder:text-texto-suave";
export const BOTAO_AMBAR =
  "inline-flex min-h-14 items-center justify-center gap-2 rounded-controle bg-acento px-6 text-lg font-bold text-sobre-acento transition-[background-color,scale] duration-150 hover:bg-acento-forte active:scale-[0.98] disabled:cursor-wait";

export function Campo({
  id,
  rotulo,
  dica,
  ...input
}: { id: string; rotulo: string; dica?: string } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="font-bold">
        {rotulo}
      </label>
      <input id={id} className={CAMPO} autoComplete="off" aria-describedby={dica ? `${id}-dica` : undefined} {...input} />
      {dica && (
        <p id={`${id}-dica`} className="text-texto-suave">
          {dica}
        </p>
      )}
    </div>
  );
}

/** Destaques sempre em texto, com ícone: nunca só cor. */
export function Selo({ children }: { children: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-selo border border-erro bg-erro-suave px-2 font-bold whitespace-nowrap text-texto">
      <IconeAlerta className="size-5 text-erro" />
      {children}
    </span>
  );
}

/** Uma ação de salvar: guarda "ocupado" e o erro em português para mostrar ali mesmo. */
export function useAcao() {
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  async function agir(fazer: () => Promise<unknown>): Promise<boolean> {
    setOcupado(true);
    setErro(null);
    try {
      await fazer();
      return true;
    } catch (e) {
      setErro(textoDoErro(e));
      return false;
    } finally {
      setOcupado(false);
    }
  }
  return { ocupado, erro, setErro, agir };
}

export function Erro({ texto }: { texto: string | null }) {
  return texto ? (
    <p role="alert" className="text-erro">
      {texto}
    </p>
  ) : null;
}

export const quantas = (n: number) => (n === 1 ? "1 peça" : `${n} peças`);
