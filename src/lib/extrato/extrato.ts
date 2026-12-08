import { anexarItens } from "@/lib/estoque/com-estoque";
import type { RepositorioEstoque } from "@/lib/estoque/tipos";
import { rotuloDoLancamento } from "@/lib/chat/categoria";
import { FUSO_BR } from "@/lib/datas";
import { calcularSaldo } from "@/lib/lancamentos/saldo";
import type {
  LancamentoSalvo,
  RepositorioLancamentos,
} from "@/lib/lancamentos/tipos";
import type { FiltrosExtrato, FormaExtrato } from "./filtros";

/**
 * Extrato completo: lista filtrada, totais do período e páginas por dia.
 * Funções puras (menos `montarExtrato`, que só lê o repositório). Valores em
 * centavos. As regras de dinheiro são as do resto do app (calcularSaldo):
 * anulado não conta e venda fiado fica fora do saldo, somada à parte.
 *
 * No Supabase, filtros, totais e páginas são calculados no banco (migração
 * 0007, que repete as regras daqui: mudou uma, mude a outra). `passaNosFiltros`,
 * `somarTotais` e `paginar` servem ao repositório em memória e aos acertos que
 * a tela faz nas linhas que já tem.
 */

/** Uma página tem pelo menos isto de linhas, sempre fechando o dia (um dia nunca fica partido). */
export const LINHAS_POR_PAGINA = 40;

export type Totais = {
  /** Dinheiro que entrou no caixa (sem fiado). */
  entrou: number;
  /** Dinheiro que saiu do caixa. */
  saiu: number;
  /** entrou - saiu. */
  saldo: number;
  /** Vendido fiado no período: fora do saldo, "a receber". */
  fiado: number;
  /** Quantas anotações valem (sem as anuladas). */
  quantidade: number;
};

export type DiaDoExtrato = {
  data: string;
  /** Do mais novo para o mais antigo (como no extrato do banco). */
  lancamentos: LancamentoSalvo[];
  totais: Totais;
};

export type PaginaDeDias = {
  dias: DiaDoExtrato[];
  /** Passe como `antes` para a próxima página; null = acabou. */
  proximo: string | null;
};

export type PaginaExtrato = PaginaDeDias & {
  /** Totais de TUDO o que passa nos filtros (não só desta página). */
  totais: Totais;
};

/** Mesma regra de meiva_sem_acento no banco: tira as marcas U+0300 a U+036F. */
const semAcento = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

function formaDoExtrato(
  l: Pick<LancamentoSalvo, "forma_pagamento">,
): FormaExtrato {
  const f = l.forma_pagamento;
  return f === "pix" || f === "dinheiro" || f === "cartao" || f === "fiado"
    ? f
    : "sem_forma";
}

/** Passa nos filtros de tipo, forma e busca (o período é filtrado à parte). */
export function passaNosFiltros(
  l: LancamentoSalvo,
  f: Pick<FiltrosExtrato, "tipo" | "formas" | "busca">,
): boolean {
  if (f.tipo === "entrou" && l.tipo !== "entrada") return false;
  if (f.tipo === "saiu" && l.tipo !== "saida") return false;
  if (f.formas.length > 0 && !f.formas.includes(formaDoExtrato(l)))
    return false;
  if (f.busca) {
    const alvo = semAcento(
      `${l.descricao} ${l.pessoa ?? ""} ${rotuloDoLancamento(l)}`,
    );
    // Cada palavra da busca precisa aparecer (em qualquer ordem).
    if (
      !semAcento(f.busca)
        .split(" ")
        .every((p) => alvo.includes(p))
    )
      return false;
  }
  return true;
}

export function somarTotais(lancamentos: readonly LancamentoSalvo[]): Totais {
  const s = calcularSaldo(lancamentos);
  return {
    entrou: s.entradas,
    saiu: s.saidas,
    saldo: s.saldo,
    fiado: s.vendasFiado,
    quantidade: lancamentos.filter((l) => !l.anulado_em).length,
  };
}

/**
 * Totais depois de uma ação na tela (anular, restaurar, corrigir), sem
 * buscar tudo de novo: tira o que as linhas eram e soma o que viraram.
 */
export function ajustarTotais(
  totais: Totais,
  antes: readonly LancamentoSalvo[],
  depois: readonly LancamentoSalvo[],
): Totais {
  const a = somarTotais(antes);
  const d = somarTotais(depois);
  return {
    entrou: totais.entrou - a.entrou + d.entrou,
    saiu: totais.saiu - a.saiu + d.saiu,
    saldo: totais.saldo - a.saldo + d.saldo,
    fiado: totais.fiado - a.fiado + d.fiado,
    quantidade: totais.quantidade - a.quantidade + d.quantidade,
  };
}

/**
 * Troca linhas (pelo id) dentro dos dias que já estão na tela, pondo as novas
 * no lugar da primeira trocada, e acerta os totais de cada dia só pela
 * diferença (os totais vieram do banco; o dia não é somado de novo).
 */
export function trocarNosDias(
  dias: readonly DiaDoExtrato[],
  saem: readonly LancamentoSalvo[],
  entram: readonly LancamentoSalvo[],
): DiaDoExtrato[] {
  const ids = new Set(saem.map((l) => l.id));
  return dias.map((d) => {
    const antigas = saem.filter((l) => l.data === d.data);
    const novas = entram.filter((l) => l.data === d.data);
    if (antigas.length === 0 && novas.length === 0) return d;
    const i = d.lancamentos.findIndex((l) => ids.has(l.id));
    const resto = d.lancamentos.filter((l) => !ids.has(l.id));
    const pos = i === -1 ? resto.length : Math.min(i, resto.length);
    return {
      data: d.data,
      lancamentos: [...resto.slice(0, pos), ...novas, ...resto.slice(pos)],
      totais: ajustarTotais(d.totais, antigas, novas),
    };
  });
}

/**
 * Mais novo primeiro. No mesmo instante (corrigido herda o created_at do
 * antigo), o novo vem antes do anulado: lido de cima para baixo, o que vale
 * aparece primeiro.
 */
export function maisNovoPrimeiro(a: LancamentoSalvo, b: LancamentoSalvo): number {
  return (
    b.data.localeCompare(a.data) ||
    b.created_at.localeCompare(a.created_at) ||
    Number(Boolean(a.anulado_em)) - Number(Boolean(b.anulado_em))
  );
}

/** Agrupa por dia, do dia mais novo para o mais antigo, com os totais de cada dia. */
export function agruparPorDia(
  lancamentos: readonly LancamentoSalvo[],
): DiaDoExtrato[] {
  const ordenados = [...lancamentos].sort(maisNovoPrimeiro);
  const porDia = Map.groupBy(ordenados, (l) => l.data);
  return [...porDia].map(([data, ls]) => ({
    data,
    lancamentos: ls,
    totais: somarTotais(ls),
  }));
}

/**
 * Uma página de uma lista completa (repositório em memória; no Supabase é a
 * função extrato_pagina). `antes`: só dias anteriores a esta data (cursor do
 * "Carregar mais"). Junta dias inteiros até ter LINHAS_POR_PAGINA linhas.
 */
export function paginar(
  filtrados: readonly LancamentoSalvo[],
  antes: string | null,
  porPagina = LINHAS_POR_PAGINA,
): PaginaExtrato {
  const totais = somarTotais(filtrados);
  const dias = agruparPorDia(
    antes ? filtrados.filter((l) => l.data < antes) : filtrados,
  );
  const pagina: DiaDoExtrato[] = [];
  let linhas = 0;
  for (const d of dias) {
    if (linhas >= porPagina) break;
    pagina.push(d);
    linhas += d.lancamentos.length;
  }
  const proximo =
    pagina.length < dias.length ? pagina[pagina.length - 1].data : null;
  return { dias: pagina, totais, proximo };
}

export async function montarExtrato(
  repo: RepositorioLancamentos,
  f: FiltrosExtrato,
  antes: string | null = null,
  estoque?: RepositorioEstoque,
): Promise<PaginaExtrato> {
  const [totais, pagina] = await Promise.all([
    repo.totaisDoExtrato(f),
    repo.paginaDoExtrato(f, antes, LINHAS_POR_PAGINA),
  ]);
  if (!estoque) return { dias: pagina.dias, totais, proximo: pagina.proximo };
  // Só as linhas desta página ganham o resumo dos itens; os totais vêm do banco.
  const comItens = await anexarItens(estoque, pagina.dias.flatMap((d) => d.lancamentos));
  const porId = new Map(comItens.map((l) => [l.id, l]));
  const dias = pagina.dias.map((d) => ({ ...d, lancamentos: d.lancamentos.map((l) => porId.get(l.id)!) }));
  return { dias, totais, proximo: pagina.proximo };
}

// --- datas por extenso ------------------------------------------------------

const DIA_COMPLETO = new Intl.DateTimeFormat("pt-BR", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
const DIA_CURTO = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  timeZone: "UTC",
});

/** "2026-12-03" → "Quinta-feira, 3 de dezembro de 2026". */
export function dataCompleta(data: string): string {
  const t = DIA_COMPLETO.format(new Date(`${data}T00:00:00Z`));
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** "2026-12-03" → "03/12/2026". */
export function dataCurta(data: string): string {
  return DIA_CURTO.format(new Date(`${data}T00:00:00Z`));
}

/** "de 1 a 3 de dezembro de 2026" / "em 3 de dezembro de 2026", para títulos e leitor de tela. */
export function legendaDoIntervalo(de: string, ate: string): string {
  const longo = (d: string) => dataCompleta(d).replace(/^[^,]+, /, "");
  return de === ate ? `em ${longo(de)}` : `de ${longo(de)} a ${longo(ate)}`;
}

// --- CSV ----------------------------------------------------------------------

const HORA = new Intl.DateTimeFormat("pt-BR", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: FUSO_BR,
});

/** 123456 → "1234,56" (sem "R$" nem ponto de milhar: a planilha entende como número). */
export function valorParaCsv(centavos: number): string {
  const sinal = centavos < 0 ? "-" : "";
  const abs = Math.abs(centavos);
  return `${sinal}${Math.floor(abs / 100)},${String(abs % 100).padStart(2, "0")}`;
}

/**
 * Um campo do CSV: aspas quando tem ; " ou quebra de linha. Texto que começa
 * com = + - @ ganha um apóstrofo na frente, para a planilha não executar como
 * fórmula (a descrição vem da pessoa ou da IA).
 */
export function campoCsv(v: string): string {
  let s = v;
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const FORMA_CSV: Record<FormaExtrato, string> = {
  pix: "Pix",
  dinheiro: "Dinheiro",
  cartao: "Cartão",
  fiado: "Fiado",
  sem_forma: "",
};

export const CABECALHO_CSV = [
  "Data",
  "Hora",
  "O que foi",
  "Como",
  "Forma",
  "Pessoa",
  "Entrou (R$)",
  "Saiu (R$)",
  "A receber (R$)",
  "Situação",
];

/**
 * CSV para abrir no Excel ou no Google Planilhas: separador ";", vírgula
 * decimal, BOM do UTF-8 (sem ele o Excel estraga os acentos) e quebra de
 * linha CRLF. Do dia mais antigo para o mais novo (ordem de planilha).
 * Anuladas entram com a situação "Anulado" (para conferir), mas fora dos
 * totais do rodapé. `totais` vem do repositório (somado no banco).
 */
export function gerarCsv(filtrados: readonly LancamentoSalvo[], totais: Totais): string {
  const linhas = [CABECALHO_CSV.join(";")];
  const ordenados = [...filtrados].sort((a, b) => -maisNovoPrimeiro(a, b));
  for (const l of ordenados) {
    const fiado = l.natureza === "venda" && l.forma_pagamento === "fiado";
    const criado = new Date(l.created_at);
    const campos = [
      dataCurta(l.data),
      Number.isNaN(criado.getTime()) ? "" : HORA.format(criado),
      l.descricao,
      rotuloDoLancamento(l),
      FORMA_CSV[formaDoExtrato(l)] ||
        (l.forma_pagamento === "outro" ? "Outra" : ""),
      l.pessoa ?? "",
      !fiado && l.tipo === "entrada" ? valorParaCsv(l.valor_centavos) : "",
      !fiado && l.tipo === "saida" ? valorParaCsv(l.valor_centavos) : "",
      fiado ? valorParaCsv(l.valor_centavos) : "",
      l.anulado_em ? "Anulado" : "",
    ];
    linhas.push(campos.map(campoCsv).join(";"));
  }
  linhas.push(
    [
      "",
      "",
      "Total (sem anuladas)",
      "",
      "",
      "",
      valorParaCsv(totais.entrou),
      valorParaCsv(totais.saiu),
      valorParaCsv(totais.fiado),
      "",
    ]
      .map(campoCsv)
      .join(";"),
  );
  return `﻿${linhas.join("\r\n")}\r\n`;
}

/** Nome do arquivo: "meiva-extrato-2026-12-01-a-2026-12-03.csv". */
export function nomeDoCsv(de: string, ate: string): string {
  return de === ate
    ? `meiva-extrato-${de}.csv`
    : `meiva-extrato-${de}-a-${ate}.csv`;
}
