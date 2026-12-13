"use client";

import { useEffect, useRef, useState } from "react";
import { BOTAO_CHEIO, BOTAO_CONTORNO } from "@/components/habilidades/botao-ligar";
import { IconeCelular, IconeCerto } from "@/components/icones";
import { guardarRespostaInstalar, mostrarCartaoInstalar } from "@/lib/instalar";
import { FolhaInstalar } from "./folha-instalar";
import { useInstalar } from "./use-instalar";

/**
 * Convite discreto para colocar a MEIva na tela inicial, no fim da conversa.
 * Só depois da primeira venda anotada; volta no máximo uma vez, 3 dias depois
 * (lib/instalar.ts). `calado`: há outra pergunta na tela, uma coisa por vez.
 */
export function CartaoInstalar({ primeiraVenda, calado }: { primeiraVenda: boolean; calado: boolean }) {
  const { estado, instalar, folhaAberta, fecharFolha } = useInstalar();
  /** A resposta fica escrita no lugar dos botões (nada some de repente). */
  const [resposta, setResposta] = useState<"instalou" | "depois" | null>(null);
  const respostaRef = useRef<HTMLParagraphElement>(null);

  // O botão tocado sai da tela: o foco vai para a frase que ficou no lugar.
  useEffect(() => {
    if (resposta) respostaRef.current?.focus();
  }, [resposta]);

  function responder(r: "instalou" | "depois") {
    guardarRespostaInstalar();
    setResposta(r);
  }

  if (!estado) return null;

  if (resposta) {
    return (
      <p ref={respostaRef} tabIndex={-1} className="mt-5 flex items-start gap-2 text-texto-suave outline-none">
        <IconeCerto className="mt-0.5 size-5 text-primaria" />
        {resposta === "instalou"
          ? "Pronto. O ícone da MEIva vai aparecer na tela do celular."
          : "Tudo bem. Quando quiser, está em Mais, em “Colocar na tela inicial”."}
      </p>
    );
  }

  if (calado || !mostrarCartaoInstalar(primeiraVenda, estado)) return null;

  return (
    <section
      aria-labelledby="instalar-cartao-titulo"
      className="mt-5 flex flex-col gap-3 rounded-apoio border border-borda bg-superficie px-4 py-4 sm:px-5"
    >
      <div>
        <h2 id="instalar-cartao-titulo" className="flex items-center gap-2 font-bold">
          <IconeCelular className="size-5 text-primaria" />
          Quer a MEIva na tela inicial?
        </h2>
        <p className="text-texto-suave">Ela vira um ícone no celular e abre com um toque.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={BOTAO_CHEIO}
          onClick={async () => {
            const r = await instalar();
            if (r !== "sem_pedido") responder(r === "aceitou" ? "instalou" : "depois");
          }}
        >
          {estado.temBotao ? "Instalar" : "Ver como"}
        </button>
        <button type="button" className={BOTAO_CONTORNO} onClick={() => responder("depois")}>
          Agora não
        </button>
      </div>
      <FolhaInstalar
        aberta={folhaAberta}
        estado={estado}
        onFechar={() => {
          fecharFolha();
          responder("depois");
        }}
      />
    </section>
  );
}
