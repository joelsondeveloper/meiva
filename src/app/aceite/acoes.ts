"use server";

import { redirect } from "next/navigation";
import { portariaDaRequisicao } from "@/lib/auth/portaria";
import { PAGINA_ACEITE, PAGINA_CONVERSA, PAGINA_ENTRAR } from "@/lib/auth/rotas";
import { DOCUMENTOS, NOMES_DOCUMENTOS } from "@/lib/legal/versoes";

export type EstadoAceite = { erro: string | null };

/** "Continuar" da tela /aceite: grava o aceite das versões que a pessoa acabou de ver. */
export async function aceitarTermos(_anterior: EstadoAceite, form: FormData): Promise<EstadoAceite> {
  if (form.get("aceito") !== "sim") return { erro: "Marque a caixa para continuar." };
  // A tela ficou aberta e os textos mudaram: mostra de novo, em vez de gravar uma versão que ela não viu.
  if (NOMES_DOCUMENTOS.some((d) => form.get(d) !== DOCUMENTOS[d].versao)) redirect(PAGINA_ACEITE);

  const portaria = await portariaDaRequisicao();
  if (!portaria) redirect(PAGINA_ENTRAR);
  try {
    await portaria.aceitar();
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    return { erro: "Não consegui salvar agora. Confira a internet e tente de novo." };
  }
  redirect(PAGINA_CONVERSA);
}
