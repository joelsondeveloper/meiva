import { NextResponse, type NextRequest } from "next/server";
import { ehApi, PAGINA_ENTRAR, ROTAS_PUBLICAS } from "@/lib/auth/rotas";
import { cenarioDemoAtivo } from "@/lib/dados/modo-demo";
import { atualizarSessao, copiarSessao } from "@/lib/supabase/sessao-proxy";

/**
 * Proxy (o antigo middleware.ts; renomeado no Next 16). Roda antes de toda
 * página e de toda rota /api:
 *
 *   1. arquivos da marca (ARQUIVOS_PUBLICOS): passam direto;
 *   2. renova a sessão do Supabase e descobre quem está logado;
 *   3. rotas públicas (ROTAS_PUBLICAS, caminhos exatos): passam; /entrar com
 *      sessão vai para a Conversa;
 *   4. o resto exige sessão: API responde 401 em JSON, página vai para /entrar.
 *
 * Só no `next dev` com MEIVA_DADOS_DEMO o login é pulado (ver modo-demo.ts).
 */

/**
 * Arquivos públicos da marca, liberados SEM login: o navegador busca o favicon,
 * o manifesto e os ícones sem cookies, e o WhatsApp/as redes buscam a
 * imagem de compartilhamento sem login. Nem consultam o Supabase.
 * Lista de caminhos exatos (sem prefixo nem curinga): nenhuma página e
 * nenhuma rota /api pode entrar aqui.
 * Os três primeiros são convenções de src/app; os demais estão em public/.
 */
export const ARQUIVOS_PUBLICOS: ReadonlySet<string> = new Set([
  "/favicon.ico",
  "/icon.svg",
  "/apple-icon.png",
  "/manifest.webmanifest",
  "/icon-192.png",
  "/icon-512.png",
  "/icon-maskable-192.png",
  "/icon-maskable-512.png",
  "/og-image.png",
]);

export async function proxy(request: NextRequest): Promise<NextResponse> {
  const caminho = request.nextUrl.pathname;
  if (ARQUIVOS_PUBLICOS.has(caminho)) return NextResponse.next();

  if (cenarioDemoAtivo()) return NextResponse.next();

  const { resposta, userId } = await atualizarSessao(request);

  if (ROTAS_PUBLICAS.has(caminho)) {
    if (caminho === PAGINA_ENTRAR && userId && request.method === "GET") {
      return copiarSessao(resposta, NextResponse.redirect(new URL("/", request.url)));
    }
    return resposta;
  }

  if (userId) return resposta;

  if (ehApi(caminho)) {
    return copiarSessao(
      resposta,
      NextResponse.json({ error: "Entre na sua conta para continuar." }, { status: 401 }),
    );
  }

  // 303 num POST (ex.: server action com a sessão vencida) vira GET em /entrar.
  const status = request.method === "GET" || request.method === "HEAD" ? 307 : 303;
  return copiarSessao(resposta, NextResponse.redirect(new URL(PAGINA_ENTRAR, request.url), status));
}

export const config = {
  // Tudo, menos os arquivos estáticos do Next e o favicon.
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
