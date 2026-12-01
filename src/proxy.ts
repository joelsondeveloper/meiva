import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { ehApi, PAGINA_ENTRAR, ROTAS_PUBLICAS } from "@/lib/auth/rotas";
import { cenarioDemoAtivo } from "@/lib/dados/modo-demo";
import { atualizarSessao, copiarSessao } from "@/lib/supabase/sessao-proxy";

/**
 * Proxy (o antigo middleware.ts; renomeado no Next 16). Roda antes de toda
 * página e de toda rota /api:
 *
 *   1. arquivos da marca (ARQUIVOS_PUBLICOS): passam direto;
 *   2. (transição) HTTP Basic com APP_PASSWORD, se configurada;
 *   3. renova a sessão do Supabase e descobre quem está logado;
 *   4. rotas públicas (ROTAS_PUBLICAS, caminhos exatos): passam; /entrar com
 *      sessão vai para a Conversa;
 *   5. o resto exige sessão: API responde 401 em JSON, página vai para /entrar.
 *
 * Só no `next dev` com MEIVA_DADOS_DEMO o login é pulado (ver modo-demo.ts).
 */

const hash = (s: string) => createHash("sha256").update(s).digest();

/** Comparação em tempo constante (hash antes, para tamanhos iguais). */
function senhaConfere(recebida: string, esperada: string): boolean {
  return timingSafeEqual(hash(recebida), hash(esperada));
}

/** Senha do header "Authorization: Basic base64(usuario:senha)", ou null. */
export function senhaDoHeader(authorization: string | null): string | null {
  const [esquema, credenciais] = authorization?.trim().split(/\s+/) ?? [];
  if (esquema?.toLowerCase() !== "basic" || !credenciais) return null;
  let decodificado: string;
  try {
    decodificado = Buffer.from(credenciais, "base64").toString("utf8");
  } catch {
    return null;
  }
  const separador = decodificado.indexOf(":");
  return separador === -1 ? null : decodificado.slice(separador + 1);
}

/**
 * Arquivos públicos da marca, liberados SEM senha: o navegador busca o favicon,
 * o manifesto e os ícones sem credenciais, e o WhatsApp/as redes buscam a
 * imagem de compartilhamento sem credenciais. Lista de caminhos exatos (sem
 * prefixo nem curinga): nenhuma página e nenhuma rota /api pode entrar aqui.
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

  const esperada = process.env.APP_PASSWORD;
  if (esperada) {
    const recebida = senhaDoHeader(request.headers.get("authorization"));
    if (recebida === null || !senhaConfere(recebida, esperada)) return pedirSenha();
  }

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

function pedirSenha(): NextResponse {
  return new NextResponse("Acesso restrito. Informe a senha do MEIva.", {
    status: 401,
    headers: {
      "www-authenticate": 'Basic realm="MEIva", charset="UTF-8"',
      "content-type": "text/plain; charset=utf-8",
    },
  });
}

export const config = {
  // Tudo, menos os arquivos estáticos do Next e o favicon.
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
