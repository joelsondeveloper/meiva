import type { ReactNode } from "react";
import { AjudaWhatsApp, Preencher } from "@/components/entrada/ajuda";
import { Marca } from "@/components/marca";
import { contatoEmail, controladorNome, whatsappAjuda } from "@/lib/config/contato";
import { DOCUMENTOS, type Documento } from "@/lib/legal/versoes";
import { BotaoVoltar } from "./navegacao-legal";

const porExtenso = new Intl.DateTimeFormat("pt-BR", { dateStyle: "long", timeZone: "UTC" });

/** Moldura de /termos e /privacidade: uma coluna de leitura, com a versão e a data no topo. */
export function DocumentoLegal({
  documento,
  titulo,
  abertura,
  children,
}: {
  documento: Documento;
  titulo: string;
  abertura: ReactNode;
  children: ReactNode;
}) {
  const { versao, data } = DOCUMENTOS[documento];
  return (
    <main className="mx-auto w-full max-w-2xl px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(3rem,env(safe-area-inset-bottom))] sm:px-6 sm:pt-8">
      <div className="flex min-h-12 flex-wrap items-center justify-between gap-x-4">
        <BotaoVoltar />
        <Marca className="h-6" />
      </div>
      <h1 className="mt-6 text-3xl font-bold sm:text-4xl">{titulo}</h1>
      <p className="mt-2 text-texto-suave">
        Versão {versao}, de <time dateTime={data}>{porExtenso.format(new Date(`${data}T00:00:00Z`))}</time>.
      </p>
      <div className="mt-4 text-lg">{abertura}</div>
      <div className="mt-2 flex flex-col">{children}</div>
      <div className="mt-10 border-t border-borda pt-4">
        <BotaoVoltar />
      </div>
    </main>
  );
}

export function Secao({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className="text-xl font-bold">{titulo}</h2>
      <div className="mt-2 flex flex-col gap-3">{children}</div>
    </section>
  );
}

export function Lista({ children }: { children: ReactNode }) {
  return <ul className="flex list-disc flex-col gap-2 pl-6 marker:text-texto-suave">{children}</ul>;
}

/**
 * Quem responde pela MEIva. Sem MEIVA_CONTROLADOR_NOME a frase fica sem o nome
 * em produção (e avisa no desenvolvimento).
 */
export function Responsavel() {
  const nome = controladorNome();
  return nome ? <strong>{nome}</strong> : <Preencher variavel="MEIVA_CONTROLADOR_NOME" />;
}

/** Canais de contato configurados. Sem nenhum, não aparece nada em produção. */
export function Contato({ assunto }: { assunto: string }) {
  const email = contatoEmail();
  return (
    <>
      {email ? (
        <p>
          E-mail:{" "}
          <a href={`mailto:${email}`} className="break-words text-primaria underline underline-offset-4">
            {email}
          </a>
        </p>
      ) : (
        <Preencher variavel="MEIVA_CONTATO_EMAIL" />
      )}
      {whatsappAjuda() && (
        <div className="-ml-2">
          <AjudaWhatsApp mensagem={`Oi! Quero falar sobre ${assunto}.`}>Falar no WhatsApp</AjudaWhatsApp>
        </div>
      )}
    </>
  );
}
