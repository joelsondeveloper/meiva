import { somarDias } from "@/lib/dados/periodo";

/**
 * Filtros do Extrato completo (/extrato). Ficam na URL, para o voltar do
 * navegador, o link do agente e o "abrir de novo" darem na mesma tela.
 * Funções puras: nada aqui lê o relógio (quem chama passa `hoje`).
 *
 * URL: ?periodo=hoje|7dias|mes|mes_passado|datas&de=AAAA-MM-DD&ate=AAAA-MM-DD
 *      &tipo=entrou|saiu&forma=pix,dinheiro,cartao,fiado,sem_forma&busca=texto
 * O que está no padrão não vai para a URL.
 */

export const PERIODOS_EXTRATO = [
  { id: "hoje", rotulo: "Hoje" },
  { id: "7dias", rotulo: "7 dias" },
  { id: "mes", rotulo: "Este mês" },
  { id: "mes_passado", rotulo: "Mês passado" },
  { id: "datas", rotulo: "Escolher datas" },
] as const;
export type PeriodoExtrato = (typeof PERIODOS_EXTRATO)[number]["id"];

export const TIPOS_EXTRATO = [
  { id: "tudo", rotulo: "Tudo" },
  { id: "entrou", rotulo: "Entrou" },
  { id: "saiu", rotulo: "Saiu" },
] as const;
export type TipoExtrato = (typeof TIPOS_EXTRATO)[number]["id"];

/** "sem_forma" junta o que não tem forma informada e o "outro". */
export const FORMAS_EXTRATO = [
  { id: "pix", rotulo: "Pix" },
  { id: "dinheiro", rotulo: "Dinheiro" },
  { id: "cartao", rotulo: "Cartão" },
  { id: "fiado", rotulo: "Fiado" },
  { id: "sem_forma", rotulo: "Sem forma" },
] as const;
export type FormaExtrato = (typeof FORMAS_EXTRATO)[number]["id"];

export const PERIODO_PADRAO: Exclude<PeriodoExtrato, "datas"> = "mes";
/** Busca maior que isso é cortada (ninguém digita uma frase inteira para procurar). */
export const MAX_BUSCA = 60;
/** "Escolher datas" com intervalo maior que isso encolhe o começo (protege o servidor). */
export const MAX_DIAS_INTERVALO = 400;

export type FiltrosExtrato = {
  periodo: PeriodoExtrato;
  /** Primeiro e último dia (inclusive), já resolvidos para o período. */
  de: string;
  ate: string;
  tipo: TipoExtrato;
  /** Vazio = todas as formas. */
  formas: FormaExtrato[];
  busca: string;
};

const DATA = /^\d{4}-\d{2}-\d{2}$/;

/** Data real no formato AAAA-MM-DD (recusa 2026-02-31). */
export function ehData(v: unknown): v is string {
  if (typeof v !== "string" || !DATA.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

const umValor = (v: string | string[] | undefined) =>
  Array.isArray(v) ? v[0] : v;

/** Primeiro e último dia de um período que não é "datas". */
export function intervaloDoPeriodo(
  periodo: Exclude<PeriodoExtrato, "datas">,
  hoje: string,
): { de: string; ate: string } {
  if (periodo === "hoje") return { de: hoje, ate: hoje };
  if (periodo === "7dias") return { de: somarDias(hoje, -6), ate: hoje };
  const inicioDoMes = `${hoje.slice(0, 8)}01`;
  if (periodo === "mes") return { de: inicioDoMes, ate: hoje };
  const fimDoPassado = somarDias(inicioDoMes, -1);
  return { de: `${fimDoPassado.slice(0, 8)}01`, ate: fimDoPassado };
}

/**
 * Lê os filtros de searchParams (página) ou URLSearchParams (rota). Valor
 * inválido volta ao padrão, sem erro: um link velho ou digitado errado ainda
 * abre o extrato.
 */
export function lerFiltros(
  params: URLSearchParams | Record<string, string | string[] | undefined>,
  hoje: string,
): FiltrosExtrato {
  const get = (k: string) =>
    params instanceof URLSearchParams
      ? (params.get(k) ?? undefined)
      : umValor(params[k]);

  const p = get("periodo");
  let periodo: PeriodoExtrato = PERIODOS_EXTRATO.some((x) => x.id === p)
    ? (p as PeriodoExtrato)
    : PERIODO_PADRAO;

  let de: string;
  let ate: string;
  if (periodo === "datas") {
    const a = get("de");
    const b = get("ate");
    if (ehData(a) && ehData(b)) {
      [de, ate] = a <= b ? [a, b] : [b, a];
      if (somarDias(de, MAX_DIAS_INTERVALO) < ate)
        de = somarDias(ate, -MAX_DIAS_INTERVALO);
    } else if (ehData(a) || ehData(b)) {
      // Só uma data: vira um dia só.
      de = ate = (ehData(a) ? a : b) as string;
    } else {
      periodo = PERIODO_PADRAO;
      ({ de, ate } = intervaloDoPeriodo(PERIODO_PADRAO, hoje));
    }
  } else {
    ({ de, ate } = intervaloDoPeriodo(periodo, hoje));
  }

  const t = get("tipo");
  const tipo: TipoExtrato = TIPOS_EXTRATO.some((x) => x.id === t)
    ? (t as TipoExtrato)
    : "tudo";

  const pedidas = (get("forma") ?? "").split(",").map((s) => s.trim());
  // Na ordem dos botões, sem repetir.
  const formas = FORMAS_EXTRATO.map((f) => f.id).filter((id) =>
    pedidas.includes(id),
  );

  const busca = (get("busca") ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_BUSCA);

  return { periodo, de, ate, tipo, formas, busca };
}

/** Os filtros na URL (só o que não é padrão). Sem nada: string vazia. */
export function paraQuery(
  f: Omit<FiltrosExtrato, "de" | "ate"> &
    Partial<Pick<FiltrosExtrato, "de" | "ate">>,
): string {
  const q = new URLSearchParams();
  if (f.periodo !== PERIODO_PADRAO) q.set("periodo", f.periodo);
  if (f.periodo === "datas") {
    if (f.de) q.set("de", f.de);
    if (f.ate) q.set("ate", f.ate);
  }
  if (f.tipo !== "tudo") q.set("tipo", f.tipo);
  if (f.formas.length > 0) q.set("forma", f.formas.join(","));
  if (f.busca) q.set("busca", f.busca);
  return q.toString();
}

/** Endereço do extrato com estes filtros, ex.: "/extrato?tipo=saiu". */
export function linkDoExtrato(
  f: Parameters<typeof paraQuery>[0],
  base = "/extrato",
): string {
  const q = paraQuery(f);
  return q ? `${base}?${q}` : base;
}

/** Algum filtro além do período padrão? (mostra "Limpar filtros"). */
export function temFiltro(f: FiltrosExtrato): boolean {
  return (
    f.periodo !== PERIODO_PADRAO ||
    f.tipo !== "tudo" ||
    f.formas.length > 0 ||
    f.busca !== ""
  );
}

/** Liga ou desliga uma forma na seleção múltipla (mantém a ordem dos botões). */
export function alternarForma(
  formas: readonly FormaExtrato[],
  forma: FormaExtrato,
): FormaExtrato[] {
  const set = new Set(formas);
  if (set.has(forma)) set.delete(forma);
  else set.add(forma);
  return FORMAS_EXTRATO.map((f) => f.id).filter((id) => set.has(id));
}

/**
 * Período com nome para um intervalo, se ele bater com um dos botões
 * (link mais curto e o botão certo já marcado); senão, "datas".
 */
export function periodoDoIntervalo(
  de: string,
  ate: string,
  hoje: string,
): PeriodoExtrato {
  for (const p of PERIODOS_EXTRATO) {
    if (p.id === "datas") continue;
    const i = intervaloDoPeriodo(p.id, hoje);
    if (i.de === de && i.ate === ate) return p.id;
  }
  return "datas";
}
