import { rotaDeApagar } from "@/lib/conta/rota";
import { rateLimitZerar } from "@/lib/rate-limit";

/**
 * POST /api/conta/zerar  { confirmo: true }
 * "Começar do zero": apaga todos os dados da conta logada, de verdade, e
 * mantém a conta e o login. 3 tentativas por hora por pessoa.
 */
export async function POST(request: Request): Promise<Response> {
  return rotaDeApagar(request, rateLimitZerar, (conta) => conta.zerar(), "Não consegui apagar agora. Tente de novo.");
}
