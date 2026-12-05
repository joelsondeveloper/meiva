import type { ResumoDosDados } from "./tipos";

const conta = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

/** "a, b e c". */
const lista = (itens: string[]) => (itens.length < 2 ? itens.join("") : `${itens.slice(0, -1).join(", ")} e ${itens.at(-1)}`);

/**
 * A frase da 1ª tela, com os números da pessoa. null = não deu para contar:
 * fala de tudo, sem número inventado.
 */
export function fraseDoQueSeraApagado(r: ResumoDosDados | null): string {
  if (!r) return "Vou apagar todas as suas anotações, fiados e o resto que você guardou.";
  const itens = [
    r.anotacoes > 0 ? conta(r.anotacoes, "anotação", "anotações") : null,
    r.fiados > 0 ? conta(r.fiados, "fiado", "fiados") : null,
    r.produtos > 0 ? conta(r.produtos, "produto", "produtos") : null,
  ].filter((i) => i !== null);
  return itens.length ? `Vou apagar ${lista(itens)}.` : "Você ainda não tem anotações. Vou apagar o que estiver guardado.";
}
