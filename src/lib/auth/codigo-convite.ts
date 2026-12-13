/**
 * Código de convite: formato, o que aceitar do que a pessoa digita ou cola, e
 * o cookie que guarda o código do QR até ela entrar com o Google.
 * Sem rede nem React, para testar e usar nos dois lados.
 */

/** O mesmo formato do check de public.codigos_convite (migração 0012). */
const FORMATO = /^[A-Z0-9][A-Z0-9-]{3,31}$/;
export const MAX_CODIGO = 32;

/**
 * Código pronto para o banco, ou null se não tiver cara de código. Aceita
 * minúsculas, espaços e o link inteiro colado ("https://…/c/FEIRA-2026").
 */
export function lerCodigoConvite(bruto: unknown): string | null {
  if (typeof bruto !== "string") return null;
  const doLink = bruto.match(/\/c\/([^/?#\s]+)/i)?.[1];
  const codigo = (doLink ?? bruto).replace(/\s/g, "").toUpperCase();
  return FORMATO.test(codigo) ? codigo : null;
}

/** O que public.resgatar_convite devolve. */
export const RESULTADOS_CONVITE = [
  "liberado",
  "ja_liberado",
  "invalido",
  "inativo",
  "vencido",
  "esgotado",
  "sem_email",
] as const;
export type ResultadoConvite = (typeof RESULTADOS_CONVITE)[number];

export const convitePassou = (r: ResultadoConvite): boolean => r === "liberado" || r === "ja_liberado";

/** O que a tela /convite diz quando o código não libera. Também é a lista fechada do ?motivo=. */
export const MENSAGENS_CONVITE = {
  vazio: "Digite o código que você recebeu.",
  invalido: "Não achei esse código. Confira as letras e os números e tente de novo.",
  inativo: "Esse código não vale mais. Peça um novo para quem convidou você.",
  vencido: "Esse código venceu. Peça um novo para quem convidou você.",
  esgotado: "Esse código já foi usado por todas as pessoas que podiam. Peça um novo.",
  sem_email: "Sua conta Google não informou um e-mail. Saia e entre com outra conta.",
  limite: "Muitas tentativas seguidas. Espere alguns minutos e tente de novo.",
  falha: "Não consegui conferir o código agora. Confira a internet e tente de novo.",
} as const;
export type MotivoConvite = keyof typeof MENSAGENS_CONVITE;

export const motivoConvite = (bruto: unknown): MotivoConvite | null =>
  typeof bruto === "string" && Object.hasOwn(MENSAGENS_CONVITE, bruto) ? (bruto as MotivoConvite) : null;

/** Guarda o código do QR entre o link e a volta do Google. Curto e fora do alcance do JavaScript. */
export const COOKIE_CONVITE = "meiva-convite";
export const opcoesDoCookieConvite = () => ({
  httpOnly: true,
  sameSite: "lax" as const, // "lax" deixa o cookie ir na volta do Google
  secure: process.env.NODE_ENV === "production",
  path: "/",
  maxAge: 24 * 60 * 60,
});
