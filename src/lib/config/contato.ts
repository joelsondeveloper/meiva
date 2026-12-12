/**
 * Quem responde pela MEIva e como falar com essa pessoa. Vem do ambiente
 * porque o repositório é público: nome, e-mail e telefone reais nunca entram
 * no código (docs/auth/configuracao.md).
 *
 * Sem a variável, `next dev` mostra um aviso para preencher (<Preencher>), e em
 * produção o item some da tela.
 */

const limpo = (v: string | undefined) => v?.trim() || null;

/** MEIVA_CONTROLADOR_NOME: nome da pessoa física responsável (LGPD, art. 9º, III). */
export const controladorNome = () => limpo(process.env.MEIVA_CONTROLADOR_NOME);

/** MEIVA_CONTATO_EMAIL: canal para pedidos sobre dados (LGPD, art. 9º, IV). */
export function contatoEmail(): string | null {
  const email = limpo(process.env.MEIVA_CONTATO_EMAIL);
  return email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

/**
 * NEXT_PUBLIC_MEIVA_WHATSAPP_AJUDA: número no formato 55DDDNUMERO. Aceita
 * "+55 (11) 9…" e fica só com os números; com menos ou mais que isso, é como
 * se não existisse (um link errado levaria a pessoa para um desconhecido).
 * Lida pelo nome literal para o Next embutir no navegador.
 */
export function whatsappAjuda(): string | null {
  const numero = (process.env.NEXT_PUBLIC_MEIVA_WHATSAPP_AJUDA ?? "").replace(/\D/g, "");
  return /^55\d{10,11}$/.test(numero) ? numero : null;
}

/** Link wa.me com a mensagem já escrita, ou null sem número configurado. */
export function linkDeAjuda(mensagem: string): string | null {
  const numero = whatsappAjuda();
  return numero ? `https://wa.me/${numero}?text=${encodeURIComponent(mensagem)}` : null;
}

export const emDesenvolvimento = () => process.env.NODE_ENV === "development";
