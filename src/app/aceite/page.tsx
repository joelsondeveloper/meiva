import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense, type ComponentType, type ReactNode } from "react";
import { BotaoSair } from "@/components/auth/botao-sair";
import { AjudaWhatsApp } from "@/components/entrada/ajuda";
import { ContaAtual, TelaDeEntrada } from "@/components/entrada/moldura";
import { IconeAbrirFora, IconeAlerta, IconeBaixar, IconeExtrato, IconeMicrofone } from "@/components/icones";
import { portariaDaRequisicao } from "@/lib/auth/portaria";
import { PAGINA_ENTRAR } from "@/lib/auth/rotas";
import { oQueMudou } from "@/lib/legal/versoes";
import { FormAceite } from "./form-aceite";

export const metadata: Metadata = {
  title: "Antes de começar",
  description: "O que a MEIva guarda e as regras do teste, em poucas linhas.",
  robots: { index: false },
};

/** No máximo 5 itens. Cada um tem que bater com /termos e /privacidade. */
const RESUMO: { Icone: ComponentType<{ className?: string }>; texto: ReactNode }[] = [
  { Icone: IconeExtrato, texto: <>A MEIva guarda o que você anota, o seu nome e o seu <span className="whitespace-nowrap">e-mail</span>.</> },
  { Icone: IconeMicrofone, texto: "O seu áudio vira texto. A gravação não fica guardada." },
  {
    Icone: IconeAbrirFora,
    texto: "O que você fala ou escreve passa por serviços de inteligência artificial fora do Brasil, para entender o que você disse.",
  },
  {
    Icone: IconeBaixar,
    texto: (
      <>
        Você pode baixar ou apagar tudo quando quiser, em <strong>Mais &gt; Seus dados</strong>.
      </>
    ),
  },
  { Icone: IconeAlerta, texto: "É um teste grátis e pode ter erros. Confira sempre os valores." },
];

/** Aceite dos Termos: depois do convite e antes das boas-vindas. Volta a aparecer quando a versão muda. */
export default function PaginaAceite() {
  return (
    <TelaDeEntrada>
      <Suspense fallback={<h1 className="text-3xl font-bold">Antes de começar</h1>}>
        <Conteudo />
      </Suspense>
    </TelaDeEntrada>
  );
}

async function Conteudo() {
  const portaria = await portariaDaRequisicao();
  if (!portaria) redirect(PAGINA_ENTRAR);
  const mudancas = oQueMudou((await portaria.situacao()).aceites);
  return (
    <>
      <h1 className="text-3xl font-bold">{mudancas ? "Os termos mudaram" : "Antes de começar"}</h1>
      {mudancas && mudancas.length > 0 && (
        <section aria-labelledby="mudou" className="rounded-apoio border border-borda bg-superficie p-4">
          <h2 id="mudou" className="text-xl font-bold">
            O que mudou
          </h2>
          <ul className="mt-2 flex list-disc flex-col gap-2 pl-6">
            {mudancas.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        </section>
      )}
      <ul className="flex flex-col gap-3">
        {RESUMO.map(({ Icone, texto }, i) => (
          <li key={i} className="flex items-start gap-3">
            <Icone className="mt-0.5 size-6 text-primaria" />
            <span>{texto}</span>
          </li>
        ))}
      </ul>
      <FormAceite />
      <ContaAtual email={portaria.email} sair={<BotaoSair />} />
      <div className="-mt-4 -ml-2 pb-4">
        <AjudaWhatsApp mensagem="Oi! Tenho uma dúvida sobre os Termos da MEIva.">Tem dúvida? Fale no WhatsApp</AjudaWhatsApp>
      </div>
    </>
  );
}
