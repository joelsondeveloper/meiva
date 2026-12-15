import type OpenAI from "openai";
import { z } from "zod";
import {
  FormaPagamento,
  LancamentoBaseSchema,
  Natureza,
  TIPO_DA_NATUREZA,
  TipoLancamento,
  type Lancamento,
} from "@/lib/interpreter/schema";
import { normalizarPessoa, pessoaCasa } from "@/lib/lancamentos/pessoa";
import { semDetalhes, type DevedorResumo } from "@/lib/lancamentos/saldo";
import type { LancamentoSalvo, RepositorioLancamentos } from "@/lib/lancamentos/tipos";
import { LINK_SEUS_DADOS, type Cartao } from "@/lib/habilidades/cartao";
import { habilidade, habilidadesProntas, type IdHabilidade } from "@/lib/habilidades/catalogo";
import type { ServicoHabilidades } from "@/lib/habilidades/servico";
import { linkDoExtrato, MAX_BUSCA, periodoDoIntervalo } from "@/lib/extrato/filtros";
import { ErroNomeRepetido, semEstoqueNoBanco, type RepositorioEstoque } from "@/lib/estoque/tipos";
import type { RespostaEstoque } from "@/lib/estoque/textos";
import { fecharAbertas } from "@/lib/estoque/pendencias";
import type { ServicoContas } from "@/lib/contas/servico";
import type { EmpresaConsultada } from "@/lib/mei/consulta";
import type { ServicoMei } from "@/lib/mei/servico";
import { ErroFerramenta } from "./erro-ferramenta";
import {
  atualizarConta,
  AtualizarContaArgs,
  cadastrarConta,
  CadastrarContaArgs,
  consultarContas,
  ConsultarContasArgs,
  consultarMei,
  dicaDeContaRepetida,
  encerrarConta,
  EncerrarContaArgs,
  informarAtividade,
  InformarAtividadeArgs,
  informarCnpj,
  InformarCnpjArgs,
  pagarConta,
  PagarContaArgs,
} from "./ferramentas-mei";
import {
  arquivarProduto,
  ArquivarArgs,
  atualizarProduto,
  AtualizarProdutoArgs,
  consultarEstoque,
  ConsultarEstoqueArgs,
  ContagemArgs,
  ecosDeDevolucao,
  EntradaArgs,
  funcoesDeProdutos,
  informarContagem,
  ItemVendaArgs,
  juntarProdutos,
  JuntarArgs,
  planejar,
  registrarEntrada,
  resolverPendencia,
  ResolverPendenciaArgs,
  retornoDaVenda,
  vincularProduto,
  VincularArgs,
  type PlanoOk,
} from "./ferramentas-estoque";

export { ErroFerramenta };

/**
 * Ferramentas do agente. Cada uma tem um schema Zod para os argumentos e roda
 * no servidor: a IA só escolhe a ferramenta e os argumentos, e tudo é validado
 * aqui antes de tocar no banco. Nada de SQL livre.
 *
 * Erros (argumento inválido, regra de negócio, id inexistente) NÃO lançam
 * exceção: viram `{ erro }` e voltam para a IA, que pode corrigir ou perguntar.
 */

export type ContextoFerramentas = {
  repo: RepositorioLancamentos;
  /** "Hoje" no fuso de Brasília (YYYY-MM-DD). Datas futuras são recusadas. */
  hoje: string;
  /**
   * Habilidades da conta logada. Ausente (testes antigos, comparador de
   * modelos): as ferramentas de habilidade respondem que não estão disponíveis.
   */
  habilidades?: ContextoHabilidades;
  /** Produtos e estoque da conta logada. Só usado com a função ligada. */
  estoque?: RepositorioEstoque;
  /** CNPJ, parâmetros e teto do MEI. */
  mei?: ServicoMei;
  /** Contas do mês e o DAS. */
  contas?: ServicoContas;
};

/** Estado de UMA resposta do agente (para "no máximo 1 sugestão por resposta"). */
export type ContextoHabilidades = {
  servico: ServicoHabilidades;
  resposta: { sugeriu: boolean };
};

/** O que a ferramenta mudou no banco (o agente usa para montar lancamentosCriados). */
export type Efeitos = {
  criados?: LancamentoSalvo[];
  anulado?: LancamentoSalvo;
  corrigido?: LancamentoSalvo;
  /** Cartão para a tela mostrar embaixo da resposta. */
  cartao?: Cartao;
  /** Alguma habilidade ligou ou desligou (a tela atualiza as abas). */
  habilidadesMudaram?: boolean;
  /** A pessoa respondeu em texto/voz a uma sugestão (a tela marca o cartão). */
  respondida?: { habilidade: IdHabilidade; aceitou: boolean };
  /** Ecos do comprovante e perguntas com botões, de produtos e estoque. */
  estoque?: RespostaEstoque;
  /** Peças cuja quantidade a pessoa informou (a tela marca a pergunta). */
  contadas?: { pecaId: string; contagem: number }[];
  /** Perguntas de estoque encerradas agora (a tela tira os botões). */
  pendencias?: { id: string; desfecho: string }[];
  /** A correção criou outro lançamento no lugar deste id (venda com peças). */
  substituiu?: string;
  /** CNPJ consultado para a pessoa conferir ("É você?"). Vai só para a tela, nunca para a IA nem para o histórico. */
  cnpj?: EmpresaConsultada;
  /** Contas pagas nesta mensagem (`contaId:competencia`): o lembrete aberto fecha como "pago". */
  contasPagas?: string[];
  /** Alguma ferramenta respondeu sem os parâmetros do ano: a resposta final não pode ter valor em reais. */
  semParametros?: boolean;
};

export type ExecucaoFerramenta = {
  resultado: unknown;
  efeitos: Efeitos;
};

const VALOR_MAXIMO = 100_000_000; // R$ 1.000.000,00 num lançamento só é quase certamente erro.

const Valor = z.number().int().positive().max(VALOR_MAXIMO);
const Data = z.iso.date();
const Id = z.uuid();
const Pessoa = z.string().trim().min(1).max(80);

/** Visão compacta do lançamento para a IA (menos tokens). */
function paraIA(l: LancamentoSalvo) {
  return {
    id: l.id,
    tipo: l.tipo,
    natureza: l.natureza,
    valor_centavos: l.valor_centavos,
    descricao: l.descricao,
    forma_pagamento: l.forma_pagamento,
    pessoa: l.pessoa,
    data: l.data,
  };
}

/** Regras que valem para criar e para corrigir. Devolve a mensagem do problema ou null. */
export function violacaoDeRegra(l: Lancamento, hoje: string): string | null {
  if (l.tipo !== TIPO_DA_NATUREZA[l.natureza]) {
    return `natureza "${l.natureza}" exige tipo "${TIPO_DA_NATUREZA[l.natureza]}".`;
  }
  if (l.data > hoje) return `data ${l.data} está no futuro (hoje é ${hoje}).`;
  if (l.forma_pagamento === "fiado" && (l.natureza === "aporte" || l.natureza === "retirada_pessoal")) {
    return `${l.natureza} não pode ser fiado.`;
  }
  if (l.natureza === "recebimento_fiado") {
    if (l.forma_pagamento === "fiado") return "recebimento de fiado precisa da forma realmente usada (pix, dinheiro...), não fiado.";
    if (!l.pessoa) return "recebimento de fiado precisa da pessoa que pagou.";
  }
  if (l.natureza === "venda" && l.forma_pagamento === "fiado" && !l.pessoa) {
    return "venda fiado precisa do nome do cliente (pessoa).";
  }
  return null;
}

async function devedores(repo: RepositorioLancamentos): Promise<DevedorResumo[]> {
  return semDetalhes(await repo.aReceber()).porPessoa;
}

function casarDevedores(lista: DevedorResumo[], consulta: string): DevedorResumo[] {
  const q = normalizarPessoa(consulta);
  return lista.filter((d) => pessoaCasa(q, normalizarPessoa(d.pessoa)));
}

// --- registrar_lancamentos ---------------------------------------------------

const LancamentoArgs = LancamentoBaseSchema.extend({
  /** Opcional: se vier, precisa bater com a natureza; se não vier, é deduzido dela. */
  tipo: TipoLancamento.optional(),
  natureza: Natureza,
  valor_centavos: Valor.optional().describe("Total em centavos. Só omita numa venda com itens que têm preço guardado."),
  descricao: z.string().trim().min(1).max(120),
  forma_pagamento: FormaPagamento.optional(),
  pessoa: Pessoa.nullable().optional(),
  data: Data,
  itens: z.array(ItemVendaArgs).max(20).optional().describe("Só em venda, com Produtos e preços ligado: o que foi vendido."),
});

export const RegistrarArgs = z.object({
  lancamentos: z.array(LancamentoArgs).min(1).max(20),
});

export async function registrarLancamentos(
  args: z.infer<typeof RegistrarArgs>,
  ctx: ContextoFerramentas,
): Promise<ExecucaoFerramenta> {
  const { repo, hoje } = ctx;
  const comItens = args.lancamentos.some((a) => a.natureza === "venda" && a.itens?.length);
  const produtos = comItens ? await funcoesDeProdutos(ctx) : null;
  const planos: (PlanoOk | null)[] = [];
  const lista = await devedores(repo);
  const avisos: string[] = [];
  const prontos: Lancamento[] = [];

  for (const [i, a] of args.lancamentos.entries()) {
    const plano = produtos && a.natureza === "venda" && a.itens?.length ? planejar(a.itens, a.valor_centavos ?? null, produtos.produtos) : null;
    const valor = a.valor_centavos ?? plano?.valor_centavos;
    if (!valor) throw new ErroFerramenta(`lancamentos[${i}]: falta o valor. Pergunte por quanto foi. Nada foi registrado.`);
    planos.push(plano);
    const l: Lancamento = {
      tipo: a.tipo ?? TIPO_DA_NATUREZA[a.natureza],
      natureza: a.natureza,
      valor_centavos: valor,
      descricao: a.descricao,
      forma_pagamento: a.forma_pagamento ?? null,
      pessoa: a.pessoa ?? null,
      data: a.data,
    };

    const problema = violacaoDeRegra(l, hoje);
    if (problema) throw new ErroFerramenta(`lancamentos[${i}]: ${problema} Nada foi registrado.`);

    // Recebimento usa o nome de quem deve, para o "a receber" bater.
    if (l.natureza === "recebimento_fiado" && l.pessoa) {
      const casados = casarDevedores(lista, l.pessoa);
      if (casados.length > 1) {
        throw new ErroFerramenta(
          `lancamentos[${i}]: mais de uma pessoa com fiado casa com "${l.pessoa}". Pergunte qual. Nada foi registrado.`,
          { candidatos: casados },
        );
      }
      if (casados.length === 1) {
        const devedor = casados[0];
        l.pessoa = devedor.pessoa;
        if (l.valor_centavos > devedor.valor_centavos) {
          avisos.push(`${devedor.pessoa} devia ${devedor.valor_centavos} centavos; o recebimento é maior que a dívida.`);
        }
      } else {
        avisos.push(`Não havia fiado em aberto para "${l.pessoa}".`);
      }
    }
    prontos.push(l);
  }

  let criados: LancamentoSalvo[] | null = null;
  let retorno: Awaited<ReturnType<typeof retornoDaVenda>> | null = null;
  if (produtos) {
    try {
      // Tudo numa operação só: venda, peças e contagem.
      const r = await produtos.estoque.registrarVendas(prontos.map((lancamento, i) => ({ lancamento, itens: planos[i]?.itens ?? [] })));
      criados = r.criados;
      retorno = await retornoDaVenda(
        r.efeitos,
        r.criados.flatMap((lancamento, i) => (planos[i] ? [{ lancamento, plano: planos[i] }] : [])),
        produtos,
      );
    } catch (e) {
      // Só quando nada foi gravado (banco sem a migração): a venda não se perde.
      if (!semEstoqueNoBanco(e)) throw e;
    }
  }
  criados ??= await repo.inserir(prontos);
  // Mesma despesa em outro mês: "Quer que eu lembre todo mês?" (só sugere).
  const dica = await dicaDeContaRepetida(
    ctx,
    criados.filter((l) => l.natureza === "despesa"),
  ).catch(() => null);
  return {
    resultado: {
      criados: criados.map(paraIA),
      ...(avisos.length ? { avisos } : {}),
      ...retorno?.paraIA,
      ...(dica ? { dica_conta_do_mes: dica } : {}),
    },
    efeitos: { criados, ...(retorno ? { estoque: retorno.estoque } : {}) },
  };
}

// --- buscar_devedores --------------------------------------------------------

export const BuscarDevedoresArgs = z.object({
  pessoa: Pessoa.optional(),
});

export async function buscarDevedores(
  args: z.infer<typeof BuscarDevedoresArgs>,
  { repo }: ContextoFerramentas,
): Promise<ExecucaoFerramenta> {
  const aReceber = semDetalhes(await repo.aReceber());
  const lista = aReceber.porPessoa;
  if (!args.pessoa) {
    return {
      resultado: { devedores: lista, total: aReceber.total },
      efeitos: {},
    };
  }

  const casados = casarDevedores(lista, args.pessoa);
  if (casados.length > 1) {
    return {
      resultado: {
        ambiguo: true,
        mensagem: `Mais de uma pessoa casa com "${args.pessoa}". Pergunte ao usuário qual delas.`,
        candidatos: casados,
      },
      efeitos: {},
    };
  }
  return {
    resultado: {
      devedores: casados,
      // Aqui sobra no máximo uma pessoa (mais de uma é "ambiguo").
      total: casados[0]?.valor_centavos ?? 0,
      ...(casados.length === 0 ? { mensagem: `Nenhum fiado em aberto para "${args.pessoa}".` } : {}),
    },
    efeitos: {},
  };
}

// --- consultar_resumo --------------------------------------------------------

export const ConsultarResumoArgs = z
  .object({ de: Data, ate: Data })
  .refine((a) => a.de <= a.ate, { message: "de precisa ser menor ou igual a ate." });

export async function consultarResumo(
  args: z.infer<typeof ConsultarResumoArgs>,
  { repo }: ContextoFerramentas,
): Promise<ExecucaoFerramenta> {
  const [periodo, aReceber] = await Promise.all([repo.somarPeriodo(args.de, args.ate), repo.aReceber()]);
  return {
    resultado: {
      de: args.de,
      ate: args.ate,
      quantidade_lancamentos: periodo.quantidade,
      ...periodo.resumo,
      // Global (todos os fiados em aberto), não só do período.
      a_receber: semDetalhes(aReceber),
    },
    efeitos: {},
  };
}

// --- listar_ultimos ----------------------------------------------------------

export const ListarUltimosArgs = z.object({
  n: z.number().int().min(1).max(10).default(5),
});

export async function listarUltimos(
  args: z.infer<typeof ListarUltimosArgs>,
  { repo }: ContextoFerramentas,
): Promise<ExecucaoFerramenta> {
  const ultimos = await repo.ultimos(args.n);
  return { resultado: { lancamentos: ultimos.map(paraIA) }, efeitos: {} };
}

// --- consultar_movimentacoes -------------------------------------------------

/** Até quantas movimentações voltam para a IA (o resto ela vê só nos totais e no link). */
export const MAX_ITENS_CONSULTA = 15;

export const ConsultarMovimentacoesArgs = z
  .object({
    de: Data,
    ate: Data,
    tipo: z.enum(["tudo", "entrou", "saiu"]).default("tudo"),
    formas: z.array(z.enum(["pix", "dinheiro", "cartao", "fiado", "sem_forma"])).max(5).default([]),
    busca: z.string().trim().max(MAX_BUSCA).default(""),
  })
  .refine((a) => a.de <= a.ate, { message: "de precisa ser menor ou igual a ate." });

/**
 * Lista as movimentações de um período com filtros (tipo, forma, palavra),
 * com os totais. Se o Extrato completo estiver ligado, a tela ganha um botão
 * para o /extrato com os mesmos filtros.
 */
export async function consultarMovimentacoes(
  args: z.infer<typeof ConsultarMovimentacoesArgs>,
  { repo, hoje, habilidades }: ContextoFerramentas,
): Promise<ExecucaoFerramenta> {
  const filtros = { periodo: periodoDoIntervalo(args.de, args.ate, hoje), ...args, formas: [...new Set(args.formas)] };
  const [totais, itens] = await Promise.all([
    repo.totaisDoExtrato(filtros),
    repo.listarExtrato(filtros, { incluirAnulados: false, limite: MAX_ITENS_CONSULTA }),
  ]);

  const extratoLigado = habilidades ? await habilidades.servico.ligada("extrato_completo") : false;
  const link = linkDoExtrato(filtros);
  return {
    resultado: {
      de: args.de,
      ate: args.ate,
      totais: {
        entrou_centavos: totais.entrou,
        saiu_centavos: totais.saiu,
        saldo_centavos: totais.saldo,
        vendido_fiado_centavos: totais.fiado,
        quantidade: totais.quantidade,
      },
      movimentacoes: itens.map(paraIA),
      mais_antigas_fora_da_lista: Math.max(0, totais.quantidade - itens.length),
      extrato_ligado: extratoLigado,
      ...(extratoLigado
        ? { botao_na_tela: "A tela mostra um botão para abrir o extrato com estes filtros. Diga que é só tocar nele." }
        : {}),
    },
    efeitos: extratoLigado ? { cartao: { tipo: "link", href: link, rotulo: "Ver no extrato" } } : {},
  };
}

// --- desfazer_lancamento -----------------------------------------------------

export const DesfazerArgs = z.object({ id: Id });

export async function desfazerLancamento(
  args: z.infer<typeof DesfazerArgs>,
  ctx: ContextoFerramentas,
): Promise<ExecucaoFerramenta> {
  const { repo } = ctx;
  const atual = await repo.buscarPorId(args.id);
  if (!atual) throw new ErroFerramenta(`Lançamento ${args.id} não existe. Use listar_ultimos para achar o id.`);
  if (atual.anulado_em) throw new ErroFerramenta(`Lançamento ${args.id} já estava desfeito.`);

  const produtos = atual.natureza === "venda" ? await funcoesDeProdutos(ctx) : null;
  if (produtos?.contando && (await produtos.estoque.itensDe([args.id])).length) {
    const r = await produtos.estoque.anularVenda(args.id);
    if (!r) throw new ErroFerramenta(`Não consegui desfazer ${args.id}.`);
    await fecharAbertas(produtos.estoque, (p) => p.lancamento_id === args.id, () => "a venda foi desfeita");
    const ecos = ecosDeDevolucao(r.efeitos).map((e) => ({ ...e, lancamentoId: null }));
    return {
      resultado: { desfeito: paraIA(r.lancamento), pecas_devolvidas: ecos.map((e) => e.texto) },
      efeitos: { anulado: r.lancamento, estoque: { ecos, perguntas: [] } },
    };
  }
  const anulado = await repo.anular(args.id);
  if (!anulado) throw new ErroFerramenta(`Não consegui desfazer ${args.id}.`);
  if (produtos) await fecharAbertas(produtos.estoque, (p) => p.lancamento_id === args.id, () => "a venda foi desfeita");
  return { resultado: { desfeito: paraIA(anulado) }, efeitos: { anulado } };
}

// --- corrigir_lancamento -----------------------------------------------------

export const CorrigirArgs = z
  .object({
    id: Id,
    valor_centavos: Valor.optional(),
    descricao: z.string().trim().min(1).max(120).optional(),
    forma_pagamento: FormaPagamento.optional(),
    data: Data.optional(),
    pessoa: Pessoa.nullable().optional(),
    itens: z.array(ItemVendaArgs).min(1).max(20).optional().describe("Venda com peças: a lista NOVA completa (ex.: 'eram 4, não 3')."),
  })
  .refine((a) => Object.keys(a).some((k) => k !== "id"), {
    message: "Informe pelo menos um campo para corrigir.",
  });

export async function corrigirLancamento(
  args: z.infer<typeof CorrigirArgs>,
  ctx: ContextoFerramentas,
): Promise<ExecucaoFerramenta> {
  const { repo, hoje } = ctx;
  const { id, itens, ...campos } = args;
  const atual = await repo.buscarPorId(id);
  if (!atual) throw new ErroFerramenta(`Lançamento ${id} não existe. Use listar_ultimos para achar o id.`);
  if (atual.anulado_em) throw new ErroFerramenta(`Lançamento ${id} foi desfeito e não pode ser corrigido.`);

  const problema = violacaoDeRegra({ ...atual, ...campos }, hoje);
  if (problema) throw new ErroFerramenta(`${problema} Nada foi alterado.`);

  const produtos = atual.natureza === "venda" ? await funcoesDeProdutos(ctx) : null;
  if (itens && produtos) {
    const antigos = await produtos.estoque.itensDe([id]);
    if (antigos.length) {
      const plano = planejar(itens, campos.valor_centavos ?? null, produtos.produtos);
      const { id: _id, created_at: _c, anulado_em: _a, ...base } = atual;
      void [_id, _c, _a];
      const r = await produtos.estoque.substituirVenda(
        id,
        { ...base, ...campos, valor_centavos: plano.valor_centavos },
        plano.itens,
      );
      if (!r) throw new ErroFerramenta(`Não consegui corrigir ${id}.`);
      // A lista nova vale: as perguntas da venda antiga se encerram.
      await fecharAbertas(produtos.estoque, (p) => p.lancamento_id === id, () => "a venda foi corrigida");
      const retorno = await retornoDaVenda(r.efeitos, [{ lancamento: r.criado, plano }], produtos);
      return {
        resultado: { antes: paraIA(atual), depois: paraIA(r.criado), ...retorno.paraIA },
        efeitos: { corrigido: r.criado, substituiu: id, estoque: retorno.estoque },
      };
    }
  }
  if (Object.keys(campos).length === 0) {
    throw new ErroFerramenta("Esta venda não tem peças ligadas: corrija o valor ou a descrição.");
  }

  const corrigido = await repo.atualizar(id, campos);
  if (!corrigido) throw new ErroFerramenta(`Não consegui corrigir ${id}.`);
  return {
    resultado: { antes: paraIA(atual), depois: paraIA(corrigido) },
    efeitos: { corrigido, ...(corrigido.id !== id ? { substituiu: id } : {}) },
  };
}

// --- habilidades -------------------------------------------------------------

/** Só as prontas: a IA nem vê o id das que ainda não existem. */
const IdsProntos = () => {
  const ids = habilidadesProntas().map((h) => h.id) as [IdHabilidade, ...IdHabilidade[]];
  return z.enum(ids);
};

function habilidadesDo(ctx: ContextoFerramentas): ContextoHabilidades {
  if (!ctx.habilidades) throw new ErroFerramenta("As funções extras não estão disponíveis agora. Não fale delas.");
  return ctx.habilidades;
}

export const SugerirArgs = z.object({
  habilidade: IdsProntos(),
  motivo: z.string().trim().min(5).max(300),
});

export async function sugerirHabilidade(
  args: z.infer<typeof SugerirArgs>,
  ctx: ContextoFerramentas,
): Promise<ExecucaoFerramenta> {
  const h = habilidadesDo(ctx);
  const r = await h.servico.sugerir(args.habilidade, args.motivo, h.resposta.sugeriu);
  if (!r.ok) {
    return { resultado: { sugerido: false, motivo: r.motivo, instrucao: "Não sugira. Responda só o que a pessoa pediu." }, efeitos: {} };
  }
  h.resposta.sugeriu = true;
  const info = habilidade(args.habilidade);
  return {
    resultado: {
      sugerido: true,
      instrucao:
        "A tela vai mostrar os botões Sim, quero e Agora não embaixo da sua resposta. Escreva UMA frase curta que cite o fato da conversa que motiva a sugestão. Não ligue nada e não insista.",
    },
    efeitos: {
      cartao: { tipo: "sugestao", habilidade: info.id, nome: info.nome, frase: info.frase, resposta: null },
    },
  };
}

export const ResponderSugestaoArgs = z.object({ habilidade: IdsProntos(), aceitou: z.boolean() });

export async function responderSugestao(
  args: z.infer<typeof ResponderSugestaoArgs>,
  ctx: ContextoFerramentas,
): Promise<ExecucaoFerramenta> {
  const h = habilidadesDo(ctx);
  const r = await h.servico.responder(args.habilidade, args.aceitou);
  const info = habilidade(args.habilidade);
  const junto = r.junto.map((id) => habilidade(id).nomeComArtigo);
  return {
    resultado: args.aceitou
      ? {
          ligada: r.ligada,
          onde: info.ondeAparece,
          instrucao: `Diga em uma frase que ligou ${[...junto, info.nomeComArtigo].join(" e ")} e onde aparece.`,
        }
      : { ligada: r.ligada, instrucao: "Aceite em uma frase, sem insistir, e siga a conversa." },
    efeitos: { habilidadesMudaram: args.aceitou, respondida: { habilidade: args.habilidade, aceitou: args.aceitou } },
  };
}

export const LigarArgs = z.object({ habilidade: IdsProntos() });

export async function ligarHabilidade(
  args: z.infer<typeof LigarArgs>,
  ctx: ContextoFerramentas,
): Promise<ExecucaoFerramenta> {
  const h = habilidadesDo(ctx);
  const r = await h.servico.ligar(args.habilidade, "pedido");
  const info = habilidade(args.habilidade);
  return {
    resultado: {
      ligada: true,
      ja_estava: r.jaEstava,
      onde: info.ondeAparece,
      ...(r.junto.length
        ? { instrucao: `Diga que ligou ${info.nomeComArtigo} e, junto, ${r.junto.map((id) => habilidade(id).nomeComArtigo).join(" e ")}, porque um precisa do outro.` }
        : {}),
    },
    efeitos: { habilidadesMudaram: !r.jaEstava || r.junto.length > 0 },
  };
}

export const DesligarArgs = z.object({
  habilidade: IdsProntos(),
  /** true só depois que a pessoa disse sim à pergunta de confirmação. */
  confirmado: z.boolean(),
});

export async function desligarHabilidade(
  args: z.infer<typeof DesligarArgs>,
  ctx: ContextoFerramentas,
): Promise<ExecucaoFerramenta> {
  const h = habilidadesDo(ctx);
  const info = habilidade(args.habilidade);
  if (!args.confirmado) {
    const junto = await h.servico.dependentesLigadas(args.habilidade);
    return {
      resultado: {
        desligada: false,
        pergunte: `Vou esconder ${[info.nomeComArtigo, ...junto.map((n) => `o ${n}`)].join(" e ")}. Os registros ficam guardados. Confirma?`,
        instrucao: "Faça exatamente esta pergunta e espere a resposta. Só chame de novo com confirmado true se a pessoa disser sim.",
      },
      efeitos: {},
    };
  }
  const r = await h.servico.desligar(args.habilidade);
  return {
    resultado: {
      desligada: true,
      ja_estava: r.jaEstava,
      ...(r.junto.length ? { desligadas_junto: r.junto.map((id) => habilidade(id).nome) } : {}),
      lembrete: "Os registros continuam guardados; dá para ligar de novo no menu Mais.",
    },
    efeitos: { habilidadesMudaram: !r.jaEstava || r.junto.length > 0 },
  };
}

export const SemArgs = z.object({});

export async function pararSugestoes(_args: unknown, ctx: ContextoFerramentas): Promise<ExecucaoFerramenta> {
  await habilidadesDo(ctx).servico.definirSugestoes(false);
  return {
    resultado: { sugestoes_ligadas: false, instrucao: "Confirme em uma frase. Diga que dá para religar no menu Mais ou pedindo." },
    efeitos: {},
  };
}

export async function voltarSugestoes(_args: unknown, ctx: ContextoFerramentas): Promise<ExecucaoFerramenta> {
  await habilidadesDo(ctx).servico.definirSugestoes(true);
  return { resultado: { sugestoes_ligadas: true }, efeitos: {} };
}

export async function mostrarHabilidades(_args: unknown, ctx: ContextoFerramentas): Promise<ExecucaoFerramenta> {
  const itens = await habilidadesDo(ctx).servico.itensDoCartao();
  return {
    resultado: {
      mostrado: true,
      instrucao: "A tela mostra um cartão com todas as funções e o botão Ligar/Desligar de cada uma. Diga isso em uma frase; não liste tudo de novo.",
      funcoes: itens.map((i) => ({ nome: i.nome, ligada: i.ligada, ...(i.precisa ? { observacao: i.precisa } : {}) })),
    },
    efeitos: { cartao: { tipo: "habilidades", itens } },
  };
}

// --- apagar os dados ---------------------------------------------------------

/**
 * O chat NUNCA apaga os dados nem a conta: só diz onde fica e mostra o botão.
 * Quem apaga é a pessoa, na tela, com as duas confirmações.
 */
export async function ondeApagarDados(): Promise<ExecucaoFerramenta> {
  return {
    resultado: {
      apagou: false,
      onde: "Mais > Seus dados",
      opcoes: ["Começar do zero (apaga o que foi anotado e mantém a conta)", "Apagar minha conta (apaga tudo, inclusive a conta)"],
      instrucao:
        "Diga que você não apaga pelo chat, que isso fica em Mais > Seus dados e que é só tocar no botão da tela. Não escreva o endereço.",
    },
    efeitos: { cartao: { tipo: "link", href: LINK_SEUS_DADOS, rotulo: "Abrir Seus dados" } },
  };
}

// --- catálogo ----------------------------------------------------------------

type Ferramenta = {
  descricao: string;
  args: z.ZodType;
  executar: (args: never, ctx: ContextoFerramentas) => Promise<ExecucaoFerramenta>;
};

export const FERRAMENTAS = {
  registrar_lancamentos: {
    descricao:
      "Registra um ou mais lançamentos no caixa. Valores em centavos. Tudo ou nada: se um for inválido, nenhum é salvo. Com Produtos e preços ligado, venda de mercadoria leva também itens (produto, quantidade, tamanho, cor, preço de cada).",
    args: RegistrarArgs,
    executar: registrarLancamentos,
  },
  buscar_devedores: {
    descricao:
      "Quanto cada cliente deve (fiados menos recebimentos), com busca aproximada por nome. Se mais de uma pessoa casar, devolve os candidatos.",
    args: BuscarDevedoresArgs,
    executar: buscarDevedores,
  },
  consultar_resumo: {
    descricao:
      "Resumo do caixa entre duas datas (inclusive): entradas, saídas, saldo, vendas, aportes, recebimentos, despesas, retiradas e o a receber global.",
    args: ConsultarResumoArgs,
    executar: consultarResumo,
  },
  consultar_movimentacoes: {
    descricao:
      "Lista as movimentações de um período (inclusive) com filtros opcionais: tipo (entrou/saiu), formas de pagamento e uma palavra (descrição ou pessoa). Devolve os totais e até 15 movimentações, mais novas primeiro. Use para 'o que eu gastei no Pix esta semana?', 'quando vendi bolo de cenoura?'. Se o Extrato completo estiver ligado, a tela mostra um botão para abrir o extrato filtrado.",
    args: ConsultarMovimentacoesArgs,
    executar: consultarMovimentacoes,
  },
  listar_ultimos: {
    descricao: "Lista os últimos lançamentos (mais recentes primeiro, até 10), com id.",
    args: ListarUltimosArgs,
    executar: listarUltimos,
  },
  desfazer_lancamento: {
    descricao: "Desfaz (anula) um lançamento pelo id. Não apaga: o lançamento deixa de contar.",
    args: DesfazerArgs,
    executar: desfazerLancamento,
  },
  corrigir_lancamento: {
    descricao: "Corrige campos de um lançamento pelo id (valor, descrição, forma, data ou pessoa).",
    args: CorrigirArgs,
    executar: corrigirLancamento,
  },
  registrar_entrada_estoque: {
    descricao:
      "Peças que chegaram ('chegaram 10 blusas M', 'comprei 10 blusas') ou foram devolvidas. Com valor pago, anota também a saída de dinheiro (não use registrar_lancamentos para a mesma compra). Precisa do Estoque ligado.",
    args: EntradaArgs,
    executar: registrarEntrada,
  },
  informar_contagem: {
    descricao:
      "A pessoa disse quantas peças TEM agora ('tenho 8 blusas M', 'contei 8', resposta a 'quantas tem agora?'). Começa a contar ou acerta a contagem. Precisa do Estoque ligado.",
    args: ContagemArgs,
    executar: informarContagem,
  },
  consultar_estoque: {
    descricao:
      "Preço guardado de um produto ('quanto custa a calça?') e, com o Estoque ligado, quantas peças há por tamanho e cor. Sem produto, lista todos.",
    args: ConsultarEstoqueArgs,
    executar: consultarEstoque,
  },
  atualizar_produto: {
    descricao:
      "Muda nome, preço, custo ou o aviso de 'acabando' (estoque_minimo) de um produto guardado. É também o jeito de CORRIGIR O NOME de um produto que a venda criou errado (novo_nome): renomeia o mesmo produto e acerta a descrição das vendas, sem criar produto novo. Pode devolver uma pergunta para fazer à pessoa (produto com histórico, ou nome que já existe).",
    args: AtualizarProdutoArgs,
    executar: atualizarProduto,
  },
  juntar_produtos: {
    descricao:
      "Junta dois produtos (o que sai vai para o que fica: peças, vendas e histórico; o que sai é arquivado). Primeiro com confirmado false; só depois do sim, true. Use quando a pessoa confirmar 'Juntar os dois?'.",
    args: JuntarArgs,
    executar: juntarProdutos,
  },
  arquivar_produto: {
    descricao: "Tira um produto da lista (não apaga nada). Primeiro com confirmado false; só depois do sim, true.",
    args: ArquivarArgs,
    executar: arquivarProduto,
  },
  resolver_pendencia: {
    descricao:
      "A pessoa respondeu, em texto ou voz, a uma pergunta aberta na tela (preço, produto parecido ou contagem). É o único jeito de a resposta valer: não responda só falando.",
    args: ResolverPendenciaArgs,
    executar: resolverPendencia,
  },
  vincular_produto: {
    descricao:
      "Liga o produto a uma venda JÁ anotada que ficou sem ele, ou TROCA o produto errado (trocar_de). Nunca soma peças além das que a pessoa disse. Se há pergunta aberta sobre a venda, use resolver_pendencia.",
    args: VincularArgs,
    executar: vincularProduto,
  },
  sugerir_habilidade: {
    descricao:
      "Oferece ligar uma função extra que ajudaria AGORA, pelo contexto da conversa. Use só depois de concluir o que a pessoa pediu. O servidor pode recusar (e devolve o motivo). Nunca liga sozinha: a pessoa responde nos botões.",
    args: SugerirArgs,
    executar: sugerirHabilidade,
  },
  responder_sugestao: {
    descricao:
      "Registra a resposta da pessoa, em texto ou voz, a uma sugestão sua (\"pode ligar\" = aceitou true; \"não precisa\" = false).",
    args: ResponderSugestaoArgs,
    executar: responderSugestao,
  },
  ligar_habilidade: {
    descricao: "Liga uma função extra porque a PESSOA PEDIU (\"liga o fiado\"). Vale em qualquer estado, mesmo recusada antes.",
    args: LigarArgs,
    executar: ligarHabilidade,
  },
  desligar_habilidade: {
    descricao:
      "Esconde uma função extra a pedido da pessoa. Primeiro chame com confirmado false (devolve a pergunta); só depois do sim, com confirmado true. Os dados não são apagados.",
    args: DesligarArgs,
    executar: desligarHabilidade,
  },
  parar_sugestoes: {
    descricao: "A pessoa pediu para parar de receber sugestões (\"para de me sugerir coisas\").",
    args: SemArgs,
    executar: pararSugestoes,
  },
  voltar_sugestoes: {
    descricao: "A pessoa pediu para voltar a receber sugestões.",
    args: SemArgs,
    executar: voltarSugestoes,
  },
  mostrar_habilidades: {
    descricao:
      "Mostra no chat um cartão com TODAS as funções extras e o botão Ligar/Desligar. Use quando a pessoa quer conhecer ou configurar o app (\"o que mais você faz?\"). Não é sugestão: vale mesmo com sugestões desligadas.",
    args: SemArgs,
    executar: mostrarHabilidades,
  },
  informar_cnpj: {
    descricao:
      "A pessoa disse o CNPJ dela ('meu CNPJ é ...'). Consulta no cadastro público e mostra na tela para ela conferir (É você? Sim/Não). Você recebe só se é MEI, o tipo de atividade e o ano de abertura. Nada é guardado sem o Sim na tela.",
    args: InformarCnpjArgs,
    executar: informarCnpj,
  },
  informar_atividade: {
    descricao: "A pessoa disse se vende produtos (comercio), serviços (servicos) ou os dois (comercio_servicos). Define qual valor de DAS vale para ela.",
    args: InformarAtividadeArgs,
    executar: informarAtividade,
  },
  consultar_mei: {
    descricao:
      "Limite (teto) de faturamento do MEI no ano, quanto falta, a faixa (normal, atenção, passou) e o valor do DAS, tudo pelos valores oficiais do ano e pelo que a pessoa anotou. Use para 'quanto falta pro limite?', 'quanto é o DAS?'. Se vier sem_parametros, não diga número nenhum.",
    args: SemArgs,
    executar: consultarMei,
  },
  cadastrar_conta: {
    descricao:
      "Anota uma conta que se repete todo mês (aluguel, internet, luz) para lembrar no dia. valor_centavos null = valor muda todo mês. Primeiro com confirmado false (devolve 'Vou anotar: ... Certo?'); só depois do sim, true. Liga Contas do mês se estiver desligada.",
    args: CadastrarContaArgs,
    executar: cadastrarConta,
  },
  pagar_conta: {
    descricao:
      "A pessoa disse que pagou uma conta cadastrada ('paguei o aluguel', 'paguei o DAS'). Anota a saída e marca a conta como paga no mês, uma vez só (repetir não duplica). Conta de valor variável precisa do valor. Não use registrar_lancamentos para a mesma conta.",
    args: PagarContaArgs,
    executar: pagarConta,
  },
  consultar_contas: {
    descricao: "Contas do mês: as que vencem na semana, as atrasadas, as do mês ou todas, com valor, dia e se já foram pagas.",
    args: ConsultarContasArgs,
    executar: consultarContas,
  },
  atualizar_conta: {
    descricao:
      "Muda o valor, o dia ou a forma de uma conta daqui para a frente ('o aluguel agora é 900'). Primeiro com confirmado false; depois do sim, true. Pagamentos já feitos não mudam.",
    args: AtualizarContaArgs,
    executar: atualizarConta,
  },
  encerrar_conta: {
    descricao: "A pessoa não paga mais uma conta ('não pago mais a internet'). Para de lembrar; o histórico fica. Primeiro com confirmado false; depois do sim, true.",
    args: EncerrarContaArgs,
    executar: encerrarConta,
  },
  onde_apagar_dados: {
    descricao:
      "A pessoa quer apagar TUDO, recomeçar do zero, excluir os dados ou a conta. Não apaga nada: mostra o botão para Mais > Seus dados.",
    args: SemArgs,
    executar: ondeApagarDados,
  },
} satisfies Record<string, Ferramenta>;

export type NomeFerramenta = keyof typeof FERRAMENTAS;

/**
 * Tira os `pattern` gigantes que o Zod gera para date/uuid quando já existe
 * `format`: gastam tokens e alguns provedores recusam regex complexa.
 * A validação de verdade continua no Zod, no servidor.
 */
function enxugar(no: unknown): void {
  if (Array.isArray(no)) return no.forEach(enxugar);
  if (!no || typeof no !== "object") return;
  const obj = no as Record<string, unknown>;
  if (obj.format && obj.pattern) delete obj.pattern;
  Object.values(obj).forEach(enxugar);
}

function jsonSchema(schema: z.ZodType): Record<string, unknown> {
  const s = z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }) as Record<string, unknown>;
  delete s.$schema;
  enxugar(s);
  return s;
}

/** Definições no formato `tools` da API (OpenAI/OpenRouter). */
export const DEFINICOES_FERRAMENTAS: OpenAI.Chat.Completions.ChatCompletionFunctionTool[] = Object.entries(
  FERRAMENTAS,
).map(([nome, f]) => ({
  type: "function",
  function: { name: nome, description: f.descricao, parameters: jsonSchema(f.args) },
}));

/**
 * Executa uma ferramenta a partir do que a IA mandou (nome + JSON em texto).
 * Nunca lança por erro de uso: devolve `{ erro }` como resultado. Falha de
 * banco também volta como erro para a IA poder avisar o usuário.
 */
export async function executarFerramenta(
  nome: string,
  argumentosJson: string,
  ctx: ContextoFerramentas,
): Promise<ExecucaoFerramenta> {
  const semEfeito = (resultado: unknown): ExecucaoFerramenta => ({ resultado, efeitos: {} });

  if (!Object.hasOwn(FERRAMENTAS, nome)) {
    return semEfeito({ erro: `Ferramenta desconhecida: ${nome}. Use: ${Object.keys(FERRAMENTAS).join(", ")}.` });
  }
  const f: Ferramenta = FERRAMENTAS[nome as NomeFerramenta];

  let bruto: unknown;
  try {
    bruto = argumentosJson.trim() ? JSON.parse(argumentosJson) : {};
  } catch {
    return semEfeito({ erro: "Argumentos não são um JSON válido." });
  }

  const args = f.args.safeParse(bruto);
  if (!args.success) {
    const problemas = args.error.issues.map((i) => `${i.path.join(".") || "(raiz)"}: ${i.message}`);
    return semEfeito({ erro: "Argumentos inválidos.", problemas });
  }

  try {
    return await f.executar(args.data as never, ctx);
  } catch (e) {
    if (e instanceof ErroFerramenta) return semEfeito({ erro: e.message, ...e.extra });
    // Nome de produto que já existe: é uma pergunta para a pessoa ("Juntar os dois?"), nunca falha interna.
    if (e instanceof ErroNomeRepetido) {
      return semEfeito({
        erro: "Já existe um produto com esse nome. Nada foi alterado.",
        instrucao: "Pergunte: \"Já existe esse produto. Juntar os dois?\" e, se a pessoa disser sim, use juntar_produtos.",
      });
    }
    console.error(`[agente] ferramenta ${nome} falhou`, e);
    return semEfeito({ erro: "Falha interna ao executar a ferramenta. Avise o usuário e não tente de novo." });
  }
}
