import type { FormaPagamento, TipoLancamento } from "@/lib/interpreter/schema";

const formatadorBRL = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});

/** 4990 -> "R$ 49,90" (com espaço não separável, como o Intl gera). */
export function formatarCentavos(centavos: number): string {
  if (!Number.isInteger(centavos)) {
    throw new TypeError(`Valor em centavos deve ser inteiro: ${centavos}`);
  }
  return formatadorBRL.format(centavos / 100);
}

const ROTULO_TIPO: Record<TipoLancamento, string> = {
  entrada: "Entrada",
  saida: "Saída",
};

const ROTULO_FORMA: Record<NonNullable<FormaPagamento>, string> = {
  pix: "Pix",
  dinheiro: "Dinheiro",
  cartao: "Cartão",
  fiado: "Fiado",
  outro: "Outro",
};

export const rotuloTipo = (tipo: TipoLancamento) => ROTULO_TIPO[tipo];

export const rotuloForma = (forma: FormaPagamento) =>
  forma ? ROTULO_FORMA[forma] : "Não informada";

/** 4990 -> "49,90" (para preencher um campo de valor; sem "R$"). */
export function centavosParaCampo(centavos: number): string {
  return (centavos / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/**
 * Lê o que a pessoa digitou no campo de valor e devolve centavos, ou null se
 * não der para entender. Aceita "50", "50,5", "49,90", "1.234,56", "R$ 12",
 * e também ponto como decimal ("49.90"), que o teclado numérico de alguns
 * celulares mostra. Só inteiros: nada de ponto flutuante no caminho.
 */
export function lerValorEmCentavos(texto: string): number | null {
  let t = texto.replace(/r\$/i, "").replace(/\s/g, "");
  if (!t) return null;
  const temVirgula = t.includes(",");
  if (temVirgula) {
    // Vírgula é o decimal; pontos são milhar.
    t = t.replace(/\./g, "").replace(",", ".");
  } else if (/^\d{1,3}(\.\d{3})+$/.test(t)) {
    // "1.234" sem vírgula: milhar.
    t = t.replace(/\./g, "");
  }
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(t);
  if (!m) return null;
  const centavos = Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0"));
  return Number.isSafeInteger(centavos) && centavos > 0 ? centavos : null;
}
