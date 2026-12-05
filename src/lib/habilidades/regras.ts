import { hojeBR } from "@/lib/datas";
import { habilidade, habilidadesProntas, precisaDe, type IdHabilidade } from "./catalogo";
import type { LinhaHabilidade, Perfil, RegistroSugestao } from "./tipos";

/**
 * Regras das sugestões de habilidade. Funções puras: recebem o estado e o
 * "agora" e devolvem o estado novo. O servidor aplica estas regras; a IA só
 * pede, e não consegue furar nenhuma delas.
 *
 *   * no máximo 1 sugestão por resposta do agente;
 *   * sem teto diário fixo, mas 2 sugestões ignoradas seguidas pausam as
 *     sugestões até o fim do dia (Brasília);
 *   * 1ª recusa: pode oferecer de novo no máximo 1 vez em 30 dias, só com uma
 *     necessidade concreta da conversa; passados 30 dias, volta a disponível;
 *   * 2ª recusa: bloqueada por 60 dias; depois volta a disponível, zerada;
 *   * sugestões desligadas pela pessoa: nenhuma sugestão;
 *   * pedido explícito SEMPRE liga, em qualquer estado (o bloqueio é só para sugerir).
 */

export const DIAS_RECUSA = 30;
export const DIAS_BLOQUEIO = 60;
/** Quantas sugestões ignoradas seguidas pausam o resto do dia. */
export const IGNORADAS_PARA_PAUSAR = 2;
/** Motivo mínimo para oferecer de novo depois de uma recusa (uma frase de verdade). */
export const MOTIVO_MINIMO_REOFERTA = 15;

const DIA_MS = 24 * 60 * 60 * 1000;

export const somarDiasISO = (iso: string, dias: number) => new Date(Date.parse(iso) + dias * DIA_MS).toISOString();

/** Dias inteiros completos entre duas datas ISO (b - a). */
export const diasEntre = (a: string, b: string) => Math.floor((Date.parse(b) - Date.parse(a)) / DIA_MS);

export type EstadoSugestao =
  | { estado: "ligada" }
  | { estado: "disponivel" }
  | { estado: "recusada_1"; diasDesdeRecusa: number; podeOferecerDeNovo: boolean }
  | { estado: "bloqueada"; ate: string }
  | { estado: "indisponivel" }
  | { estado: "pausada_hoje" };

/**
 * Tira as marcas vencidas: bloqueio de 60 dias que já passou, ou 1ª recusa
 * com mais de 30 dias. Nos dois casos as recusas voltam a zero.
 */
export function normalizarLinha(linha: LinhaHabilidade, agora: string): LinhaHabilidade {
  if (linha.bloqueada_ate && Date.parse(agora) >= Date.parse(linha.bloqueada_ate)) {
    return { ...linha, recusas: 0, ultima_recusa_em: null, bloqueada_ate: null };
  }
  if (
    !linha.bloqueada_ate &&
    linha.recusas > 0 &&
    linha.ultima_recusa_em &&
    diasEntre(linha.ultima_recusa_em, agora) >= DIAS_RECUSA
  ) {
    return { ...linha, recusas: 0, ultima_recusa_em: null };
  }
  return linha;
}

/** Sugestões pausadas hoje por 2 ignoradas seguidas? A pausa só vale no dia em que começou. */
export const pausadaHoje = (perfil: Perfil, agora: string) =>
  perfil.sugestoes_pausadas_em !== null && perfil.sugestoes_pausadas_em === hojeBR(new Date(agora));

/** Estado de uma habilidade para o agente. Ordem: ligada > desligadas > pausa > bloqueio > recusa. */
export function estadoDaHabilidade(perfil: Perfil, bruta: LinhaHabilidade, agora: string): EstadoSugestao {
  const linha = normalizarLinha(bruta, agora);
  if (linha.ligada) return { estado: "ligada" };
  if (!perfil.sugestoes_ligadas) return { estado: "indisponivel" };
  if (pausadaHoje(perfil, agora)) return { estado: "pausada_hoje" };
  if (linha.bloqueada_ate) return { estado: "bloqueada", ate: linha.bloqueada_ate };
  if (linha.recusas >= 1 && linha.ultima_recusa_em) {
    const ofereceuDepois =
      linha.ultima_sugestao_em !== null && Date.parse(linha.ultima_sugestao_em) > Date.parse(linha.ultima_recusa_em);
    return {
      estado: "recusada_1",
      diasDesdeRecusa: diasEntre(linha.ultima_recusa_em, agora),
      podeOferecerDeNovo: !ofereceuDepois,
    };
  }
  return { estado: "disponivel" };
}

export type PedidoSugestao = {
  motivo: string;
  /** Já houve uma sugestão nesta resposta do agente. */
  jaSugeriuNestaResposta: boolean;
  /** Sugestões ainda sem resposta (da resposta anterior). */
  pendentes: readonly RegistroSugestao[];
  /** Para função que depende de outra: a outra está ligada? */
  baseLigada?: boolean;
};

export type Decisao = { ok: true } | { ok: false; motivo: string };

const dataCurta = (iso: string) =>
  new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "America/Sao_Paulo" }).format(
    new Date(iso),
  );

/** Pode sugerir agora? Se não, o motivo volta para o agente (que não deve insistir). */
export function podeSugerir(perfil: Perfil, linha: LinhaHabilidade, agora: string, pedido: PedidoSugestao): Decisao {
  if (!habilidade(linha.habilidade).pronta) {
    return { ok: false, motivo: "Esta habilidade ainda não existe para a pessoa. Não fale dela." };
  }
  const base = habilidade(linha.habilidade).depende_de;
  if (base && !pedido.baseLigada) {
    return {
      ok: false,
      motivo: `Esta função ${precisaDe(linha.habilidade)} ligado antes. Não sugira esta agora; se fizer sentido, sugira primeiro ${base}.`,
    };
  }
  if (pedido.jaSugeriuNestaResposta) {
    return { ok: false, motivo: "Já existe uma sugestão nesta resposta. No máximo uma por resposta: não sugira outra." };
  }
  if (pedido.pendentes.length > 0) {
    return {
      ok: false,
      motivo: "Ainda há uma sugestão sem resposta. Não sugira outra agora; continue a conversa normalmente.",
    };
  }
  const e = estadoDaHabilidade(perfil, linha, agora);
  switch (e.estado) {
    case "ligada":
      return { ok: false, motivo: "Esta habilidade já está ligada." };
    case "indisponivel":
      return { ok: false, motivo: "A pessoa desligou as sugestões. Não sugira nada; só ligue se ela pedir." };
    case "pausada_hoje":
      return {
        ok: false,
        motivo: "A pessoa deixou 2 sugestões seguidas sem resposta. Sem sugestões até amanhã; só ligue se ela pedir.",
      };
    case "bloqueada":
      return {
        ok: false,
        motivo: `A pessoa recusou esta sugestão 2 vezes. Bloqueada até ${dataCurta(e.ate)}. Não ofereça; só ligue se ela pedir.`,
      };
    case "recusada_1":
      if (!e.podeOferecerDeNovo) {
        return {
          ok: false,
          motivo: "Você já ofereceu de novo depois da recusa. Não ofereça mais; só ligue se a pessoa pedir.",
        };
      }
      if (pedido.motivo.trim().length < MOTIVO_MINIMO_REOFERTA) {
        return {
          ok: false,
          motivo: `A pessoa recusou há ${e.diasDesdeRecusa} dia(s). Só ofereça de novo com uma necessidade concreta desta conversa, explicada no motivo.`,
        };
      }
      return { ok: true };
    case "disponivel":
      return { ok: true };
  }
}

export const comSugestao = (linha: LinhaHabilidade, agora: string): LinhaHabilidade => ({
  ...normalizarLinha(linha, agora),
  ultima_sugestao_em: agora,
});

/** Recusa: a 1ª marca a data; a 2ª bloqueia por 60 dias. */
export function comRecusa(bruta: LinhaHabilidade, agora: string): LinhaHabilidade {
  const linha = normalizarLinha(bruta, agora);
  const recusas = linha.recusas + 1;
  return {
    ...linha,
    recusas,
    ultima_recusa_em: agora,
    bloqueada_ate: recusas >= 2 ? somarDiasISO(agora, DIAS_BLOQUEIO) : linha.bloqueada_ate,
  };
}

/** Ligar: vale em qualquer estado. A origem e a data ficam as da primeira vez que ligou. */
export function comLigada(linha: LinhaHabilidade, origem: NonNullable<LinhaHabilidade["origem"]>, agora: string): LinhaHabilidade {
  if (linha.ligada) return linha;
  return { ...linha, ligada: true, ligada_em: agora, origem };
}

/** Desligar só esconde (os dados ficam). aba_aberta_em fica: ao religar, a aba volta sem o selo "Novo". */
export const comDesligada = (linha: LinhaHabilidade): LinhaHabilidade => ({ ...linha, ligada: false });

/** Perfil depois de `n` sugestões ignoradas: com 2 seguidas, pausa o dia de hoje. */
export function comIgnoradas(perfil: Perfil, n: number, agora: string): Perfil {
  if (n <= 0) return perfil;
  // Depois de um dia de pausa a contagem recomeça: uma ignorada amanhã não pausa de novo.
  const pausaVencida = perfil.sugestoes_pausadas_em !== null && !pausadaHoje(perfil, agora);
  const ignoradas = (pausaVencida ? 0 : perfil.ignoradas_seguidas) + n;
  return {
    ...perfil,
    ignoradas_seguidas: ignoradas,
    sugestoes_pausadas_em: ignoradas >= IGNORADAS_PARA_PAUSAR ? hojeBR(new Date(agora)) : perfil.sugestoes_pausadas_em,
  };
}

/** Responder (sim ou não) quebra a sequência de ignoradas. */
export const comResposta = (perfil: Perfil): Perfil => ({ ...perfil, ignoradas_seguidas: 0 });

function linhaDoEstado(id: IdHabilidade, e: EstadoSugestao): string {
  const h = habilidade(id);
  const nome = `${id} (${h.nome})`;
  switch (e.estado) {
    case "ligada":
      return `- ${nome}: ligada; aparece ${h.ondeAparece}.`;
    case "disponivel":
      return `- ${nome}: desligada, disponível para sugerir. Ajuda quando: ${h.quandoAjuda}`;
    case "recusada_1":
      return e.podeOferecerDeNovo
        ? `- ${nome}: desligada; a pessoa recusou há ${e.diasDesdeRecusa} dia(s). Pode oferecer de novo só 1 vez e só com necessidade clara da conversa.`
        : `- ${nome}: desligada; recusada há ${e.diasDesdeRecusa} dia(s) e já oferecida de novo. Não ofereça.`;
    case "bloqueada":
      return `- ${nome}: desligada; recusada 2 vezes, bloqueada para sugestão até ${dataCurta(e.ate)}. Só ligue se a pessoa pedir.`;
    case "indisponivel":
    case "pausada_hoje":
      return `- ${nome}: desligada. Só ligue se a pessoa pedir.`;
  }
}

/**
 * Bloco curto injetado no prompt a cada mensagem: o modelo nunca "lembra" o
 * estado sozinho, ele lê daqui.
 */
export function blocoDeEstado(
  perfil: Perfil,
  linhas: ReadonlyMap<IdHabilidade, LinhaHabilidade>,
  agora: string,
  pendentes: readonly RegistroSugestao[],
): string {
  const sugestoes = !perfil.sugestoes_ligadas
    ? "desligadas pela pessoa (não sugira nada)"
    : pausadaHoje(perfil, agora)
      ? "pausadas até amanhã (a pessoa deixou 2 sugestões seguidas sem resposta)"
      : "ligadas (no máximo 1 por resposta)";
  const linhasTexto = habilidadesProntas().map((h) => {
    const linha = linhas.get(h.id);
    if (!linha) throw new Error(`linha ausente: ${h.id}`);
    const e = estadoDaHabilidade(perfil, linha, agora);
    if (h.depende_de && e.estado !== "ligada" && !linhas.get(h.depende_de)?.ligada) {
      return `- ${h.id} (${h.nome}): desligada; ${precisaDe(h.id)} (${h.depende_de}) ligado antes. Não sugira; se a pessoa pedir, ligue (as duas ligam juntas).`;
    }
    return linhaDoEstado(h.id, e);
  });
  const pendente = pendentes.at(-1);
  return [
    "## Habilidades da pessoa (estado de agora; use isto, não o histórico)",
    `Sugestões: ${sugestoes}.`,
    ...linhasTexto,
    ...(pendente
      ? [`Sugestão sem resposta: ${pendente.habilidade}. Se a pessoa responder sim ou não, chame responder_sugestao.`]
      : []),
  ].join("\n");
}
