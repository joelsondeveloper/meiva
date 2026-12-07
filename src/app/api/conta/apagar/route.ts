import { rotaDeApagar } from "@/lib/conta/rota";
import { rateLimitApagarConta } from "@/lib/rate-limit";

/**
 * POST /api/conta/apagar  { confirmo: true }
 * "Apagar minha conta": apaga a conta logada e todos os dados dela, de vez, e
 * encerra a sessão. O e-mail continua em convidados. 3 tentativas por hora.
 */
export async function POST(request: Request): Promise<Response> {
  return rotaDeApagar(
    request,
    rateLimitApagarConta,
    (conta) => conta.apagar(),
    "Não consegui apagar a conta agora. Tente de novo.",
  );
}
