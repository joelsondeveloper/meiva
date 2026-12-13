import type { ReactNode } from "react";
import { IconeMensagem } from "@/components/icones";
import { emDesenvolvimento, linkDeAjuda } from "@/lib/config/contato";

/** Lembrete de configuração: só aparece no `next dev`. Em produção, nada. */
export function Preencher({ variavel }: { variavel: string }) {
  if (!emDesenvolvimento()) return null;
  return (
    <span className="inline-block rounded-selo border border-dashed border-erro px-2 text-erro">
      Falta preencher {variavel}
    </span>
  );
}

/**
 * Link para falar com uma pessoa no WhatsApp, com a mensagem já escrita.
 * Sem NEXT_PUBLIC_MEIVA_WHATSAPP_AJUDA some (ou avisa, no desenvolvimento).
 */
export function AjudaWhatsApp({
  mensagem,
  className = "",
  children,
}: {
  mensagem: string;
  className?: string;
  children: ReactNode;
}) {
  const link = linkDeAjuda(mensagem);
  if (!link) return <Preencher variavel="NEXT_PUBLIC_MEIVA_WHATSAPP_AJUDA" />;
  return (
    <a
      href={link}
      target="_blank"
      rel="noopener noreferrer"
      className={`inline-flex min-h-12 items-center gap-2 rounded-controle px-2 text-primaria underline underline-offset-4 hover:bg-superficie ${className}`}
    >
      <IconeMensagem className="size-5" />
      <span>{children}</span>
    </a>
  );
}
