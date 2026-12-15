/**
 * Versão atual dos Termos de uso e da Política de Privacidade.
 *
 * Mudou o texto de um jeito que importa para a pessoa? Troque `versao` e
 * `data`, e escreva em `mudancas` o que mudou, em frases curtas. No próximo
 * acesso todo mundo vê a tela de aceite de novo, com "O que mudou", e só
 * volta a usar o app depois de aceitar. Correção de digitação não muda versão.
 *
 * A versão aceita fica em public.aceites (migração 0012): minúsculas, números
 * e hífen.
 */
export const DOCUMENTOS = {
  termos: {
    versao: "2026-12-v2",
    data: "2026-12-14",
    mudancas: ["O limite do MEI e o DAS do app são estimativas. A MEIva não emite nem paga a guia: o valor exato fica no portal oficial."],
  },
  privacidade: {
    versao: "2026-12-v2",
    data: "2026-12-14",
    mudancas: [
      "Agora você pode informar o CNPJ, se quiser. Ele é conferido no cadastro público e guardamos só o necessário.",
      "Endereço, sócios, telefone e e-mail da empresa não são guardados, e a IA não recebe a consulta. Apague em Mais > Meu MEI.",
    ],
  },
} as const;

export type Documento = keyof typeof DOCUMENTOS;
export const NOMES_DOCUMENTOS = Object.keys(DOCUMENTOS) as Documento[];

export type Aceite = { documento: string; versao: string };

type Versoes = Record<Documento, { versao: string; mudancas: readonly string[] }>;

/** true quando a pessoa aceitou a versão atual dos dois documentos. */
export function aceitouTudo(aceites: readonly Aceite[], documentos: Versoes = DOCUMENTOS): boolean {
  return NOMES_DOCUMENTOS.every((d) => aceites.some((a) => a.documento === d && a.versao === documentos[d].versao));
}

/**
 * Para quem já tinha aceitado outra versão: o que mudou nos documentos que
 * faltam aceitar. null para quem nunca aceitou nada (é o primeiro acesso).
 */
export function oQueMudou(aceites: readonly Aceite[], documentos: Versoes = DOCUMENTOS): string[] | null {
  if (!aceites.length) return null;
  return NOMES_DOCUMENTOS.filter(
    (d) => !aceites.some((a) => a.documento === d && a.versao === documentos[d].versao),
  ).flatMap((d) => documentos[d].mudancas);
}
