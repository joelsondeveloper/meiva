"use client";

import { useState } from "react";
import { BOTAO_CONTORNO } from "@/components/habilidades/botao-ligar";
import { IconeCelular } from "@/components/icones";
import { FolhaInstalar } from "./folha-instalar";
import { useInstalar } from "./use-instalar";

/**
 * Item fixo do menu Mais. Some quando a MEIva já foi aberta pelo ícone: pelo
 * CSS (display-mode), para não piscar, e pelo estado, para iPhone antigo.
 */
export function SecaoInstalar() {
  const { estado, instalar, folhaAberta, fecharFolha } = useInstalar();
  const [instalou, setInstalou] = useState(false);
  if (estado?.instalado) return null;

  return (
    <section aria-labelledby="instalar-titulo" className="[@media(display-mode:standalone)]:hidden">
      <h2 id="instalar-titulo" className="text-xl font-bold">
        Colocar na tela inicial
      </h2>
      <p className="mt-1 max-w-prose text-texto-suave">
        A MEIva vira um ícone no celular e abre com um toque, como os outros apps.
      </p>
      <button
        type="button"
        className={`${BOTAO_CONTORNO} mt-3`}
        onClick={async () => setInstalou((await instalar()) === "aceitou")}
      >
        <IconeCelular className="size-5" />
        {estado?.temBotao ? "Instalar" : "Ver como"}
      </button>
      <p role="status" className="mt-2 empty:hidden">
        {instalou && "Pronto. O ícone da MEIva vai aparecer na tela do celular."}
      </p>
      <FolhaInstalar aberta={folhaAberta} estado={estado} onFechar={fecharFolha} />
    </section>
  );
}
