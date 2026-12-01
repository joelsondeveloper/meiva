"use client";

import { useFormStatus } from "react-dom";
import { CHAVE_STORAGE_PIX } from "@/components/fiados/cobrar-whatsapp";
import { IconeSair } from "@/components/icones";
import { sair } from "@/lib/auth/acoes";
import { limparConversa } from "@/lib/chat/conversa";

/**
 * Botão "Sair" (cabeçalho do celular e barra lateral do computador).
 * Antes de sair, limpa o que a conta deixou no aparelho: a conversa da aba e
 * a chave Pix. Assim, quem entrar depois no mesmo celular não vê nada disso.
 */
export function BotaoSair({ className = "" }: { className?: string }) {
  return (
    <form
      action={sair}
      onSubmit={() => {
        limparConversa();
        try {
          window.localStorage.removeItem(CHAVE_STORAGE_PIX);
        } catch {
          // sem storage: nada a limpar
        }
      }}
    >
      <Botao className={className} />
    </form>
  );
}

function Botao({ className }: { className: string }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      aria-busy={pending || undefined}
      className={`flex min-h-12 items-center gap-2 rounded-controle px-3 text-texto-suave transition-colors duration-150 hover:bg-fundo hover:text-texto aria-busy:cursor-wait ${className}`}
    >
      <IconeSair className="size-5" />
      {pending ? "Saindo…" : "Sair"}
    </button>
  );
}
