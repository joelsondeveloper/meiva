/**
 * CNPJ: só dígitos, com os dois dígitos verificadores conferidos. Nada aqui
 * vai para a rede: a consulta pública fica em consulta.ts, só no servidor.
 */

export const somenteDigitos = (s: string) => s.replace(/\D/g, "");

function digito(base: string): number {
  // Pesos 5..2, 9..2 (12 dígitos) e 6..2, 9..2 (13 dígitos).
  let peso = base.length - 7;
  let soma = 0;
  for (const c of base) {
    soma += Number(c) * peso;
    peso = peso === 2 ? 9 : peso - 1;
  }
  const resto = soma % 11;
  return resto < 2 ? 0 : 11 - resto;
}

/** true se tiver 14 dígitos (com ou sem pontuação) e os dígitos verificadores baterem. */
export function cnpjValido(entrada: string): boolean {
  const d = somenteDigitos(entrada);
  if (d.length !== 14 || /^(\d)\1{13}$/.test(d)) return false;
  return digito(d.slice(0, 12)) === Number(d[12]) && digito(d.slice(0, 13)) === Number(d[13]);
}

/** "11222333000181" → "11.222.333/0001-81". */
export function formatarCnpj(d: string): string {
  const s = somenteDigitos(d);
  if (s.length !== 14) return d;
  return `${s.slice(0, 2)}.${s.slice(2, 5)}.${s.slice(5, 8)}/${s.slice(8, 12)}-${s.slice(12)}`;
}

/** O CNPJ dentro de uma frase ("meu CNPJ é 11.222.333/0001-81"), ou null. Não confere os dígitos. */
export function extrairCnpj(texto: string): string | null {
  const m = texto.match(/\d[\d.\-/\s]{12,22}\d/);
  if (!m) return null;
  const d = somenteDigitos(m[0]);
  return d.length === 14 ? d : null;
}
