import type { Metadata } from "next";
import { headers } from "next/headers";
import { Suspense, type ComponentType } from "react";
import { Abertura } from "@/components/entrada/abertura";
import { AjudaWhatsApp } from "@/components/entrada/ajuda";
import { AvisoNavegador } from "@/components/entrada/aviso-navegador";
import { BotaoGoogle } from "@/components/entrada/botao-google";
import { IconeDoApp } from "@/components/entrada/icone-do-app";
import { RodapeLegal } from "@/components/entrada/rodape-legal";
import { IconeMensagem, IconeMicrofone, IconeResumo } from "@/components/icones";
import { Marca } from "@/components/marca";
import { lerCodigoConvite } from "@/lib/auth/codigo-convite";
import { navegadorEmbutido } from "@/lib/navegador";

// Título, descrição e imagem de compartilhamento vêm do layout: são os da marca.
export const metadata: Metadata = { alternates: { canonical: "/" } };

const O_QUE_FAZ: { Icone: ComponentType<{ className?: string }>; texto: string }[] = [
  { Icone: IconeMicrofone, texto: "Anota sua venda falando ou escrevendo." },
  { Icone: IconeResumo, texto: "Mostra quanto entrou e quem te deve." },
  { Icone: IconeMensagem, texto: "Cobra o fiado pelo WhatsApp." },
];

/**
 * Página inicial pública: uma tela só, e o caminho mais curto até o chat.
 * Quem já tem sessão nem passa por aqui (o proxy manda para a Conversa).
 *
 * Celular: uma coluna. Computador: a apresentação à esquerda e a entrada à
 * direita. Tudo é estático, menos o bloco de entrada, que lê o user agent.
 */
export default function PaginaInicial({ searchParams }: PageProps<"/">) {
  return (
    <div className="flex min-h-dvh flex-col px-4 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:px-6">
      <Abertura />
      <main className="mx-auto grid w-full max-w-md flex-1 content-center gap-6 lg:max-w-5xl lg:grid-cols-[1.15fr_1fr] lg:items-center lg:gap-16">
        <div className="flex flex-col gap-5 lg:gap-7">
          {/* Empilhados: lado a lado, o M apareceria duas vezes (docs/marca/guia.md). */}
          <div className="flex flex-col items-start gap-3">
            <IconeDoApp className="size-14 lg:size-20" />
            <Marca className="h-7 lg:h-9" />
          </div>
          <h1 className="text-3xl font-bold min-[360px]:text-4xl lg:text-5xl">O caixa do seu negócio numa conversa.</h1>
          <ul className="flex flex-col gap-3 lg:text-lg">
            {O_QUE_FAZ.map(({ Icone, texto }) => (
              <li key={texto} className="flex items-start gap-3">
                <Icone className="mt-0.5 size-6 text-primaria" />
                <span>{texto}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="flex flex-col gap-4 lg:rounded-bloco lg:border lg:border-borda lg:bg-superficie lg:p-8">
          <p className="self-start rounded-selo bg-primaria-suave px-3 py-1 font-bold text-primaria">Grátis durante o teste</p>
          {/* O lugar do botão fica guardado: nada pula quando ele chega. */}
          <Suspense fallback={<div className="h-14" />}>
            <Entrada searchParams={searchParams} />
          </Suspense>
          <div className="-ml-2 flex">
            <AjudaWhatsApp mensagem="Oi! Preciso de ajuda para entrar na MEIva.">Precisa de ajuda? Fale no WhatsApp</AjudaWhatsApp>
          </div>
        </div>
      </main>
      <RodapeLegal />
    </div>
  );
}

async function Entrada({ searchParams }: { searchParams: PageProps<"/">["searchParams"] }) {
  const embutido = navegadorEmbutido((await headers()).get("user-agent"));
  if (!embutido) return <BotaoGoogle />;
  return (
    <>
      <AvisoNavegador navegador={embutido} codigo={lerCodigoConvite((await searchParams).convite)} />
      <BotaoGoogle principal={false} />
    </>
  );
}
