import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { Marca } from "@/components/marca";
import { loginPorEmailLigado } from "@/lib/auth/login-email";
import { AvisoContaApagada } from "./aviso-conta-apagada";
import { FormEntrar } from "./form-entrar";

export const metadata: Metadata = {
  title: "Entrar",
  description: "Entre na MEIva com a sua conta Google.",
};

/**
 * Tela de entrada (rota pública). Uma coluna estreita no meio da tela, em
 * qualquer largura: a marca, uma frase e o formulário. Sem barra de abas.
 */
export default function PaginaEntrar() {
  return (
    <main className="flex min-h-dvh flex-col items-center px-4 pt-[max(2.5rem,env(safe-area-inset-top))] pb-10 sm:justify-center sm:py-12">
      <div className="w-full max-w-md">
        <div className="flex flex-col items-center gap-3 text-center">
          <Marca className="h-8" />
          <p className="text-texto-suave">O caixa do seu negócio numa conversa.</p>
        </div>
        <Suspense fallback={null}>
          <AvisoContaApagada />
        </Suspense>
        <section className="mt-8 rounded-bloco border border-borda bg-superficie p-5 min-[360px]:p-6 sm:p-8">
          <Suspense fallback={null}>
            <Formulario />
          </Suspense>
        </section>
      </div>
    </main>
  );
}

/** Lê MEIVA_LOGIN_EMAIL na hora do pedido (não no build): ligar/desligar não exige rebuild do código. */
async function Formulario() {
  await connection();
  return <FormEntrar comEmail={loginPorEmailLigado()} />;
}
