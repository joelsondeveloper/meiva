/**
 * Rotas abertas sem login. Lista de caminhos EXATOS (sem prefixo nem curinga):
 * "/entrar/x", "/auth/callback/x" ou "/ENTRAR" continuam fechados.
 *
 *   /entrar                 tela de entrada (e a server action "Continuar com
 *                           Google", que faz POST no mesmo caminho);
 *   /auth/callback          volta do Google e dos links de e-mail;
 *   /auth/codigo            pede o código por e-mail  } 404 enquanto
 *   /auth/codigo/conferir   confere o código          } MEIVA_LOGIN_EMAIL desligado
 *
 * "/" NÃO está aqui: sem sessão, o proxy manda para /entrar.
 * Os arquivos da marca ficam em ARQUIVOS_PUBLICOS (src/proxy.ts).
 */
export const ROTAS_PUBLICAS: ReadonlySet<string> = new Set([
  "/entrar",
  "/auth/callback",
  "/auth/codigo",
  "/auth/codigo/conferir",
]);

export const PAGINA_ENTRAR = "/entrar";
/** Para onde o navegador vai depois de apagar a conta (mostra "Sua conta foi apagada."). */
export const PAGINA_ENTRAR_CONTA_APAGADA = `${PAGINA_ENTRAR}?conta=apagada`;

/** Rotas de API respondem 401 em JSON; páginas são redirecionadas para /entrar. */
export function ehApi(pathname: string): boolean {
  return pathname === "/api" || pathname.startsWith("/api/");
}

/**
 * Para onde voltar depois de entrar (?proximo=). Só caminhos internos
 * ("/resumo"); nada de "//site", "/\\site" ou endereço completo, que levariam
 * para fora do app (redirecionamento aberto).
 */
export function destinoSeguro(valor: string | null | undefined): string {
  if (!valor || !valor.startsWith("/") || valor.startsWith("//") || valor.includes("\\")) return "/";
  if (ROTAS_PUBLICAS.has(valor.split(/[?#]/)[0])) return "/";
  return valor;
}
