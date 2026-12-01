/** Textos da tela /entrar (curtos, tom de parceira, sem jargão). */
export const MENSAGENS = {
  enviado: "Enviamos um código de 6 dígitos para seu e-mail.",
  codigoErrado: "Código errado ou vencido. Peça um novo.",
  naoLiberado: "Este e-mail ainda não foi liberado para o teste.",
  emailInvalido: "Confira o e-mail. Ele precisa ter @ e ponto, como maria@gmail.com.",
  limite: "Muitas tentativas seguidas. Espere um minuto e tente de novo.",
  falhaEnvio: "Não consegui enviar agora. Confira a internet e tente de novo.",
  falhaGoogle: "Não deu para entrar com o Google agora. Tente de novo ou use o código por e-mail.",
} as const;

/** Erros que voltam do /auth/callback em ?erro= (nunca texto livre na URL). */
export const ERROS_DA_URL = {
  "nao-liberado": MENSAGENS.naoLiberado,
  google: MENSAGENS.falhaGoogle,
  link: MENSAGENS.codigoErrado,
} as const;

export type ErroDaUrl = keyof typeof ERROS_DA_URL;

export type ResultadoEntrar =
  | { ok: true }
  | { ok: false; motivo: "email_invalido" | "nao_liberado" | "limite" | "codigo" | "falha"; mensagem: string };
