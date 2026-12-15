import type OpenAI from "openai";
import { hojeBR } from "@/lib/datas";
import { SYSTEM_PROMPT_AGENTE } from "./prompt";
import type { LancamentoSalvo, MensagemChat, RepositorioLancamentos } from "@/lib/lancamentos/tipos";
import { getOpenRouterClient, getOpenRouterModel } from "@/lib/llm/openrouter";
import { DEFINICOES_FERRAMENTAS, executarFerramenta, type ContextoHabilidades } from "./ferramentas";
import { primeiroNome } from "@/lib/habilidades/boas-vindas";
import type { Cartao } from "@/lib/habilidades/cartao";
import type { IdHabilidade } from "@/lib/habilidades/catalogo";
import type { ServicoHabilidades } from "@/lib/habilidades/servico";
import type { Perfil } from "@/lib/habilidades/tipos";
import type { RespostaEstoque } from "@/lib/estoque/textos";
import type { Pendencia, RepositorioEstoque } from "@/lib/estoque/tipos";
import { abertas, desfechoDe, encerrarDaConversa } from "@/lib/estoque/pendencias";
import type { ServicoContas } from "@/lib/contas/servico";
import type { Lembrete } from "@/lib/contas/tipos";
import type { EmpresaConsultada } from "@/lib/mei/consulta";
import { PORTAL_EMPREENDEDOR, TEXTO_SEM_PARAMETROS } from "@/lib/mei/parametros";
import type { ServicoMei } from "@/lib/mei/servico";
import { cartaoDaTela } from "./ferramentas-mei";
import {
  afirmaSemGravar,
  escreveuComSucesso,
  FRASE_SEGURA,
  INSTRUCAO_SEM_FERRAMENTA,
  leuSemErro,
  LIMITE_TOTAL_MS,
  lerUltimosGravados,
  mensagemDeUltimos,
  notasDaGravacao,
  ORCAMENTO_MS,
  SEM_TEMPO_SEM_GRAVAR,
  textoParcial,
} from "./confianca";

/**
 * Agente com function calling: a IA conversa e chama as ferramentas de
 * ferramentas.ts até ter uma resposta em texto para o usuário.
 */

export const MAX_ITERACOES = 6;
export const MAX_MENSAGENS = 10;
/** Notas do sistema no contexto (fora das vagas do histórico). */
export const MAX_NOTAS = 8;

type Mensagem = OpenAI.Chat.Completions.ChatCompletionMessageParam;

/** `reasoning` é um parâmetro extra do OpenRouter que o SDK da OpenAI não conhece. */
type Params = OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming & {
  reasoning?: { effort: "low" | "medium" | "high" };
};

export type ChamadaFerramenta = { nome: string; args: unknown; resultado: unknown };

export type EntradaAgente = {
  /** Histórico da conversa (só texto). Só as últimas MAX_MENSAGENS são usadas. */
  mensagens: readonly MensagemChat[];
  /**
   * Notas do sistema ("Gravado: ...", o que a pessoa fez pela tela): as mais
   * recentes (até MAX_NOTAS) vão num bloco de contexto, sem ocupar as vagas do histórico.
   */
  notas?: readonly string[];
  /** "Hoje" (YYYY-MM-DD). Padrão: hoje em Brasília. */
  dataReferencia?: string;
  /** Sobrescreve OPENROUTER_MODEL. */
  model?: string;
  /**
   * Lançamentos da conta logada (a rota passa o da sessão; testes e o
   * comparador passam o em memória). Obrigatório: o agente nunca escolhe conta.
   */
  repositorio: RepositorioLancamentos;
  /** Padrão: cliente OpenRouter. Testes injetam um falso. */
  client?: Pick<OpenAI, "chat">;
  /**
   * Habilidades da conta logada (estado injetado no prompt a cada mensagem e
   * ferramentas de sugerir/ligar). Sem ele, o agente só cuida do caixa.
   */
  habilidades?: ServicoHabilidades;
  /** Produtos e estoque da conta logada (só usado com a função ligada). */
  estoque?: RepositorioEstoque;
  /** Relógio em ms (testes injetam um falso para o orçamento de tempo). Padrão: Date.now. */
  agora?: () => number;
  /** CNPJ, parâmetros do ano e teto do MEI da conta logada. */
  mei?: ServicoMei;
  /** Contas do mês, DAS e lembretes da conta logada. */
  contas?: ServicoContas;
};

export type SaidaAgente = {
  resposta: string;
  /** Criados nesta requisição e ainda válidos (sem os desfeitos; com as correções). */
  lancamentosCriados: LancamentoSalvo[];
  chamadas: ChamadaFerramenta[];
  /** Cartão para mostrar embaixo da resposta (sugestão ou lista de funções). */
  cartao?: Cartao | null;
  /** Alguma habilidade ligou ou desligou: a tela atualiza as abas. */
  habilidadesMudaram?: boolean;
  /** Sugestões respondidas em texto/voz nesta mensagem (a tela marca o cartão). */
  respondidas?: { habilidade: IdHabilidade; aceitou: boolean }[];
  /** Ecos do comprovante e perguntas com botões, de produtos e estoque. */
  estoque?: RespostaEstoque;
  /** Peças cuja quantidade a pessoa informou nesta mensagem. */
  contadas?: { pecaId: string; contagem: number }[];
  /** Perguntas de estoque que esta mensagem encerrou (a tela tira os botões). */
  pendencias?: { id: string; desfecho: string }[];
  /** O que foi MESMO gravado nesta mensagem ("Gravado: venda 3 blusas R$ 50,00 ..."), só de ferramenta com sucesso. */
  gravado?: string[];
  /** Lembretes de contas que esta mensagem encerrou (a tela tira os botões). */
  lembretes?: { id: string; desfecho: string }[];
  /** CNPJ consultado para a pessoa conferir na tela ("É você?"). Nunca vai para a IA. */
  cnpj?: EmpresaConsultada;
};

/** Valor em reais ou porcentagem no texto (para a trava "sem parâmetros do ano"). */
const TEM_NUMERO_LEGAL = /R\$\s*\d|\d+(?:,\d+)?\s*%/;
/** Fala de DAS, teto ou limite do MEI. */
const FALA_DE_MEI = /\b(?:DAS|teto|limite do MEI|limite de faturamento)\b/i;
const FERRAMENTAS_DE_MEI = new Set(["consultar_mei", "consultar_contas", "pagar_conta"]);

export const RESPOSTA_SEM_PARAMETROS = `${TEXTO_SEM_PARAMETROS} ${PORTAL_EMPREENDEDOR}`;
export const INSTRUCAO_MEI_SEM_FERRAMENTA =
  "Você falou de valor do MEI (DAS ou limite) sem consultar. Chame consultar_mei e use só os números que ela devolver. Se vier sem_parametros, não diga número.";

/** Os lembretes de contas que estavam na tela, para a IA entender "já paguei". */
export function mensagemDeLembretes(lista: readonly Lembrete[]): string {
  return [
    "Lembretes de contas abertos na tela (se a pessoa disser que pagou, chame pagar_conta com o nome da conta; se disser que ainda não, só responda):",
    ...lista.map((l) => `- ${l.dados.texto} (conta: ${l.dados.nome}; competência ${l.dados.competencia})`),
  ].join("\n");
}

/**
 * O agente falhou no meio (ex.: OpenRouter caiu na 2ª chamada). Carrega o que
 * JÁ foi gravado, para a API não esconder do usuário lançamentos salvos.
 */
export class ErroAgente extends Error {
  constructor(
    message: string,
    readonly lancamentosCriados: LancamentoSalvo[],
    readonly chamadas: ChamadaFerramenta[],
    options?: { cause?: unknown; gravado?: string[] },
  ) {
    super(message, options);
    this.name = "ErroAgente";
    this.gravado = options?.gravado ?? [];
  }

  /** O que já foi gravado (qualquer ferramenta de escrita, não só lançamentos). */
  readonly gravado: string[];

  get escreveu(): boolean {
    return this.gravado.length > 0 || this.lancamentosCriados.length > 0;
  }
}

const RESPOSTA_SEM_TEXTO =
  "Não consegui concluir agora. Pode repetir o que aconteceu no caixa com o valor e a forma de pagamento?";

/** As perguntas que estavam na tela, para a IA responder pela ferramenta. */
export function mensagemDePendencias(lista: readonly Pendencia[]): string {
  return [
    "Perguntas abertas na tela (se a pessoa responder a uma, chame resolver_pendencia):",
    ...lista.map((p) => `- pendencia_id ${p.id} (${p.tipo}): ${p.dados.texto}`),
  ].join("\n");
}

/** Bloco com as notas mais recentes do sistema: recibos do que foi gravado ou feito pela tela. */
export function mensagemDeNotas(notas: readonly string[]): string {
  return [
    "Notas do sistema, da mais antiga para a mais nova (recibos do que foi gravado ou feito pela tela; não são falas da pessoa nem suas):",
    ...notas.slice(-MAX_NOTAS).map((n) => `- ${n}`),
  ].join("\n");
}

/** Contexto que muda a cada requisição (o SYSTEM_PROMPT_AGENTE fica fixo, bom para cache). */
export function mensagemDeContexto(
  dataReferencia: string,
  habilidades?: { bloco: string; perfil: Perfil },
): string {
  const base = `Data de referência (hoje): ${dataReferencia}. Valores sempre em centavos nas ferramentas.`;
  if (!habilidades) return base;
  const { perfil, bloco } = habilidades;
  const nome = primeiroNome(perfil.nome);
  const quem = [
    nome ? `A pessoa se chama ${nome} (use o primeiro nome de vez em quando, quando for natural; não em toda frase).` : null,
    perfil.segmento ? `Ela vende: ${perfil.segmento}.` : null,
  ].filter(Boolean);
  return [base, ...quem, "", bloco].join("\n");
}

function lerArgs(json: string): unknown {
  try {
    return json.trim() ? JSON.parse(json) : {};
  } catch {
    return json;
  }
}

export async function agente(entrada: EntradaAgente): Promise<SaidaAgente> {
  const chamadas: ChamadaFerramenta[] = [];
  const criados = new Map<string, LancamentoSalvo>();
  const gravado: string[] = [];
  try {
    return await loop(entrada, chamadas, criados, gravado);
  } catch (e) {
    const detalhe = e instanceof Error ? e.message : String(e);
    throw new ErroAgente(`Falha no agente: ${detalhe}`, [...criados.values()], chamadas, { cause: e, gravado });
  }
}

async function loop(
  entrada: EntradaAgente,
  chamadas: ChamadaFerramenta[],
  criados: Map<string, LancamentoSalvo>,
  gravado: string[],
): Promise<SaidaAgente> {
  const agora = entrada.agora ?? Date.now;
  const inicio = agora();
  const client = entrada.client ?? getOpenRouterClient();
  const model = entrada.model ?? getOpenRouterModel();
  const hoje = entrada.dataReferencia ?? hojeBR();
  const habilidades: ContextoHabilidades | undefined = entrada.habilidades
    ? { servico: entrada.habilidades, resposta: { sugeriu: false } }
    : undefined;
  const ctx = { repo: entrada.repositorio, hoje, habilidades, estoque: entrada.estoque, mei: entrada.mei, contas: entrada.contas };
  const estadoHabilidades = entrada.habilidades ? await entrada.habilidades.contextoParaAgente() : undefined;
  let cartao: Cartao | null = null;
  let habilidadesMudaram = false;
  const respondidas: NonNullable<SaidaAgente["respondidas"]> = [];

  // O que já estava aberto antes desta mensagem: respondido ou encerrado até o fim dela.
  const deEstoque = entrada.estoque && (await entrada.habilidades?.ligada("produtos")) ? entrada.estoque : null;
  const antes = deEstoque ? await abertas(deEstoque) : [];
  const pendencias = new Map<string, string>();
  const estoque: RespostaEstoque = { ecos: [], perguntas: [] };
  const contadas: NonNullable<SaidaAgente["contadas"]> = [];

  // Lembretes de contas abertos: a resposta em texto ("já paguei") vale; o resto fecha no fim.
  const lembretesAntes: Lembrete[] = entrada.contas ? await entrada.contas.lembretesAbertos().catch(() => []) : [];
  const contasPagas = new Set<string>();
  const lembretes: { id: string; desfecho: string }[] = [];
  let cnpj: EmpresaConsultada | undefined;
  let semParametros = false;
  let consultouMei = false;
  let retentouMei = false;

  // A verdade do banco, a cada mensagem: o que a IA diz tem que bater com isto.
  const recentes = await lerUltimosGravados(entrada.repositorio, deEstoque);
  const turno = {
    escreveu: false,
    leu: false,
    valoresNoBanco: new Set(recentes.filter((r) => !r.lancamento.anulado_em).map((r) => r.lancamento.valor_centavos)),
  };

  const mensagens: Mensagem[] = [
    { role: "system", content: SYSTEM_PROMPT_AGENTE },
    {
      role: "system",
      content: [
        mensagemDeContexto(hoje, estadoHabilidades),
        "",
        mensagemDeUltimos(recentes),
        ...(antes.length ? ["", mensagemDePendencias(antes)] : []),
        ...(lembretesAntes.length ? ["", mensagemDeLembretes(lembretesAntes)] : []),
        ...(entrada.notas?.length ? ["", mensagemDeNotas(entrada.notas)] : []),
      ].join("\n"),
    },
    ...entrada.mensagens.slice(-MAX_MENSAGENS).map((m) => ({ role: m.role, content: m.content })),
  ];

  async function encerrar(resposta: string): Promise<SaidaAgente> {
    if (deEstoque) {
      for (const f of await encerrarDaConversa(deEstoque, antes)) pendencias.set(f.id, f.desfecho);
      // Pergunta criada e já respondida na mesma mensagem: nasce sem botões.
      for (const [i, p] of estoque.perguntas.entries()) {
        const atual = await deEstoque.pendencia(p.id).catch(() => null);
        if (atual?.estado === "resolvida") estoque.perguntas[i] = { ...p, resposta: desfechoDe(atual) };
      }
    }
    if (entrada.contas && lembretesAntes.length) {
      lembretes.push(...(await entrada.contas.encerrarDaConversa(lembretesAntes, contasPagas).catch(() => [])));
    }
    return saida(resposta);
  }

  const saida = (resposta: string): SaidaAgente => ({
    ...(pendencias.size ? { pendencias: [...pendencias].map(([id, desfecho]) => ({ id, desfecho })) } : {}),
    resposta,
    lancamentosCriados: [...criados.values()],
    chamadas,
    cartao: cartao ?? cartaoDaTela(chamadas),
    habilidadesMudaram,
    respondidas,
    estoque,
    contadas,
    gravado: [...gravado],
    ...(lembretes.length ? { lembretes } : {}),
    ...(cnpj ? { cnpj } : {}),
  });

  let limite = MAX_ITERACOES;
  let retentou = false;
  for (let iteracao = 1; iteracao <= limite; iteracao++) {
    // Estourou o tempo: não chama mais o modelo; diz só o que está gravado.
    if (iteracao > 1 && agora() - inicio > ORCAMENTO_MS) {
      console.warn("[agente] orçamento de tempo estourado", { iteracao, gravado: gravado.length });
      return encerrar(gravado.length ? textoParcial(gravado) : SEM_TEMPO_SEM_GRAVAR);
    }
    const ultima = iteracao >= limite;
    const params: Params = {
      model,
      temperature: 0,
      max_tokens: 3000,
      reasoning: { effort: "low" },
      messages: mensagens,
      tools: DEFINICOES_FERRAMENTAS,
      // Na última volta a IA tem que responder em texto.
      tool_choice: ultima ? "none" : "auto",
    };

    // Nenhuma chamada passa do limite da rota: se travar, vira erro com o que já foi gravado.
    const signal = AbortSignal.timeout(Math.max(5_000, LIMITE_TOTAL_MS - (agora() - inicio)));
    const resposta = await client.chat.completions.create(params, { signal });
    const msg = resposta.choices[0]?.message;
    if (!msg) return encerrar(RESPOSTA_SEM_TEXTO);

    const toolCalls = (msg.tool_calls ?? []).filter((c) => c.type === "function");
    if (toolCalls.length === 0 || ultima) {
      const final = msg.content?.trim() || "";
      // Trava: dizer "anotei/corrigi/já está no caixa" sem nada gravado é mentira.
      if (final && afirmaSemGravar(final, turno)) {
        console.warn("[agente] afirmou mudança sem gravar", { retentou, texto: final.slice(0, 200) });
        if (!retentou) {
          retentou = true;
          mensagens.push({ role: "assistant", content: final }, { role: "user", content: INSTRUCAO_SEM_FERRAMENTA });
          // A volta de reparo tem as ferramentas liberadas, e ainda sobra uma para o texto final.
          limite = Math.max(limite, iteracao + 2);
          continue;
        }
        return encerrar(FRASE_SEGURA);
      }
      // Princípio: valor legal do MEI só dos parâmetros do ano. Sem eles, nenhum número.
      if (final && semParametros && TEM_NUMERO_LEGAL.test(final)) {
        console.warn("[agente] número do MEI sem parâmetros do ano", { texto: final.slice(0, 200) });
        return encerrar(RESPOSTA_SEM_PARAMETROS);
      }
      if (final && entrada.mei && !consultouMei && FALA_DE_MEI.test(final) && TEM_NUMERO_LEGAL.test(final)) {
        if (!retentouMei && !ultima) {
          retentouMei = true;
          mensagens.push({ role: "assistant", content: final }, { role: "user", content: INSTRUCAO_MEI_SEM_FERRAMENTA });
          limite = Math.max(limite, iteracao + 2);
          continue;
        }
        return encerrar(RESPOSTA_SEM_PARAMETROS);
      }
      return encerrar(final || RESPOSTA_SEM_TEXTO);
    }

    // Devolve a mensagem inteira (alguns provedores mandam `reasoning` junto e precisam dele de volta).
    mensagens.push({ ...msg, tool_calls: toolCalls } as Mensagem);

    for (const call of toolCalls) {
      const { name, arguments: argsJson } = call.function;
      const { resultado, efeitos } = await executarFerramenta(name, argsJson, ctx);
      const args = lerArgs(argsJson);
      chamadas.push({ nome: name, args, resultado });
      if (escreveuComSucesso(name, resultado)) {
        turno.escreveu = true;
        gravado.push(...notasDaGravacao(name, args, resultado));
      }
      if (leuSemErro(name, resultado)) turno.leu = true;

      for (const l of efeitos.criados ?? []) criados.set(l.id, l);
      if (efeitos.anulado) criados.delete(efeitos.anulado.id);
      if (efeitos.corrigido) {
        // Venda com peças: a correção cria outro no lugar do antigo.
        const antes = efeitos.substituiu ?? efeitos.corrigido.id;
        if (criados.delete(antes)) criados.set(efeitos.corrigido.id, efeitos.corrigido);
      }
      if (efeitos.estoque) {
        estoque.ecos.push(...efeitos.estoque.ecos);
        // A mesma pergunta (mesma peça) fica uma vez só, com os números mais novos.
        for (const p of efeitos.estoque.perguntas) {
          estoque.perguntas = [...estoque.perguntas.filter((x) => x.chave !== p.chave), p];
        }
      }
      if (efeitos.contadas) {
        contadas.push(...efeitos.contadas);
        estoque.perguntas = estoque.perguntas.filter((p) => p.tipo !== "contagem" || !efeitos.contadas!.some((c) => c.pecaId === p.pecaId));
      }
      // Um cartão por resposta. O link do extrato é o menos importante: não tira uma sugestão nem a lista de funções.
      if (efeitos.cartao && (cartao === null || efeitos.cartao.tipo !== "link")) cartao = efeitos.cartao;
      if (efeitos.habilidadesMudaram) habilidadesMudaram = true;
      if (efeitos.respondida) respondidas.push(efeitos.respondida);
      for (const f of efeitos.pendencias ?? []) pendencias.set(f.id, f.desfecho);
      for (const k of efeitos.contasPagas ?? []) contasPagas.add(k);
      if (efeitos.cnpj) cnpj = efeitos.cnpj;
      if (efeitos.semParametros) semParametros = true;
      if (FERRAMENTAS_DE_MEI.has(name)) consultouMei = true;

      mensagens.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(resultado) });
    }
  }

  return encerrar(RESPOSTA_SEM_TEXTO);
}
