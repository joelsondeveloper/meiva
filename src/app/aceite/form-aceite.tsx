"use client";

import { useActionState, useId, useRef, useState } from "react";
import { LinkTexto } from "@/components/entrada/link-texto";
import { IconeMarcado } from "@/components/icones";
import { PAGINA_PRIVACIDADE, PAGINA_TERMOS } from "@/lib/auth/rotas";
import { DOCUMENTOS, NOMES_DOCUMENTOS } from "@/lib/legal/versoes";
import { aceitarTermos } from "./acoes";

/**
 * O aceite. A caixa começa sempre desmarcada. "Continuar" fica desligado até
 * marcar, mas continua alcançável pelo teclado e pelo leitor de tela
 * (aria-disabled, não disabled), com o porquê escrito logo abaixo.
 */
export function FormAceite() {
  const id = useId();
  const caixa = useRef<HTMLInputElement>(null);
  const [marcado, setMarcado] = useState(false);
  const [estado, acao, enviando] = useActionState(aceitarTermos, { erro: null });

  return (
    <form
      action={acao}
      onSubmit={(e) => {
        if (marcado && !enviando) return;
        e.preventDefault();
        if (!marcado) caixa.current?.focus();
      }}
      className="flex flex-col gap-4"
    >
      <p className="flex flex-wrap gap-x-5">
        <LinkTexto href={`${PAGINA_TERMOS}?de=aceite`}>Ler os Termos completos</LinkTexto>
        <LinkTexto href={`${PAGINA_PRIVACIDADE}?de=aceite`}>Ler a Política de Privacidade</LinkTexto>
      </p>

      {NOMES_DOCUMENTOS.map((d) => (
        <input key={d} type="hidden" name={d} value={DOCUMENTOS[d].versao} />
      ))}

      <label className="relative flex min-h-14 cursor-pointer items-start gap-3 rounded-apoio border-2 border-borda-forte bg-superficie p-4 has-checked:border-primaria has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-foco">
        <input
          ref={caixa}
          type="checkbox"
          name="aceito"
          value="sim"
          checked={marcado}
          onChange={(e) => setMarcado(e.target.checked)}
          className="peer sr-only"
        />
        <span
          aria-hidden="true"
          className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-selo border-2 border-borda-forte bg-fundo text-sobre-primaria peer-checked:border-primaria peer-checked:bg-primaria [&>svg]:hidden peer-checked:[&>svg]:block"
        >
          <IconeMarcado className="size-5" />
        </span>
        <span>Li e aceito os Termos de uso e a Política de Privacidade e tenho 18 anos ou mais.</span>
      </label>

      {estado.erro && (
        <p role="alert" className="rounded-controle border border-erro bg-erro-suave px-4 py-3">
          {estado.erro}
        </p>
      )}

      <div className="flex flex-col gap-2">
        <button
          type="submit"
          aria-disabled={!marcado || undefined}
          aria-busy={enviando || undefined}
          aria-describedby={marcado ? undefined : `${id}-porque`}
          className="flex min-h-14 w-full items-center justify-center rounded-controle border border-transparent bg-acento px-4 text-lg font-bold text-sobre-acento transition-[background-color,scale] duration-150 hover:bg-acento-forte active:scale-[0.98] aria-busy:cursor-wait aria-disabled:cursor-not-allowed aria-disabled:border-borda-forte aria-disabled:bg-fundo aria-disabled:text-texto-suave aria-disabled:active:scale-100"
        >
          {enviando ? "Salvando…" : "Continuar"}
        </button>
        {/* O lugar da frase fica guardado: o botão não pula quando a caixa é marcada. */}
        <p id={`${id}-porque`} className={`text-center text-texto-suave ${marcado ? "invisible" : ""}`}>
          Marque a caixa acima para continuar.
        </p>
      </div>
    </form>
  );
}
