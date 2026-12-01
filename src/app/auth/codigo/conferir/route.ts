import { conferirCodigo, respostaDesligado, respostaEntrar } from "@/lib/auth/codigo";
import { loginPorEmailLigado } from "@/lib/auth/login-email";

/**
 * POST /auth/codigo/conferir  (rota pública; só existe com MEIVA_LOGIN_EMAIL ligado)
 * Corpo: { "email": "maria@gmail.com", "codigo": "123456" }
 * 200 { ok: true } e os cookies da sessão · 400 "Código errado ou vencido. Peça um novo."
 * 429 muitas tentativas · 502 falha · 404 entrada por e-mail desligada
 */
export async function POST(request: Request): Promise<Response> {
  if (!loginPorEmailLigado()) return respostaDesligado();
  const corpo = (await request.json().catch(() => null)) as { email?: unknown; codigo?: unknown } | null;
  return respostaEntrar(await conferirCodigo(corpo?.email, corpo?.codigo));
}
