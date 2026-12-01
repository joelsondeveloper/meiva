import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { urlSupabase } from "./env";

/**
 * Cliente Supabase com a chave service_role, que IGNORA o RLS.
 *
 * Só para o que NÃO pertence a uma pessoa: conferir a lista de convidados e
 * contar a cota diária (uso_diario). Os lançamentos NUNCA passam por aqui:
 * eles usam o cliente com o login da pessoa (./server.ts), para o RLS valer.
 *
 * Nunca importe em componente "use client" e nunca exponha a chave com
 * prefixo NEXT_PUBLIC_.
 */
export function getSupabaseAdminClient(): SupabaseClient {
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceRoleKey) {
    throw new Error("SUPABASE_SERVICE_ROLE_KEY não definida (veja .env.example).");
  }
  return createClient(urlSupabase(), serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
