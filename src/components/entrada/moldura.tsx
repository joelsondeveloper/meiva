import type { ReactNode } from "react";
import { Marca } from "@/components/marca";

/** Moldura das telas entre o Google e o app (/convite, /aceite): uma coluna estreita, a marca em cima. */
export function TelaDeEntrada({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col px-4 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(0.5rem,env(safe-area-inset-bottom))]">
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 sm:justify-center sm:py-8">
        <Marca className="h-7 self-start" />
        {children}
      </main>
    </div>
  );
}

/** "Você entrou como …" e "Sair", para quem entrou com a conta errada. */
export function ContaAtual({ email, sair }: { email: string | null; sair: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 border-t border-borda pt-2">
      {email && (
        <p className="min-w-0 text-texto-suave">
          Você entrou como <span className="break-words text-texto">{email}</span>
        </p>
      )}
      <div className="-ml-3">{sair}</div>
    </div>
  );
}

