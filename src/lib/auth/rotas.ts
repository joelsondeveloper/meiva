/**
 * Quem entra em cada endereço. Tudo aqui é lista de caminhos EXATOS (sem
 * prefixo nem curinga): "/entrar/x", "/auth/callback/x" ou "/ENTRAR"
 * continuam fechados. A única exceção é /c/<CODIGO>, com formato fixo.
 *
 * São três portas, nesta ordem (src/proxy.ts e contexto.ts conferem as três):
 *   1. sessão: entrou com o Google;
 *   2. convite: o e-mail está em public.convidados;
 *   3. aceite: aceitou a versão atual dos Termos e da Política.
 */

/** Página pública: o que é a MEIva e "Entrar com Google". Com sessão, vai para a Conversa. */
export const PAGINA_INICIAL = "/";
/** O chat: a tela principal de quem usa o app. */
export const PAGINA_CONVERSA = "/conversa";
export const PAGINA_ENTRAR = "/entrar";
export const PAGINA_CONVITE = "/convite";
export const PAGINA_ACEITE = "/aceite";
export const PAGINA_TERMOS = "/termos";
export const PAGINA_PRIVACIDADE = "/privacidade";

/** Para onde o navegador vai depois de apagar a conta (mostra "Sua conta foi apagada."). */
export const PAGINA_ENTRAR_CONTA_APAGADA = `${PAGINA_ENTRAR}?conta=apagada`;

/**
 * Abertas sem login:
 *   /                       página inicial (e a server action "Entrar com
 *                           Google", que faz POST no mesmo caminho);
 *   /entrar                 tela de entrada com as mensagens de erro do login;
 *   /termos, /privacidade   textos legais;
 *   /auth/callback          volta do Google e dos links de e-mail;
 *   /auth/codigo            pede o código por e-mail  } 404 enquanto
 *   /auth/codigo/conferir   confere o código          } MEIVA_LOGIN_EMAIL desligado
 *
 * Os arquivos da marca ficam em ARQUIVOS_PUBLICOS (src/proxy.ts).
 */
export const ROTAS_PUBLICAS: ReadonlySet<string> = new Set([
  PAGINA_INICIAL,
  PAGINA_ENTRAR,
  PAGINA_TERMOS,
  PAGINA_PRIVACIDADE,
  "/auth/callback",
  "/auth/codigo",
  "/auth/codigo/conferir",
]);

/** Exigem sessão, mas não convite nem aceite: é onde a pessoa resolve o que falta. */
export const ROTAS_SO_COM_SESSAO: ReadonlySet<string> = new Set([PAGINA_CONVITE, PAGINA_ACEITE]);

/** Telas de antes de usar o app: sem barra de abas. */
export const TELAS_SEM_ABAS: ReadonlySet<string> = new Set([
  PAGINA_INICIAL,
  PAGINA_ENTRAR,
  PAGINA_TERMOS,
  PAGINA_PRIVACIDADE,
  PAGINA_CONVITE,
  PAGINA_ACEITE,
]);

/** O link do QR: /c/<CODIGO>, um pedaço só, com o formato que o banco aceita. */
export const ehLinkDeConvite = (pathname: string): boolean => /^\/c\/[A-Za-z0-9][A-Za-z0-9-]{3,31}$/.test(pathname);

/** Rotas de API respondem 401 ou 403 em JSON; páginas são redirecionadas. */
export function ehApi(pathname: string): boolean {
  return pathname === "/api" || pathname.startsWith("/api/");
}

/**
 * Para onde voltar depois de entrar (?proximo=). Só caminhos internos
 * ("/resumo"); nada de "//site", "/\\site" ou endereço completo, que levariam
 * para fora do app (redirecionamento aberto). Sem destino bom, a Conversa.
 */
export function destinoSeguro(valor: string | null | undefined): string {
  if (!valor || !valor.startsWith("/") || valor.startsWith("//") || valor.includes("\\")) return PAGINA_CONVERSA;
  const caminho = valor.split(/[?#]/)[0];
  if (ROTAS_PUBLICAS.has(caminho) || ROTAS_SO_COM_SESSAO.has(caminho)) return PAGINA_CONVERSA;
  return valor;
}
