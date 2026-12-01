import { pedirCodigo, respostaDesligado, respostaEntrar } from "@/lib/auth/codigo";
import { loginPorEmailLigado } from "@/lib/auth/login-email";

/**
 * POST /auth/codigo  (rota pública; só existe com MEIVA_LOGIN_EMAIL ligado)
 * Corpo: { "email": "maria@gmail.com" }
 * 200 { ok: true } código enviado · 400 e-mail inválido
 * 403 "Este e-mail ainda não foi liberado para o teste." (nada é enviado)
 * 429 muitas tentativas · 502 falha no envio · 404 entrada por e-mail desligada
 */
export async function POST(request: Request): Promise<Response> {
  if (!loginPorEmailLigado()) return respostaDesligado();
  const corpo = (await request.json().catch(() => null)) as { email?: unknown } | null;
  return respostaEntrar(await pedirCodigo(request, corpo?.email));
}
