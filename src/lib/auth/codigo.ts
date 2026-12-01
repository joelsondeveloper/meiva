import { MENSAGENS, type ResultadoEntrar } from "@/app/entrar/mensagens";
import { emailValido, estaConvidado } from "@/lib/auth/convite";
import { ipDaRequisicao, rateLimitCodigo } from "@/lib/rate-limit";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { criarClienteSupabase } from "@/lib/supabase/server";

/**
 * Entrada por código de 6 dígitos no e-mail (atrás de MEIVA_LOGIN_EMAIL).
 * Usado pelas rotas POST /auth/codigo e /auth/codigo/conferir.
 */

/**
 * Pede o código. Fora da lista, não envia nada e responde a mesma frase
 * neutra para qualquer e-mail fora da lista.
 */
export async function pedirCodigo(request: Request, emailBruto: unknown): Promise<ResultadoEntrar> {
  const email = emailValido(emailBruto);
  if (!email) return { ok: false, motivo: "email_invalido", mensagem: MENSAGENS.emailInvalido };

  const limite = rateLimitCodigo.verificar(ipDaRequisicao(request));
  if (!limite.ok) return { ok: false, motivo: "limite", mensagem: MENSAGENS.limite };

  try {
    if (!(await estaConvidado(getSupabaseAdminClient(), email))) {
      return { ok: false, motivo: "nao_liberado", mensagem: MENSAGENS.naoLiberado };
    }
    const supabase = await criarClienteSupabase();
    // A primeira entrada de um convidado cria a conta (o gatilho do banco confere a lista de novo).
    const { error } = await supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
    if (error) {
      if (error.status === 429) return { ok: false, motivo: "limite", mensagem: MENSAGENS.limite };
      console.error("Falha ao enviar o código:", error.message);
      return { ok: false, motivo: "falha", mensagem: MENSAGENS.falhaEnvio };
    }
    return { ok: true };
  } catch (e) {
    console.error("Falha ao enviar o código:", e instanceof Error ? e.message : e);
    return { ok: false, motivo: "falha", mensagem: MENSAGENS.falhaEnvio };
  }
}

/** Confere o código. Certo: a sessão fica gravada nos cookies da resposta. */
export async function conferirCodigo(emailBruto: unknown, codigoBruto: unknown): Promise<ResultadoEntrar> {
  const email = emailValido(emailBruto);
  const codigo = typeof codigoBruto === "string" ? codigoBruto.replace(/\D/g, "") : "";
  if (!email || codigo.length !== 6) return { ok: false, motivo: "codigo", mensagem: MENSAGENS.codigoErrado };

  try {
    const supabase = await criarClienteSupabase();
    const { error } = await supabase.auth.verifyOtp({ email, token: codigo, type: "email" });
    if (error) {
      if (error.status === 429) return { ok: false, motivo: "limite", mensagem: MENSAGENS.limite };
      return { ok: false, motivo: "codigo", mensagem: MENSAGENS.codigoErrado };
    }
    return { ok: true };
  } catch (e) {
    console.error("Falha ao conferir o código:", e instanceof Error ? e.message : e);
    return { ok: false, motivo: "falha", mensagem: MENSAGENS.falhaEnvio };
  }
}

const STATUS: Record<Exclude<ResultadoEntrar, { ok: true }>["motivo"], number> = {
  email_invalido: 400,
  codigo: 400,
  nao_liberado: 403,
  limite: 429,
  falha: 502,
};

/** Resultado em JSON: 200 { ok: true } ou 4xx/5xx { error }. */
export function respostaEntrar(r: ResultadoEntrar): Response {
  return r.ok ? Response.json({ ok: true }) : Response.json({ error: r.mensagem }, { status: STATUS[r.motivo] });
}

/** 404 quando a entrada por e-mail está desligada: a rota "não existe". */
export const respostaDesligado = () => Response.json({ error: "Não encontrado." }, { status: 404 });
