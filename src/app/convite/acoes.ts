"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import {
  COOKIE_CONVITE,
  convitePassou,
  lerCodigoConvite,
  type MotivoConvite,
  type ResultadoConvite,
} from "@/lib/auth/codigo-convite";
import { portariaDaRequisicao } from "@/lib/auth/portaria";
import { PAGINA_ACEITE, PAGINA_ENTRAR } from "@/lib/auth/rotas";
import { rateLimitConvite } from "@/lib/rate-limit";

/** `vez` muda a cada tentativa: a mesma mensagem duas vezes seguidas também é anunciada. */
export type EstadoConvite = { motivo: MotivoConvite | null; codigo: string; vez: number };

/** Cabe o link inteiro do QR colado no campo. */
const MAX_TEXTO = 300;

/** "Entrar" da tela /convite: confere o código no banco e segue para o aceite dos termos. */
export async function resgatarConvite(anterior: EstadoConvite, form: FormData): Promise<EstadoConvite> {
  const bruto = form.get("codigo");
  const texto = (typeof bruto === "string" ? bruto : "").trim().slice(0, MAX_TEXTO);
  const recusar = (motivo: MotivoConvite): EstadoConvite => ({ motivo, codigo: texto, vez: anterior.vez + 1 });

  if (!texto) return recusar("vazio");
  const codigo = lerCodigoConvite(texto);
  if (!codigo) return recusar("invalido");

  const portaria = await portariaDaRequisicao();
  if (!portaria) redirect(PAGINA_ENTRAR);
  if (!rateLimitConvite.verificar(portaria.userId).ok) return recusar("limite");

  let resultado: ResultadoConvite;
  try {
    resultado = await portaria.resgatar(codigo);
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    return recusar("falha");
  }
  if (!convitePassou(resultado)) return recusar(resultado as MotivoConvite);

  (await cookies()).delete(COOKIE_CONVITE);
  redirect(PAGINA_ACEITE);
}
