import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

/**
 * Beta fechado: só e-mails da tabela convidados conseguem entrar.
 *
 * A regra vale em dois lugares:
 *   1. aqui, no servidor, ANTES de pedir o código (quem não está na lista vê
 *      "Este e-mail ainda não foi liberado para o teste." e nada é enviado);
 *   2. no banco, no gatilho de auth.users (migração 0003), que barra a criação
 *      de qualquer usuário fora da lista, inclusive pelo Google.
 */

/** Minúsculas e sem espaços nas pontas: é assim que convidados guarda. */
export function normalizarEmail(email: string): string {
  return email.trim().toLowerCase();
}

const EmailSchema = z.email().max(254);

/** E-mail normalizado se for válido, ou null. */
export function emailValido(bruto: unknown): string | null {
  if (typeof bruto !== "string") return null;
  const email = normalizarEmail(bruto);
  return EmailSchema.safeParse(email).success ? email : null;
}

/** Consulta a lista (com a service_role: convidados é fechada para os outros papéis). */
export async function estaConvidado(admin: SupabaseClient, email: string): Promise<boolean> {
  const { data, error } = await admin
    .from("convidados")
    .select("email")
    .eq("email", normalizarEmail(email))
    .maybeSingle();
  if (error) throw new Error(`Falha ao conferir convite: ${error.message}`, { cause: error });
  return data !== null;
}
