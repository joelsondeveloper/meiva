/**
 * Entrada por código no e-mail: pronta, mas DESLIGADA por padrão.
 *
 * No beta a MEIva entra só com o Google, porque ainda não há domínio próprio
 * para enviar e-mail (SMTP). Para ligar: MEIVA_LOGIN_EMAIL=1 na Vercel (e o
 * SMTP configurado; ver docs/auth/configuracao.md), e um novo deploy.
 *
 * Desligado:
 *   * /entrar mostra só "Continuar com Google" (botão principal, âmbar);
 *   * POST /auth/codigo e /auth/codigo/conferir respondem 404.
 */
export function loginPorEmailLigado(env: Record<string, string | undefined> = process.env): boolean {
  const valor = env.MEIVA_LOGIN_EMAIL?.trim().toLowerCase();
  return valor === "1" || valor === "true" || valor === "sim";
}
