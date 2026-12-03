import { rotaDeHabilidades } from "@/lib/habilidades/rota";

/**
 * GET /api/perfil
 * 200 { perfil, habilidades, legado }: boas-vindas (passo, nome), marcos,
 * preferências e cada função pronta (ligada, selo "Novo", aba).
 * 401 sem sessão · 500 falha no banco
 */
export async function GET(request: Request): Promise<Response> {
  return rotaDeHabilidades(request, async () => undefined, { comLimite: false, comCorpo: false });
}
