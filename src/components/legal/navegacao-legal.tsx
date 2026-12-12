"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { IconeVoltar } from "@/components/icones";
import { PAGINA_ACEITE, PAGINA_CONVITE, PAGINA_ENTRAR, PAGINA_INICIAL } from "@/lib/auth/rotas";

/**
 * De onde a pessoa veio (?de=), para o "Voltar" levar ao mesmo lugar. Lista
 * fechada: o endereço nunca vem do texto da URL. Voltar por aqui mantém a tela
 * anterior como estava (o quadradinho marcado em /aceite, por exemplo).
 */
const ORIGENS: Record<string, string> = {
  aceite: PAGINA_ACEITE,
  convite: PAGINA_CONVITE,
  entrar: PAGINA_ENTRAR,
  mais: "/ferramentas",
};

const CLASSE_VOLTAR =
  "-ml-2 inline-flex min-h-12 items-center gap-1 rounded-controle px-2 text-primaria underline underline-offset-4 hover:bg-superficie";

function useOrigem(): string | null {
  const de = useSearchParams().get("de");
  return de && Object.hasOwn(ORIGENS, de) ? de : null;
}

function Voltar() {
  const de = useOrigem();
  return (
    <Link href={de ? ORIGENS[de] : PAGINA_INICIAL} className={CLASSE_VOLTAR}>
      <IconeVoltar className="size-5" />
      Voltar
    </Link>
  );
}

function LinkDoTexto({ href, children }: { href: string; children: ReactNode }) {
  const de = useOrigem();
  return (
    <Link href={de ? `${href}?de=${de}` : href} className="text-primaria underline underline-offset-4">
      {children}
    </Link>
  );
}

/** As duas páginas são estáticas; só estes links leem o endereço. */
export function BotaoVoltar() {
  return (
    <Suspense
      fallback={
        <Link href={PAGINA_INICIAL} className={CLASSE_VOLTAR}>
          <IconeVoltar className="size-5" />
          Voltar
        </Link>
      }
    >
      <Voltar />
    </Suspense>
  );
}

/** Link de um texto legal para o outro, sem perder de onde a pessoa veio. */
export function LinkLegal({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Suspense
      fallback={
        <Link href={href} className="text-primaria underline underline-offset-4">
          {children}
        </Link>
      }
    >
      <LinkDoTexto href={href}>{children}</LinkDoTexto>
    </Suspense>
  );
}
