import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { BotaoSair } from "@/components/auth/botao-sair";
import { AjudaWhatsApp } from "@/components/entrada/ajuda";
import { ContaAtual, TelaDeEntrada } from "@/components/entrada/moldura";
import { motivoConvite } from "@/lib/auth/codigo-convite";
import { codigoGuardado, portariaDaRequisicao } from "@/lib/auth/portaria";
import { PAGINA_ENTRAR } from "@/lib/auth/rotas";
import { FormConvite } from "./form-convite";

export const metadata: Metadata = {
  title: "Convite",
  description: "Digite o código do convite para usar a MEIva.",
  robots: { index: false },
};

/**
 * Quem entrou com o Google e ainda não foi liberado para o teste. Quem chegou
 * pelo QR não passa aqui: o código é resgatado sozinho na volta do Google.
 */
export default function PaginaConvite({ searchParams }: PageProps<"/convite">) {
  return (
    <TelaDeEntrada>
      <div>
        <h1 className="text-3xl font-bold">Digite o código do convite</h1>
        <p className="mt-2 text-lg text-texto-suave">A MEIva está em teste. Com o código, você usa de graça.</p>
      </div>
      <Suspense fallback={<div className="min-h-96" />}>
        <Conteudo searchParams={searchParams} />
      </Suspense>
    </TelaDeEntrada>
  );
}

async function Conteudo({ searchParams }: { searchParams: PageProps<"/convite">["searchParams"] }) {
  const portaria = await portariaDaRequisicao();
  if (!portaria) redirect(PAGINA_ENTRAR);
  const motivo = motivoConvite((await searchParams).motivo);
  return (
    <>
      <FormConvite codigo={(await codigoGuardado()) ?? ""} motivo={motivo} />
      <div className="-ml-2">
        <AjudaWhatsApp mensagem="Oi! Quero testar a MEIva e não tenho o código do convite.">
          Não tenho código: fale comigo no WhatsApp
        </AjudaWhatsApp>
      </div>
      <ContaAtual email={portaria.email} sair={<BotaoSair />} />
    </>
  );
}
