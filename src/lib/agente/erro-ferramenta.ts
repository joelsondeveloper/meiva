/** Erro de uso da ferramenta: vira `{ erro }` para a IA. */
export class ErroFerramenta extends Error {
  constructor(
    message: string,
    readonly extra?: Record<string, unknown>,
  ) {
    super(message);
  }
}
