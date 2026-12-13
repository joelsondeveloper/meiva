import { guardarNoAparelho, lerDoAparelho } from "./aparelho";

/**
 * Antes do pedido do sistema, uma folha nossa explica para que serve o
 * microfone. Uma vez só por aparelho: no iPhone com o app instalado o sistema
 * pergunta de novo a cada abertura (WebKit 327237), e não vamos somar a nossa
 * folha a isso.
 */
export const CHAVE_MICROFONE = "meiva:microfone-explicado";

/** Reserva para quando o navegador não deixa guardar nada: vale até recarregar. */
let explicadoNestaVisita = false;

const jaExplicado = () => explicadoNestaVisita || Boolean(lerDoAparelho(CHAVE_MICROFONE));

/** A pessoa respondeu à folha (qualquer um dos botões). */
export function marcarMicrofoneExplicado(): void {
  explicadoNestaVisita = true;
  guardarNoAparelho(CHAVE_MICROFONE, "1");
}

/** Só para os testes: começa como uma página recém-aberta. */
export function novaVisita(): void {
  explicadoNestaVisita = false;
}

/** null = este navegador não sabe responder (a Permissions API varia muito). */
async function estadoDaPermissao(): Promise<PermissionState | null> {
  try {
    return (await navigator.permissions.query({ name: "microphone" as PermissionName })).state;
  } catch {
    return null;
  }
}

/**
 * Mostrar a folha agora? Não, se já foi mostrada, ou se o sistema não vai
 * perguntar nada: já liberado (grava direto) ou já bloqueado (o getUserMedia
 * falha e a tela ensina a liberar).
 */
export async function devoExplicarMicrofone(): Promise<boolean> {
  if (jaExplicado()) return false;
  const estado = await estadoDaPermissao();
  return estado !== "granted" && estado !== "denied";
}
