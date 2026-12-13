"use client";

import { useState, useSyncExternalStore } from "react";
import { assinarInstalar, estadoInstalarNoServidor, lerEstadoInstalar, pedirInstalacao } from "@/lib/instalar";

/**
 * O que os dois lugares (cartão da conversa e menu Mais) têm em comum: com o
 * pedido do navegador pronto, um toque instala; senão, abre o passo a passo.
 */
export function useInstalar() {
  const estado = useSyncExternalStore(assinarInstalar, lerEstadoInstalar, estadoInstalarNoServidor);
  const [folha, setFolha] = useState(false);

  async function instalar() {
    const resultado = await pedirInstalacao();
    if (resultado === "sem_pedido") setFolha(true);
    return resultado;
  }

  return { estado, instalar, folhaAberta: folha, fecharFolha: () => setFolha(false) };
}
