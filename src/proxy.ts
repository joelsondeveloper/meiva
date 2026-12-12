import { NextResponse, type NextRequest } from "next/server";
import { conferirAcesso, conferirAcessoDeNovo, type Acesso } from "@/lib/auth/acesso";
import { lerCodigoConvite } from "@/lib/auth/codigo-convite";
import {
  ehApi,
  ehLinkDeConvite,
  PAGINA_ACEITE,
  PAGINA_CONVERSA,
  PAGINA_CONVITE,
  PAGINA_ENTRAR,
  PAGINA_INICIAL,
  ROTAS_PUBLICAS,
  ROTAS_SO_COM_SESSAO,
} from "@/lib/auth/rotas";
import { cenarioDemoAtivo } from "@/lib/dados/modo-demo";
import { ABERTURAS_IPHONE } from "@/lib/marca/aberturas-iphone";
import { navegadorEmbutido } from "@/lib/navegador";
import { atualizarSessao, copiarSessao } from "@/lib/supabase/sessao-proxy";

/**
 * Proxy (o antigo middleware.ts; renomeado no Next 16). Roda antes de toda
 * página e de toda rota /api:
 *
 *   1. arquivos da marca (ARQUIVOS_PUBLICOS): passam direto;
 *   2. renova a sessão do Supabase e descobre quem está logado;
 *   3. rotas públicas (ROTAS_PUBLICAS, caminhos exatos) e o link do convite
 *      (/c/<CODIGO>): passam; / e /entrar com sessão vão para a Conversa (ou
 *      para a tela do que falta);
 *   4. o resto exige sessão: API responde 401 em JSON, página vai para /entrar;
 *   5. /convite e /aceite param aqui: só exigem sessão;
 *   6. o resto exige também convite e aceite dos termos: API responde 403 em
 *      JSON (com `ir`, a tela que resolve), página vai para essa tela.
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
  ...ABERTURAS_IPHONE.map((a) => a.url),
]);

/** O que falta para cada situação, e onde resolver. */
const FALTA: Record<Exclude<Acesso, "liberado" | "indisponivel">, { ir: string; mensagem: string }> = {
  "sem-convite": { ir: PAGINA_CONVITE, mensagem: "Digite o código do convite para usar a MEIva." },
  "sem-aceite": { ir: PAGINA_ACEITE, mensagem: "Aceite os Termos de uso para continuar." },
};

const ehLeitura = (request: NextRequest) => request.method === "GET" || request.method === "HEAD";

export async function proxy(request: NextRequest): Promise<NextResponse> {
  const caminho = request.nextUrl.pathname;
  if (ARQUIVOS_PUBLICOS.has(caminho)) return NextResponse.next();

  if (cenarioDemoAtivo()) return NextResponse.next();

  const { resposta, sessao } = await atualizarSessao(request);

  /** Redireciona levando a sessão renovada. 303 num POST (ex.: server action) vira GET no destino. */
  const ir = (destino: string) =>
    copiarSessao(resposta, NextResponse.redirect(new URL(destino, request.url), ehLeitura(request) ? 307 : 303));
  const negar = (status: number, corpo: object) =>
    copiarSessao(resposta, NextResponse.json(corpo, { status, headers: { "cache-control": "no-store" } }));

  /** A tela de quem tem sessão: a Conversa, ou a do que falta (primeiro o convite, depois o aceite). */
  const telaDe = async (s: NonNullable<typeof sessao>) => {
    const acesso = await conferirAcessoDeNovo(s.supabase, s.userId);
    return acesso === "liberado" || acesso === "indisponivel" ? PAGINA_CONVERSA : FALTA[acesso].ir;
  };

  if (ehLinkDeConvite(caminho)) return resposta;

  if (ROTAS_PUBLICAS.has(caminho)) {
    if (ehLeitura(request) && caminho === PAGINA_INICIAL) {
      // "/?convite=CODIGO" é o link do QR aberto dentro do WhatsApp e levado para
      // o navegador: aqui o código volta para o caminho normal, com o cookie.
      const codigo = lerCodigoConvite(request.nextUrl.searchParams.get("convite"));
      if (codigo && !navegadorEmbutido(request.headers.get("user-agent"))) return ir(`/c/${codigo}`);
    }
    if (ehLeitura(request) && sessao && (caminho === PAGINA_INICIAL || caminho === PAGINA_ENTRAR)) {
      return ir(await telaDe(sessao));
    }
    return resposta;
  }

  if (!sessao) {
    return ehApi(caminho) ? negar(401, { error: "Entre na sua conta para continuar." }) : ir(PAGINA_ENTRAR);
  }

  if (ROTAS_SO_COM_SESSAO.has(caminho)) {
    // POST: a própria ação da tela, que confere a sessão de novo.
    if (!ehLeitura(request)) return resposta;
    const tela = await telaDe(sessao);
    return tela === caminho ? resposta : ir(tela);
  }

  const acesso = await conferirAcesso(sessao.supabase, sessao.userId);

  if (acesso === "liberado") return resposta;

  if (acesso === "indisponivel") {
    // Fechado do mesmo jeito: a API para aqui, e a página confere de novo em
    // contexto.ts, que falha e mostra "Esta página não abriu" com Tentar de novo.
    return ehApi(caminho)
      ? negar(503, { error: "Não consegui conferir seu acesso agora. Tente de novo." })
      : resposta;
  }

  const falta = FALTA[acesso];
  return ehApi(caminho) ? negar(403, { error: falta.mensagem, ir: falta.ir }) : ir(falta.ir);
}

export const config = {
  // Tudo, menos os arquivos estáticos do Next e o favicon.
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
