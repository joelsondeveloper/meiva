import type { ComponentType } from "react";

/**
 * O desenho de um botão do celular no meio de um passo a passo ("Toque em
 * [⋮]"). Não é clicável: só ajuda a achar o botão de verdade. O nome fica para
 * o leitor de tela.
 */
export function BotaoDesenhado({ Icone, nome }: { Icone: ComponentType<{ className?: string }>; nome: string }) {
  return (
    <span className="mx-0.5 inline-flex size-8 items-center justify-center rounded-selo border border-borda-forte bg-fundo align-middle text-texto">
      <Icone className="size-5" />
      <span className="sr-only">{nome}</span>
    </span>
  );
}
