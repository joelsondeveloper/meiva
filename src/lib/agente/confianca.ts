import { FUSO_BR } from "@/lib/datas";
import { formatarCentavos } from "@/lib/formatacao";
import type { LancamentoSalvo, RepositorioLancamentos } from "@/lib/lancamentos/tipos";
import { resumoDosItens } from "@/lib/estoque/textos";
import type { RepositorioEstoque } from "@/lib/estoque/tipos";

/**
 * Confiança do agente: o que ele DIZ nunca pode divergir do que está GRAVADO.
 *
 * Tudo aqui é puro (sem rede e sem relógio), para ser testado com frases exatas:
 *  - quais ferramentas escrevem e quando uma chamada contou como sucesso;
 *  - a nota "Gravado: ..." que vai para o histórico (só de sucesso);
 *  - o detector de "afirmei uma mudança" no texto final;
 *  - o bloco "Últimos registros gravados (fonte: banco)" do contexto.
 */

/** Passou disto desde o início, o agente não chama mais o modelo e responde com o que já gravou. */
export const ORCAMENTO_MS = 40_000;
/** Nenhuma chamada ao modelo pode passar disto (a rota tem 60 s); depois, é erro com o que já foi gravado. */
export const LIMITE_TOTAL_MS = 52_000;

export const INSTRUCAO_SEM_FERRAMENTA =
  "Você afirmou uma mudança sem chamar ferramenta. Chame a ferramenta certa agora ou diga que não conseguiu.";

export const FRASE_SEGURA =
  "Não consegui fazer essa mudança. Toque na anotação na lista Hoje e use Corrigir, ou me diga de novo com o valor.";

export const SEM_TEMPO_SEM_GRAVAR = "Demorei demais e não gravei nada. Pode mandar de novo?";

/** Texto para quando o agente parou (tempo, erro) depois de gravar algo. */
export const textoParcial = (gravado: readonly string[]): string =>
  `Fiz isto, mas não consegui terminar: ${gravado.map((g) => g.replace(/^Gravado:\s*/i, "")).join("; ")}.`;

// --- quais ferramentas escrevem ------------------------------------------------

/** Ferramentas que mudam algo guardado (a lista da tela, o estoque ou as funções). */
export const FERRAMENTAS_DE_ESCRITA: ReadonlySet<string> = new Set([
  "registrar_lancamentos",
  "desfazer_lancamento",
  "corrigir_lancamento",
  "registrar_entrada_estoque",
  "informar_contagem",
  "atualizar_produto",
  "arquivar_produto",
  "juntar_produtos",
  "vincular_produto",
  "resolver_pendencia",
  "ligar_habilidade",
  "desligar_habilidade",
  "responder_sugestao",
  "informar_atividade",
  "cadastrar_conta",
  "pagar_conta",
  "atualizar_conta",
  "encerrar_conta",
  "parar_sugestoes",
  "voltar_sugestoes",
]);

/** Ferramentas que só leem: com elas o agente conferiu o banco. */
export const FERRAMENTAS_DE_LEITURA: ReadonlySet<string> = new Set([
  "listar_ultimos",
  "consultar_movimentacoes",
  "consultar_resumo",
  "buscar_devedores",
  "consultar_estoque",
  "consultar_mei",
  "consultar_contas",
  "informar_cnpj",
]);

const obj = (v: unknown): Record<string, unknown> => (typeof v === "object" && v !== null ? (v as Record<string, unknown>) : {});
const temErro = (resultado: unknown) => "erro" in obj(resultado);

/** A chamada mudou algo de verdade? (erro, ou só a pergunta de confirmação, não conta.) */
export function escreveuComSucesso(nome: string, resultado: unknown): boolean {
  if (!FERRAMENTAS_DE_ESCRITA.has(nome) || temErro(resultado)) return false;
  const r = obj(resultado);
  // Só devolveu uma pergunta para a pessoa responder: nada mudou.
  if (typeof r.pergunte === "string" || typeof r.pergunta === "string") return false;
  if (nome === "pagar_conta") return r.ok === true && r.ja_pago !== true;
  if (nome === "desligar_habilidade") return r.desligada === true;
  if (nome === "arquivar_produto") return r.arquivado === true;
  if (nome === "registrar_lancamentos") return Array.isArray(r.criados) && r.criados.length > 0;
  return true;
}

export const leuSemErro = (nome: string, resultado: unknown): boolean => FERRAMENTAS_DE_LEITURA.has(nome) && !temErro(resultado);

// --- nota do que foi gravado ----------------------------------------------------

const ROTULO_NATUREZA: Record<string, string> = {
  venda: "venda",
  despesa: "despesa",
  recebimento_fiado: "recebimento de fiado",
  aporte: "aporte",
  retirada_pessoal: "retirada pessoal",
};

export const idCurto = (id: string): string => id.slice(-8);

const reais = (centavos: unknown) => (Number.isInteger(centavos) ? formatarCentavos(centavos as number) : "?");
const texto = (v: unknown) => (typeof v === "string" ? v : "");

function descreverLancamento(l: Record<string, unknown>): string {
  const natureza = ROTULO_NATUREZA[texto(l.natureza)] ?? "lançamento";
  const forma = texto(l.forma_pagamento);
  return `${natureza} ${texto(l.descricao)} ${reais(l.valor_centavos)}${forma ? ` no ${forma}` : ""}`;
}

/** "Gravado: venda 3 blusas R$ 50,00 no pix (id 00000001)": uma nota por coisa gravada. Só chamar com sucesso. */
export function notasDaGravacao(nome: string, args: unknown, resultado: unknown): string[] {
  const r = obj(resultado);
  const a = obj(args);
  switch (nome) {
    case "registrar_lancamentos":
      return (Array.isArray(r.criados) ? r.criados : []).map((c) => `Gravado: ${descreverLancamento(obj(c))} (id ${idCurto(texto(obj(c).id))})`);
    case "corrigir_lancamento": {
      const antes = obj(r.antes);
      const depois = obj(r.depois);
      return [`Gravado: correção de ${texto(depois.descricao)}: de ${reais(antes.valor_centavos)} para ${reais(depois.valor_centavos)} (id ${idCurto(texto(depois.id))})`];
    }
    case "desfazer_lancamento": {
      const d = obj(r.desfeito);
      return [`Gravado: desfeito ${descreverLancamento(d)} (id ${idCurto(texto(d.id))})`];
    }
    case "registrar_entrada_estoque": {
      const ecos = Array.isArray(r.no_comprovante) ? r.no_comprovante.map(String).join("; ") : "";
      const saida = Number.isInteger(r.saida_anotada_centavos) ? `; saída anotada ${reais(r.saida_anotada_centavos)}` : "";
      return [`Gravado: entrada no estoque${ecos ? `: ${ecos}` : ""}${saida}`];
    }
    case "informar_contagem": {
      const ecos = Array.isArray(r.no_comprovante) ? r.no_comprovante.map(String).join("; ") : "";
      return [`Gravado: contagem do estoque${ecos ? `: ${ecos}` : ""}`];
    }
    case "atualizar_produto": {
      const ren = obj(r.renomeado);
      const nomes = texto(ren.de) ? `renomeado de ${texto(ren.de)} para ${texto(ren.para)}` : `atualizado${texto(r.atualizado) ? `: ${texto(r.atualizado)}` : ""}`;
      return [`Gravado: produto ${nomes}`];
    }
    case "arquivar_produto":
      return [`Gravado: produto arquivado${texto(r.produto) ? `: ${texto(r.produto)}` : ""}`];
    case "juntar_produtos":
      return [`Gravado: produtos juntados: ${texto(r.saiu)} em ${texto(r.ficou)}`];
    case "vincular_produto":
      return [`Gravado: produto ligado ou trocado numa venda${texto(r.venda_id) ? ` (id ${idCurto(texto(r.venda_id))})` : ""}`];
    case "resolver_pendencia":
      return [`Gravado: resposta à pergunta da tela${texto(r.pergunta) ? `: ${texto(r.pergunta)}` : ""}`];
    case "ligar_habilidade":
      return [`Gravado: função ${texto(a.habilidade)} ligada`];
    case "desligar_habilidade":
      return [`Gravado: função ${texto(a.habilidade)} desligada`];
    case "responder_sugestao":
      return [`Gravado: resposta à sugestão (${a.aceitou ? "aceitou" : "recusou"} ${texto(a.habilidade)})`];
    case "informar_atividade":
      return [`Gravado: tipo de atividade ${texto(a.tipo)}`];
    case "cadastrar_conta": {
      const c = obj(r.conta);
      return [`Gravado: conta ${texto(c.nome)} todo dia ${String(c.dia ?? "?")}${Number.isInteger(c.valor_centavos) ? ` de ${reais(c.valor_centavos)}` : ""}`];
    }
    case "pagar_conta":
      return [`Gravado: ${texto(r.conta)} paga (${texto(r.competencia)}), saída de ${reais(r.valor_centavos)} (id ${idCurto(texto(r.lancamento_id))})`];
    case "atualizar_conta":
      return [`Gravado: conta ${texto(a.conta)} mudada daqui para a frente`];
    case "encerrar_conta":
      return [`Gravado: conta ${texto(a.conta)} encerrada`];
    case "parar_sugestoes":
      return ["Gravado: sugestões desligadas"];
    case "voltar_sugestoes":
      return ["Gravado: sugestões ligadas"];
    default:
      return [`Gravado: ${nome}`];
  }
}

/** Uma nota só, curta, para o histórico da conversa. */
export const juntarNotas = (notas: readonly string[], max = 400): string => {
  const t = notas.map((n) => n.replace(/^Gravado:\s*/i, "")).join("; ");
  return `Gravado: ${t.length > max ? `${t.slice(0, max - 1)}…` : t}`;
};

// --- o texto afirma uma mudança? ------------------------------------------------

export type TipoDeAfirmacao = "acao" | "estado";

const semAcento = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Verbos no passado, na primeira pessoa: "eu fiz isto". */
const VERBOS =
  "anotei|registrei|corrigi|troquei|desfiz|anulei|restaurei|liguei|desliguei|atualizei|juntei|arquivei|alterei|ajustei|mudei|lancei|gravei|salvei|adicionei|apaguei|vinculei|renomeei|refiz|contei";
/** Particípios: "foi corrigido", "ficou anotado". */
const PARTICIPIOS = "anotad|registrad|corrigid|desfeit|anulad|restaurad|trocad|atualizad|salv|gravad|lancad|alterad|ajustad|arquivad";

const NEGACAO = String.raw`(?:nao|nunca|jamais|ainda\s+nao|sem)\s+(?:\w+\s+){0,2}`;

/** "já anotei", "já registrei": confirma algo de antes (pode ser verdade, se o banco mostrar). */
const JA_FEITO = new RegExp(String.raw`\bja\s+(?:\w+\s+)?(?:${VERBOS})\b`);
const ESTADO = [
  /\bja\s+(?:esta|estao|ficou|ficaram|foi|foram)\s+(?:\w+\s+){0,2}?(?:no\s+caixa|na\s+lista|no\s+extrato|no\s+sistema|gravad|anotad|registrad|salv|lancad)/,
  /\bja\s+(?:esta|estao)\s+(?:la|ai)\b/,
  /\b(?:esta|estao)\s+(?:no\s+caixa|gravad|anotad|registrad)/,
];
const ACAO = [
  // "já anotei" é estado (ver JA_FEITO); o mesmo verbo sem "já" é ação.
  new RegExp(String.raw`(?<!\bja\s+(?:\w+\s+)?)\b(?:${VERBOS})\b`),
  new RegExp(String.raw`(?<!\bja\s+)\b(?:foi|foram|ficou|ficaram)\s+(?:\w+\s+){0,2}?(?:${PARTICIPIOS})\w*`),
  new RegExp(String.raw`^\s*(?:anotad|registrad|corrigid|desfeit|anulad|restaurad|atualizad)[oa]s?\b`),
  /\bdei\s+baixa\b/,
];

function achouSemNegacao(re: RegExp, frase: string): boolean {
  const global = new RegExp(re.source, `${re.flags.replace("g", "")}g`);
  for (const m of frase.matchAll(global)) {
    const antes = frase.slice(0, m.index);
    // "não anotei", "ainda não registrei", "não consegui ... anotei"
    if (new RegExp(`${NEGACAO}$`).test(antes)) continue;
    return true;
  }
  return false;
}

/**
 * O texto final afirma que algo foi gravado, corrigido, desfeito ou ligado?
 *  - "acao": o agente diz que ACABOU de fazer ("anotei", "corrigi...", "foi desfeito").
 *  - "estado": diz que algo já estava lá ("já está no caixa", "já anotei"): pode ser
 *    verdade, desde que ele tenha conferido o banco.
 * Perguntas e frases negadas ("não anotei", "não consegui corrigir") não contam.
 */
export function tipoDeAfirmacao(textoFinal: string): TipoDeAfirmacao | null {
  const frases = semAcento(textoFinal)
    .split(/(?<=[.!?\n])\s+|\n+/)
    .map((f) => f.trim())
    .filter((f) => f && !f.endsWith("?"));

  let estado = false;
  for (const f of frases) {
    const ehEstado = achouSemNegacao(JA_FEITO, f) || ESTADO.some((re) => achouSemNegacao(re, f));
    if (ACAO.some((re) => achouSemNegacao(re, f))) return "acao";
    if (ehEstado) estado = true;
  }
  return estado ? "estado" : null;
}

export const afirmaMudanca = (textoFinal: string): boolean => tipoDeAfirmacao(textoFinal) !== null;

/** Valores em reais citados no texto, em centavos ("R$ 1.234,50", "50 reais"). */
export function valoresCitados(textoFinal: string): number[] {
  const achados: number[] = [];
  const paraCentavos = (inteiro: string, centavos = "") => {
    const n = Number(inteiro.replace(/\./g, ""));
    return n * 100 + (centavos ? Number(centavos.padEnd(2, "0")) : 0);
  };
  for (const m of textoFinal.matchAll(/R\$\s*(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?/g)) achados.push(paraCentavos(m[1], m[2]));
  for (const m of textoFinal.matchAll(/(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?\s*reais/gi)) achados.push(paraCentavos(m[1], m[2]));
  return achados;
}

export type EstadoDoTurno = {
  /** Alguma ferramenta de escrita teve sucesso neste turno. */
  escreveu: boolean;
  /** O agente leu o banco por ferramenta neste turno (listar_ultimos, consultas). */
  leu: boolean;
  /** Valores (centavos) dos registros ativos do bloco "fonte: banco". */
  valoresNoBanco: ReadonlySet<number>;
};

/**
 * O texto afirma uma mudança que NÃO está respaldada? Respaldo:
 *  - uma ferramenta de escrita teve sucesso neste turno; ou
 *  - (só para "já está no caixa") o agente conferiu o banco: leu por ferramenta,
 *    ou cita valores e todos batem com os registros gravados.
 */
export function afirmaSemGravar(textoFinal: string, turno: EstadoDoTurno): boolean {
  const tipo = tipoDeAfirmacao(textoFinal);
  if (!tipo || turno.escreveu) return false;
  if (tipo === "estado") {
    if (turno.leu) return false;
    const citados = valoresCitados(textoFinal);
    if (citados.length > 0 && citados.every((v) => turno.valoresNoBanco.has(v))) return false;
  }
  return true;
}

// --- o que está gravado: bloco do contexto --------------------------------------

export type RegistroGravado = { lancamento: LancamentoSalvo; itens: string };

const formatarHora = new Intl.DateTimeFormat("pt-BR", { timeZone: FUSO_BR, hour: "2-digit", minute: "2-digit" });

const diaMes = (data: string) => `${data.slice(8, 10)}/${data.slice(5, 7)}`;

export function mensagemDeUltimos(registros: readonly RegistroGravado[]): string {
  const cabecalho = "Últimos registros gravados (fonte: banco; esta lista é a verdade, não a conversa):";
  const linhas = registros.length
    ? registros.map(({ lancamento: l, itens }) =>
        [
          `- ${idCurto(l.id)}`,
          `${diaMes(l.data)} ${formatarHora.format(new Date(l.created_at))}`,
          ROTULO_NATUREZA[l.natureza] ?? l.natureza,
          l.descricao,
          formatarCentavos(l.valor_centavos),
          l.forma_pagamento ?? "sem forma",
          l.anulado_em ? "ANULADO (não conta)" : "ativo",
          ...(itens ? [`itens: ${itens}`] : []),
        ].join(" · "),
      )
    : ["(nenhum registro ainda)"];
  return [
    cabecalho,
    ...linhas,
    'Para dizer "já está no caixa" ou "não vou duplicar", confira esta lista (ou chame listar_ultimos) e cite o valor gravado. Se não bater com o que a pessoa disse, não diga que já está: corrija pela ferramenta. Para corrigir ou desfazer, pegue o id completo em listar_ultimos.',
  ].join("\n");
}

/** Os N mais recentes (anulados também), com os itens das vendas. Se a leitura falhar, volta vazio (o resto segue). */
export async function lerUltimosGravados(
  repo: RepositorioLancamentos,
  estoque: RepositorioEstoque | null,
  n = 8,
): Promise<RegistroGravado[]> {
  try {
    const lista = await repo.listarExtrato(
      { de: "2000-01-01", ate: "2999-12-31", tipo: "tudo", formas: [], busca: "" },
      { incluirAnulados: true, limite: n },
    );
    let itens: Record<string, string> = {};
    if (estoque && lista.length) {
      try {
        const todos = await estoque.itensDe(lista.map((l) => l.id));
        const por = new Map<string, typeof todos>();
        for (const i of todos) por.set(i.lancamento_id, [...(por.get(i.lancamento_id) ?? []), i]);
        itens = Object.fromEntries([...por].map(([id, v]) => [id, resumoDosItens(v)]));
      } catch {
        // Sem os itens: o bloco continua útil.
      }
    }
    return lista.slice(0, n).map((l) => ({ lancamento: l, itens: itens[l.id] ?? "" }));
  } catch (e) {
    console.error("[agente] não consegui ler os últimos registros", e);
    return [];
  }
}
