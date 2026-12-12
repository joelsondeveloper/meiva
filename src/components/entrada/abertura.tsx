"use client";

import { useEffect, useRef } from "react";
import { IconeDoApp } from "./icone-do-app";

/** Marca "já viu a abertura" neste aparelho. */
export const CHAVE_ABERTURA = "meiva:abertura";
const ID = "abertura";

/**
 * Roda enquanto o navegador lê o HTML, antes do primeiro desenho: decide se a
 * abertura aparece. Sem localStorage (modo privado) ela não aparece, senão
 * apareceria toda vez. Com movimento reduzido, também não.
 */
export const SCRIPT_ABERTURA = `(function(){try{var a=document.getElementById("${ID}"),k="${CHAVE_ABERTURA}";if(!a||localStorage.getItem(k)||matchMedia("(prefers-reduced-motion: reduce)").matches)return;localStorage.setItem(k,"1");a.hidden=false}catch(e){}})()`;

/**
 * Tela de abertura da página inicial, só no primeiro acesso do aparelho.
 * Quem tem sessão nem chega aqui (o proxy manda para a Conversa).
 *
 * Não tem tempo próprio: sai assim que a página está pronta (React ligado aos
 * botões e fontes carregadas). O limite de 1 s é do CSS (globals.css), e não
 * depende de JavaScript. Por baixo, a página inteira já está lá, então leitor
 * de tela e buscador nunca esperam.
 */
export function Abertura() {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || el.hidden) return;
    let valendo = true;
    const pronta = () => {
      if (valendo) el.dataset.pronta = "";
    };
    document.fonts.ready.then(pronta, pronta);
    return () => {
      valendo = false;
    };
  }, []);

  return (
    <>
      <div
        ref={ref}
        id={ID}
        hidden
        suppressHydrationWarning
        aria-hidden="true"
        onAnimationEnd={(e) => {
          if (e.target === e.currentTarget) e.currentTarget.hidden = true;
        }}
        className="fixed inset-0 z-50 flex animate-abertura-teto items-center justify-center bg-icone data-[pronta]:animate-abertura-pronta"
      >
        <IconeDoApp className="size-44" piscando />
      </div>
      {/* Só vale na primeira carga: em navegação dentro do app o navegador ignora (type text/plain). */}
      <script
        type={typeof window === "undefined" ? "text/javascript" : "text/plain"}
        suppressHydrationWarning
        dangerouslySetInnerHTML={{ __html: SCRIPT_ABERTURA }}
      />
    </>
  );
}
