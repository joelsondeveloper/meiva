/**
 * Datas das contas do mês. Tudo em texto YYYY-MM-DD / YYYY-MM (dia de Brasília),
 * sem fuso: as contas vencem em dias, não em horários.
 */

/** Último dia do mês (mes de 1 a 12). */
export const ultimoDia = (ano: number, mes: number) => new Date(Date.UTC(ano, mes, 0)).getUTCDate();

const doisDigitos = (n: number) => String(n).padStart(2, "0");

/** Dia de vencimento no mês; 29 a 31 em mês curto vira o último dia do mês. */
export function vencimentoNoMes(competencia: string, dia: number): string {
  const [ano, mes] = competencia.split("-").map(Number);
  return `${competencia}-${doisDigitos(Math.min(dia, ultimoDia(ano, mes)))}`;
}

export const mesDe = (data: string) => data.slice(0, 7);

export function somarMeses(competencia: string, n: number): string {
  const [ano, mes] = competencia.split("-").map(Number);
  const total = ano * 12 + (mes - 1) + n;
  return `${Math.floor(total / 12)}-${doisDigitos((total % 12) + 1)}`;
}

/** Dias inteiros de `a` até `b` (b - a). */
export function diasEntre(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

const MESES = [
  "janeiro",
  "fevereiro",
  "março",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
];

/** "2026-11" → "novembro". */
export const nomeDoMes = (competencia: string) => MESES[Number(competencia.slice(5, 7)) - 1] ?? competencia;

/** "2026-12-20" → "dia 20 de dezembro". */
export const diaPorExtenso = (data: string) => `dia ${Number(data.slice(8, 10))} de ${nomeDoMes(data.slice(0, 7))}`;

export const ehCompetencia = (s: unknown): s is string => typeof s === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
