import Link from "next/link";
import type { ComponentType } from "react";
import { IconeAvancar, IconeExtrato, IconeSaida, IconeSaldo } from "@/components/icones";
import type { Visao } from "@/lib/habilidades/servico";

type Atalho = { href: string; rotulo: string; frase: string; Icone: ComponentType<{ className?: string }> };

/**
 * Telas sem aba própria (a barra do celular já tem 5): Meu MEI sempre (é onde
 * se informa o CNPJ), Contas do mês se ligada, e o Extrato.
 */
export function atalhosDe(visao: Visao): Atalho[] {
  const ligada = (id: string) => visao.habilidades.some((h) => h.id === id && h.ligada);
  return [
    { href: "/mei", rotulo: "Meu MEI", frase: "CNPJ, limite de faturamento e DAS", Icone: IconeSaldo },
    ...(ligada("contas")
      ? [{ href: "/contas", rotulo: "Contas do mês", frase: "O que vence, o que atrasou e o que já pagou", Icone: IconeSaida }]
      : []),
    { href: "/extrato", rotulo: "Extrato", frase: "Tudo o que você anotou, dia por dia", Icone: IconeExtrato },
  ];
}

/** Mais > "Atalhos": linhas grandes, ícone + nome + seta, no topo da tela. */
export function Atalhos({ visao }: { visao: Visao }) {
  return (
    <section aria-labelledby="atalhos-titulo">
      <h2 id="atalhos-titulo" className="text-xl font-bold">
        Atalhos
      </h2>
      <ul className="mt-3 flex flex-col overflow-hidden rounded-apoio border border-borda-forte">
        {atalhosDe(visao).map(({ href, rotulo, frase, Icone }) => (
          <li key={href} className="border-b border-borda last:border-b-0">
            <Link
              href={href}
              className="flex min-h-16 items-center gap-4 px-4 py-3 transition-colors duration-150 hover:bg-superficie"
            >
              <Icone className="size-7 shrink-0 text-primaria" />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-lg font-bold">{rotulo}</span>
                <span className="text-texto-suave">{frase}</span>
              </span>
              <IconeAvancar className="size-6 shrink-0" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
