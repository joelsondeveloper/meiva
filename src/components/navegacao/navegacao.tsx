"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, type ComponentType } from "react";
import { IconeConversa, IconeFiados, IconeMais, IconeResumo } from "@/components/icones";
import { Marca } from "@/components/marca";
import { PAGINA_ENTRAR } from "@/lib/auth/rotas";
import { marcarAbaAberta } from "@/lib/chat/api";
import type { AbaNavegacao } from "@/lib/habilidades/abas";

const ICONES: Record<string, ComponentType<{ className?: string }>> = {
  "/": IconeConversa,
  "/resumo": IconeResumo,
  "/fiados": IconeFiados,
  "/ferramentas": IconeMais,
};

/** Telas sem aba própria marcam a aba de onde se chega nelas (o Extrato abre pelo Resumo). */
const ABA_DE: Record<string, string> = { "/extrato": "/resumo" };

const ativa = (pathname: string, href: string) => {
  const base = Object.entries(ABA_DE).find(([rota]) => pathname === rota || pathname.startsWith(`${rota}/`))?.[1];
  const p = base ?? pathname;
  return href === "/" ? p === "/" : p === href || p.startsWith(`${href}/`);
};

/** Selo "Novo": aba que apareceu e a pessoa ainda não abriu. */
function SeloNovo({ className = "" }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`pointer-events-none rounded-selo bg-primaria px-1.5 text-base font-bold text-sobre-primaria ${className}`}
    >
      Novo
    </span>
  );
}

/**
 * Celular: barra de abas fixa embaixo (ícone + rótulo sempre visíveis).
 * Computador (≥ 1024px): barra lateral com a marca no topo.
 *
 * Abas: Conversa, Resumo, as funções ligadas (Fiados, ...) e "Mais", sempre
 * nessa ordem fixa (abasDaPessoa). "Mais" é sempre a última: no celular, o
 * último item da barra; no computador, o fim da lateral. Uma aba ligada
 * nunca some sozinha nem muda de lugar. Aba nova ganha o selo "Novo" até a
 * pessoa abrir uma vez.
 *
 * A aba atual muda de cor E de forma (pílula preenchida, texto em negrito) e é
 * anunciada com aria-current. Na tela de entrar não aparece.
 * `abas` null: ainda carregando (a barra aparece vazia, sem itens que pulem de lugar).
 */
export function Navegacao({ abas }: { abas: AbaNavegacao[] | null }) {
  const pathname = usePathname();
  const router = useRouter();
  const marcando = useRef<string | null>(null);

  // Abriu uma aba com o selo "Novo": avisa o servidor e o selo some.
  const novaAberta = abas?.find((a) => a.novo && a.habilidade && ativa(pathname, a.href))?.habilidade ?? null;
  useEffect(() => {
    if (!novaAberta || marcando.current === novaAberta) return;
    marcando.current = novaAberta;
    marcarAbaAberta(novaAberta).then(
      () => router.refresh(),
      () => {
        marcando.current = null;
      },
    );
  }, [novaAberta, router]);

  if (pathname === PAGINA_ENTRAR) return null;

  const lista = abas ?? [];
  const principais = lista.filter((a) => a.href !== "/ferramentas");
  const mais = lista.find((a) => a.href === "/ferramentas");

  const itemLateral = (a: AbaNavegacao) => {
    const atual = ativa(pathname, a.href);
    const Icone = ICONES[a.href] ?? IconeMais;
    return (
      <Link
        href={a.href}
        aria-current={atual ? "page" : undefined}
        className={`flex min-h-12 items-center gap-3 rounded-controle px-4 text-lg transition-colors duration-150 ${
          atual ? "bg-primaria-suave font-bold text-primaria" : "text-texto-suave hover:bg-fundo hover:text-texto"
        }`}
      >
        <Icone />
        {a.rotulo}
        {a.novo && (
          <>
            <SeloNovo className="ml-auto" />
            <span className="sr-only"> (novo)</span>
          </>
        )}
      </Link>
    );
  };

  return (
    <>
      <nav
        aria-label="Páginas"
        className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col gap-8 border-r border-borda bg-superficie px-4 py-6 lg:flex"
      >
        <Link href="/" className="flex min-h-12 items-center rounded-lg px-4">
          <Marca className="h-6" />
          <span className="sr-only">: início</span>
        </Link>
        <ul className="flex flex-col gap-2">
          {principais.map((a) => (
            <li key={a.href}>{itemLateral(a)}</li>
          ))}
        </ul>
        {mais && <div className="mt-auto border-t border-borda pt-4">{itemLateral(mais)}</div>}
      </nav>

      <nav
        aria-label="Páginas"
        data-abas
        className="fixed inset-x-0 bottom-0 z-20 border-t border-borda bg-superficie pb-[env(safe-area-inset-bottom)] lg:hidden"
      >
        <ul
          className="mx-auto grid h-18 max-w-lg px-1"
          style={{ gridTemplateColumns: `repeat(${Math.max(lista.length, 1)}, minmax(0, 1fr))` }}
        >
          {lista.map((a) => {
            const atual = ativa(pathname, a.href);
            const Icone = ICONES[a.href] ?? IconeMais;
            return (
              <li key={a.href} className="flex min-w-0">
                <Link
                  href={a.href}
                  aria-current={atual ? "page" : undefined}
                  data-sem-movimento-reduzido
                  className={`relative flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 text-base transition-[color,scale] duration-150 active:scale-[0.97] before:absolute before:inset-x-4 before:top-0 before:h-[3px] before:rounded-b-full before:bg-primaria before:transition-transform before:duration-200 before:ease-[var(--ease-saida)] ${
                    atual ? "font-bold text-primaria before:scale-x-100" : "text-texto-suave before:scale-x-0"
                  }`}
                >
                  <span className="relative">
                    <Icone className="size-6" />
                    {a.novo && <SeloNovo className="absolute -top-2.5 left-[calc(100%-0.375rem)] z-10" />}
                  </span>
                  {a.rotulo}
                  {a.novo && <span className="sr-only"> (novo)</span>}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </>
  );
}
