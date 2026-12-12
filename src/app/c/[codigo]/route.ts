import { NextResponse } from "next/server";
import { COOKIE_CONVITE, lerCodigoConvite, opcoesDoCookieConvite } from "@/lib/auth/codigo-convite";
import { portariaDaRequisicao, resgatarDoLink } from "@/lib/auth/portaria";
import { PAGINA_INICIAL } from "@/lib/auth/rotas";
import { navegadorEmbutido } from "@/lib/navegador";

/**
 * GET /c/<CODIGO>  (rota pública): o link do QR do evento.
 *
 * Sem sessão: guarda o código num cookie de 1 dia e manda para a página
 * inicial; na volta do Google o /auth/callback resgata sozinho. Nada é
 * conferido aqui, então o link não serve para testar códigos.
 * Com sessão: resgata na hora.
 *
 * Dentro do WhatsApp ou do Instagram o cookie ficaria preso naquele app quando
 * a pessoa abrisse a página no navegador. Por isso, ali, o código também vai no
 * endereço ("/?convite=…"): é ele que o "Abrir no navegador" leva, e o proxy
 * traz a pessoa de volta para cá.
 */
export async function GET(request: Request, { params }: RouteContext<"/c/[codigo]">): Promise<Response> {
  const origem = new URL(request.url).origin;
  const codigo = lerCodigoConvite((await params).codigo);
  if (!codigo) return NextResponse.redirect(new URL(PAGINA_INICIAL, origem));

  const portaria = await portariaDaRequisicao();
  if (portaria) {
    const r = await resgatarDoLink(portaria, codigo);
    const resposta = NextResponse.redirect(new URL(r.destino, origem));
    if (r.resolvido) resposta.cookies.delete(COOKIE_CONVITE);
    else resposta.cookies.set(COOKIE_CONVITE, codigo, opcoesDoCookieConvite());
    return resposta;
  }

  const embutido = navegadorEmbutido(request.headers.get("user-agent"));
  const resposta = NextResponse.redirect(new URL(embutido ? `/?convite=${codigo}` : PAGINA_INICIAL, origem));
  resposta.cookies.set(COOKIE_CONVITE, codigo, opcoesDoCookieConvite());
  resposta.headers.set("cache-control", "no-store");
  return resposta;
}
