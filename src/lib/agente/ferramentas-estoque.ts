import { z } from "zod";
import { FormaPagamento, type Lancamento } from "@/lib/interpreter/schema";
import type { LancamentoSalvo } from "@/lib/lancamentos/tipos";
import { filtrarProdutos, pecasVisiveis } from "@/lib/estoque/consultas";
import { formatarCentavos } from "@/lib/formatacao";
import {
  abrirPerguntas,
  desfechoDe,
  DESFECHO_EXPIRADA,
  fecharAbertas,
  frase,
  mesmaPeca,
  responderPendencia,
  trocarItem,
} from "@/lib/estoque/pendencias";
import { procurarProduto } from "@/lib/estoque/correspondencia";
import { nomeDeProduto, normalizarCor, normalizarProduto, normalizarTamanho, rotuloPeca, rotuloVariacao } from "@/lib/estoque/normalizacao";
import {
  avisoDeAcabando,
  ecoDaChegada,
  ecoDaDevolucao,
  ecoDeProdutoNovo,
  ecoDoInformado,
  ecoDoPrecoUsado,
  perguntaDeContagem,
  perguntaDeParecido,
  perguntaDePreco,
  type Eco,
  type Pergunta,
  type RespostaEstoque,
} from "@/lib/estoque/textos";
import {
  ErroNomeRepetido,
  semEstoqueNoBanco,
  type EfeitoPeca,
  type ItemEntrada,
  type ItemVenda,
  type ProdutoComPecas,
  type RepositorioEstoque,
} from "@/lib/estoque/tipos";
import { acharPeca, planejarVenda, refDoItem, type ItemPedido, type PlanoVenda } from "@/lib/estoque/venda";
import { ErroFerramenta } from "./erro-ferramenta";
import type { ContextoFerramentas, ExecucaoFerramenta } from "./ferramentas";

/**
 * Parte de produtos e estoque das ferramentas do agente. Só funciona com a
 * função "Produtos e preços" (e, para contar peças, "Estoque") ligada na conta.
 * Nenhuma ferramenta apaga dados: arquivar só esconde.
 */

const VALOR_MAXIMO = 100_000_000;
const Valor = z.number().int().positive().max(VALOR_MAXIMO);
const Nome = z.string().trim().min(1).max(60);
const Variacao = z.string().trim().max(30).nullable().optional();
const Quantidade = z.number().int().positive().max(10_000);

const Peca = {
  produto: Nome.describe("Nome do produto, sem quantidade, tamanho ou cor (ex.: 'blusa')."),
  tamanho: Variacao.describe("P, M, G, GG, PP, número ou único. Só se a pessoa disse."),
  cor: Variacao.describe("Só se a pessoa disse."),
  /** Resposta a "é o mesmo produto?". */
  e_produto_novo: z
    .boolean()
    .optional()
    .describe("true só depois de a pessoa dizer que NÃO é o mesmo produto parecido."),
};

export const ItemVendaArgs = z.object({
  ...Peca,
  quantidade: Quantidade,
  preco_unit_centavos: Valor.optional().describe("Preço de CADA peça, só se a pessoa disse ('a 50', 'cada')."),
});
export type ItemVendaArgs = z.infer<typeof ItemVendaArgs>;

const paraPedido = (i: ItemVendaArgs): ItemPedido => ({
  produto: i.produto,
  tamanho: i.tamanho,
  cor: i.cor,
  quantidade: i.quantidade,
  preco_unit_centavos: i.preco_unit_centavos,
  mesmo_que: i.e_produto_novo ? "novo" : null,
});

export type Funcoes = { estoque: RepositorioEstoque; contando: boolean; produtos: ProdutoComPecas[] };

/** null = "Produtos e preços" desligado (ou banco sem a migração): vendas seguem sem itens. */
export async function funcoesDeProdutos(ctx: ContextoFerramentas): Promise<Funcoes | null> {
  if (!ctx.estoque || !ctx.habilidades) return null;
  const { servico } = ctx.habilidades;
  if (!(await servico.ligada("produtos"))) return null;
  try {
    return { estoque: ctx.estoque, contando: await servico.ligada("estoque"), produtos: await ctx.estoque.listar() };
  } catch (e) {
    if (semEstoqueNoBanco(e)) return null;
    throw e;
  }
}

async function exigirProdutos(ctx: ContextoFerramentas): Promise<Funcoes> {
  const f = await funcoesDeProdutos(ctx);
  if (!f) {
    throw new ErroFerramenta(
      "A função Produtos e preços está desligada. Não invente. Se a pessoa pediu isso, ofereça ligar (ligar_habilidade se ela pedir; sugerir_habilidade pelas regras).",
    );
  }
  return f;
}

async function exigirEstoque(ctx: ContextoFerramentas): Promise<Funcoes> {
  const f = await exigirProdutos(ctx);
  if (!f.contando) {
    throw new ErroFerramenta(
      "A função Estoque está desligada: não conte peças. Se a pessoa pediu para contar, ligue com ligar_habilidade; se só comentou, siga as regras de sugestão.",
    );
  }
  return f;
}

export type PlanoOk = Extract<PlanoVenda, { ok: true }>;

export function planejar(itens: ItemVendaArgs[], valor: number | null, produtos: ProdutoComPecas[]): PlanoOk {
  const plano = planejarVenda(itens.map(paraPedido), valor, produtos);
  if (plano.ok) return plano;
  const duvidas = plano.parecidos.map((p) => `Pergunte também se "${p.falado}" é o mesmo produto que "${p.candidato}".`);
  throw new ErroFerramenta(
    `Não há preço guardado para: ${plano.semPreco.join(", ")}. Pergunte o preço. Nada foi registrado. ${duvidas.join(" ")}`.trim(),
  );
}

const quantasPecas = (lista: readonly { quantidade: number }[]) => lista.reduce((s, i) => s + i.quantidade, 0);

/** Ecos e perguntas de uma venda (do que o banco devolveu). As perguntas já saem gravadas como pendências. */
export async function retornoDaVenda(
  efeitos: readonly EfeitoPeca[],
  planos: readonly { lancamento: LancamentoSalvo; plano: PlanoOk; quantidadeDita?: number }[],
  f: Funcoes,
): Promise<{ estoque: RespostaEstoque; paraIA: Record<string, unknown> }> {
  const ecos: Eco[] = [];
  const perguntas: Pergunta[] = [];
  const avisos: string[] = [];
  for (const e of efeitos) {
    const novo = ecoDeProdutoNovo(e);
    if (novo) ecos.push(novo);
    if (!f.contando) continue;
    // Quantidade positiva numa venda: a peça voltou (troca ou correção).
    const baixa = ecoDaDevolucao(e);
    if (baixa) ecos.push(baixa);
    else if (!e.tamanho && !e.cor && f.produtos.some((p) => p.id === e.produto_id && p.pecas.some((x) => x.contagem !== null))) {
      ecos.push({ lancamentoId: e.lancamento_id, texto: `Não tirei ${e.produto_nome} da contagem: faltou o tamanho ou a cor.` });
    }
    const pergunta = perguntaDeContagem(e);
    if (pergunta) perguntas.push(pergunta);
    const acabando = avisoDeAcabando(e);
    if (acabando) avisos.push(acabando);
  }
  const usados: string[] = [];
  for (const { lancamento, plano, quantidadeDita } of planos) {
    const dita = quantidadeDita ?? quantasPecas(plano.itens) + quantasPecas(plano.parecidos);
    for (const u of plano.usados) {
      usados.push(ecoDoPrecoUsado(u));
      ecos.push({ lancamentoId: lancamento.id, texto: ecoDoPrecoUsado(u) });
    }
    perguntas.push(...plano.precos.map((p) => perguntaDePreco(p, lancamento.id, dita)));
    perguntas.push(...plano.parecidos.map((p, i) => perguntaDeParecido(p, lancamento.id, i, dita)));
  }
  const naTela = await abrirPerguntas(f.estoque, perguntas);

  return {
    estoque: { ecos, perguntas: naTela },
    paraIA: {
      ...(ecos.length ? { no_comprovante: ecos.map((e) => e.texto) } : {}),
      ...(usados.length ? { precos_guardados_usados: usados } : {}),
      ...(avisos.length ? { avise_em_uma_frase: avisos } : {}),
      ...(naTela.length
        ? {
            perguntas_na_tela: naTela.map((p) => ({ pendencia_id: p.id, texto: p.texto })),
            instrucao:
              "A venda JÁ está salva. A tela mostra cada pergunta acima com botões, logo embaixo da sua resposta: confirme a venda em uma frase e NÃO repita as perguntas.",
          }
        : {}),
    },
  };
}

/** Acha o produto ativo pelo nome dito, ou explica o que perguntar. */
function produtoExistente(nome: string, produtos: ProdutoComPecas[]): ProdutoComPecas {
  const c = procurarProduto(nome, produtos);
  if (c.tipo === "igual") return c.produto;
  if (c.tipo === "parecido") {
    throw new ErroFerramenta(
      `Não achei "${nome}", mas há produto parecido: ${c.candidatos.map((p) => p.nome).join(", ")}. Pergunte se é o mesmo. Nada foi alterado.`,
    );
  }
  throw new ErroFerramenta(`Não há produto "${nome}" guardado. Nada foi alterado.`, {
    produtos: filtrarProdutos(produtos).slice(0, 20).map((p) => p.nome),
  });
}

type PecaDita = { produto: string; tamanho?: string | null; cor?: string | null; e_produto_novo?: boolean };

/** Para entrada e contagem: produto existente, novo (se não houver parecido) ou pergunta. */
function refParaEstoque(dita: PecaDita, produtos: ProdutoComPecas[], { exigirVariacao = false } = {}) {
  const tamanho = normalizarTamanho(dita.tamanho);
  const cor = normalizarCor(dita.cor);
  const c = procurarProduto(dita.produto, produtos);
  if (c.tipo === "parecido" && !dita.e_produto_novo) {
    throw new ErroFerramenta(
      `"${dita.produto}" parece com: ${c.candidatos.map((p) => p.nome).join(", ")}. Pergunte se é o mesmo produto antes. Nada foi alterado.`,
    );
  }
  const produto = c.tipo === "igual" ? c.produto : null;
  if (exigirVariacao && produto && !tamanho && !cor) {
    const variacoes = produto.pecas.filter((p) => p.tamanho || p.cor);
    const padrao = acharPeca(produto, null, null);
    if (variacoes.length && (padrao?.contagem ?? null) === null) {
      throw new ErroFerramenta(`Pergunte qual tamanho ou cor de ${produto.nome}. Nada foi alterado.`, {
        opcoes: variacoes.map((p) => rotuloVariacao(p.tamanho, p.cor)),
      });
    }
  }
  const nome = rotuloPeca(produto?.nome ?? nomeDeProduto(dita.produto), tamanho, cor);
  return { ref: refDoItem(dita.produto, produto, tamanho, cor, null), nome };
}

// --- registrar_entrada_estoque -------------------------------------------------

export const EntradaArgs = z.object({
  itens: z.array(z.object({ ...Peca, quantidade: Quantidade })).min(1).max(20),
  valor_pago_centavos: Valor.optional().describe("Total pago, só se a pessoa disse: vira uma saída no caixa."),
  forma_pagamento: FormaPagamento.optional(),
  data: z.iso.date(),
  devolucao: z.boolean().optional().describe("true = cliente devolveu a peça (não é compra)."),
});

export async function registrarEntrada(args: z.infer<typeof EntradaArgs>, ctx: ContextoFerramentas): Promise<ExecucaoFerramenta> {
  const f = await exigirEstoque(ctx);
  if (args.data > ctx.hoje) throw new ErroFerramenta(`data ${args.data} está no futuro. Nada foi registrado.`);
  const tipo = args.devolucao ? "devolucao" : "entrada";
  const itens: ItemEntrada[] = [];
  const nomes: string[] = [];
  for (const i of args.itens) {
    const { ref, nome } = refParaEstoque(i, f.produtos, { exigirVariacao: true });
    itens.push({ ...ref, quantidade: i.quantidade });
    nomes.push(`${i.quantidade} ${nome}`);
  }
  const pagou = args.valor_pago_centavos;
  if (pagou && args.forma_pagamento === "fiado") {
    throw new ErroFerramenta("Compra fiada ainda não entra no caixa: anote só a chegada das peças, sem valor. Nada foi registrado.");
  }
  const despesa: Lancamento | null = pagou
    ? {
        tipo: "saida",
        natureza: "despesa",
        valor_centavos: pagou,
        descricao: nomes.join(", ").slice(0, 120),
        forma_pagamento: args.forma_pagamento ?? null,
        pessoa: null,
        data: args.data,
      }
    : null;
  const r = await f.estoque.entrada(itens, tipo, despesa);
  const ecos = r.efeitos.flatMap((e) => [ecoDeProdutoNovo(e), ecoDaChegada(e)].filter((x): x is Eco => x !== null));
  const semContagem = r.efeitos.filter((e) => !e.contada).map((e) => rotuloPeca(e.produto_nome, e.tamanho, e.cor));
  const instrucoes = [
    semContagem.length
      ? `Ainda não conto: ${semContagem.join(", ")}. Pergunte quantas tem agora no total, para começar a contar (não some nem invente).`
      : null,
    !despesa && tipo === "entrada" ? "Pergunte UMA vez, sem obrigar, se quer anotar quanto pagou." : null,
  ].filter(Boolean);
  return {
    resultado: {
      no_comprovante: ecos.map((e) => e.texto),
      ...(r.despesa ? { saida_anotada_centavos: r.despesa.valor_centavos } : {}),
      ...(instrucoes.length ? { instrucao: instrucoes.join(" ") } : {}),
    },
    efeitos: { estoque: { ecos, perguntas: [] }, ...(r.despesa ? { criados: [r.despesa] } : {}) },
  };
}

// --- informar_contagem ---------------------------------------------------------

export const ContagemArgs = z.object({
  itens: z.array(z.object({ ...Peca, quantidade: z.number().int().min(0).max(100_000) })).min(1).max(20),
});

export async function informarContagem(args: z.infer<typeof ContagemArgs>, ctx: ContextoFerramentas): Promise<ExecucaoFerramenta> {
  const f = await exigirEstoque(ctx);
  // Confere tudo antes de gravar a primeira.
  const prontos = args.itens.map((i) => ({ ...refParaEstoque(i, f.produtos, { exigirVariacao: true }), quantidade: i.quantidade }));
  const efeitos: EfeitoPeca[] = [];
  for (const p of prontos) efeitos.push(await f.estoque.contar(p.ref, p.quantidade));
  for (const e of efeitos) {
    await fecharAbertas(
      f.estoque,
      (p) => p.dados.tipo === "contagem" && p.dados.pecaId === e.peca_id,
      () => `você tem ${e.contagem} ${rotuloPeca(e.produto_nome, e.tamanho, e.cor)}`,
    );
  }
  const ecos = efeitos.flatMap((e) => [ecoDeProdutoNovo(e), ecoDoInformado(e)].filter((x): x is Eco => x !== null));
  return {
    resultado: { no_comprovante: ecos.map((e) => e.texto) },
    efeitos: {
      estoque: { ecos, perguntas: [] },
      contadas: efeitos.map((e) => ({ pecaId: e.peca_id, contagem: e.contagem! })),
    },
  };
}

// --- consultar_estoque ---------------------------------------------------------

export const ConsultarEstoqueArgs = z.object({ produto: Nome.optional() });

const MAX_PRODUTOS = 30;

export async function consultarEstoque(args: z.infer<typeof ConsultarEstoqueArgs>, ctx: ContextoFerramentas): Promise<ExecucaoFerramenta> {
  const f = await exigirProdutos(ctx);
  let lista = filtrarProdutos(f.produtos);
  let parecidos = false;
  if (args.produto) {
    const c = procurarProduto(args.produto, lista);
    parecidos = c.tipo === "parecido";
    lista = c.tipo === "igual" ? [c.produto] : c.tipo === "parecido" ? c.candidatos : [];
  }
  return {
    resultado: {
      contando_estoque: f.contando,
      produtos: lista.slice(0, MAX_PRODUTOS).map((p) => ({
        nome: p.nome,
        preco_centavos: p.preco_centavos,
        pecas: pecasVisiveis(p).map((x) => ({
          tamanho_cor: rotuloVariacao(x.tamanho, x.cor),
          ...(x.preco_centavos !== null ? { preco_centavos: x.preco_centavos } : {}),
          ...(f.contando ? { quantidade: x.contagem ?? "não contada", ...(x.conferir ? { conferir: true } : {}) } : {}),
        })),
      })),
      ...(lista.length > MAX_PRODUTOS ? { mais_produtos: lista.length - MAX_PRODUTOS } : {}),
      ...(lista.length === 0 ? { mensagem: "Nenhum produto guardado com esse nome. Não invente preço nem quantidade." } : {}),
      ...(parecidos ? { mensagem: "Não há com esse nome exato; estes são parecidos. Pergunte se é um deles." } : {}),
    },
    efeitos: {},
  };
}

// --- atualizar_produto ---------------------------------------------------------

export const AtualizarProdutoArgs = z
  .object({
    produto: Nome,
    tamanho: Variacao,
    cor: Variacao,
    novo_nome: Nome.optional(),
    preco_centavos: Valor.optional(),
    custo_centavos: Valor.optional(),
    estoque_minimo: z.number().int().min(0).max(10_000).optional().describe("Avisar quando sobrar isto ou menos."),
  })
  .refine((a) => a.novo_nome ?? a.preco_centavos ?? a.custo_centavos ?? (a.estoque_minimo !== undefined || undefined), {
    message: "Informe o que mudar.",
  });

export async function atualizarProduto(args: z.infer<typeof AtualizarProdutoArgs>, ctx: ContextoFerramentas): Promise<ExecucaoFerramenta> {
  const f = args.estoque_minimo !== undefined ? await exigirEstoque(ctx) : await exigirProdutos(ctx);
  const produto = produtoExistente(args.produto, f.produtos);
  const tamanho = normalizarTamanho(args.tamanho);
  const cor = normalizarCor(args.cor);
  const daPeca = Boolean(tamanho || cor);
  const peca = daPeca ? acharPeca(produto, tamanho, cor) : undefined;
  if (daPeca && !peca) throw new ErroFerramenta(`${produto.nome} não tem esse tamanho ou cor guardado. Nada foi alterado.`);

  const campos = {
    ...(args.novo_nome ? { nome: nomeDeProduto(args.novo_nome), nome_normalizado: normalizarProduto(args.novo_nome) } : {}),
    ...(args.custo_centavos ? { custo_centavos: args.custo_centavos } : {}),
    ...(args.preco_centavos && !daPeca ? { preco_centavos: args.preco_centavos } : {}),
  };
  try {
    if (Object.keys(campos).length) await f.estoque.atualizarProduto(produto.id, campos);
  } catch (e) {
    if (e instanceof ErroNomeRepetido) throw new ErroFerramenta("Já existe um produto com esse nome. Nada foi alterado.");
    throw e;
  }
  if (peca && args.preco_centavos) await f.estoque.atualizarPeca(peca.id, { preco_centavos: args.preco_centavos });
  const preco = args.preco_centavos;
  if (preco) {
    await fecharAbertas(
      f.estoque,
      (p) => p.dados.tipo === "preco" && p.dados.produtoId === produto.id && (!peca || p.dados.pecaId === peca.id),
      (p) =>
        p.dados.tipo === "preco" && p.dados.precoNovo === preco
          ? `preço atualizado para ${formatarCentavos(preco)}`
          : `o preço guardado agora é ${formatarCentavos(preco)}`,
    );
  }
  if (args.estoque_minimo !== undefined) {
    for (const p of peca ? [peca] : produto.pecas) await f.estoque.atualizarPeca(p.id, { estoque_minimo: args.estoque_minimo });
  }
  return {
    resultado: { atualizado: rotuloPeca(campos.nome ?? produto.nome, tamanho, cor), ...args },
    efeitos: {},
  };
}

// --- arquivar_produto ----------------------------------------------------------

export const ArquivarArgs = z.object({
  produto: Nome,
  /** true só depois que a pessoa disse sim. */
  confirmado: z.boolean(),
});

export async function arquivarProduto(args: z.infer<typeof ArquivarArgs>, ctx: ContextoFerramentas): Promise<ExecucaoFerramenta> {
  const f = await exigirProdutos(ctx);
  const produto = produtoExistente(args.produto, f.produtos);
  if (!args.confirmado) {
    return {
      resultado: {
        arquivado: false,
        pergunte: `Vou tirar ${produto.nome} da lista. O histórico fica guardado. Confirma?`,
        instrucao: "Faça exatamente esta pergunta e espere a resposta.",
      },
      efeitos: {},
    };
  }
  await f.estoque.atualizarProduto(produto.id, { arquivado_em: new Date().toISOString() });
  return { resultado: { arquivado: true, produto: produto.nome, lembrete: "Dá para ver os arquivados na aba Produtos." }, efeitos: {} };
}

// --- vincular_produto ----------------------------------------------------------

export const VincularArgs = z.object({
  lancamento_id: z.uuid(),
  itens: z.array(ItemVendaArgs).min(1).max(10),
  trocar_de: Nome.optional().describe(
    "Nome do produto que está ERRADO nessa venda. Os itens dados entram NO LUGAR dele (nunca somam).",
  ),
});

async function vendaValendo(ctx: ContextoFerramentas, id: string) {
  const venda = await ctx.repo.buscarPorId(id);
  if (!venda || venda.anulado_em || venda.natureza !== "venda") {
    throw new ErroFerramenta("Essa venda não existe ou foi desfeita. Use listar_ultimos para achar o id.");
  }
  return venda;
}

/** Quantas peças a pessoa disse nessa venda. null = nunca teve peça nem pergunta. */
async function quantidadeDitaDa(f: Funcoes, vendaId: string, atuais: readonly ItemVenda[]): Promise<number | null> {
  const pendencias = await f.estoque.pendenciasDaVenda(vendaId).catch(() => []);
  const dita = Math.max(0, ...pendencias.map((p) => p.quantidade_dita ?? 0), quantasPecas(atuais));
  return dita || null;
}

const listaDaVenda = (itens: readonly ItemVenda[]) =>
  itens.map((i) => `${i.quantidade} ${rotuloPeca(i.produto_nome, i.tamanho, i.cor)}`);

function itemQueSai(atuais: readonly ItemVenda[], nome: string): ItemVenda {
  const alvo = normalizarProduto(nome);
  const dele = atuais.filter((i) => normalizarProduto(i.produto_nome) === alvo);
  if (dele.length === 1) return dele[0];
  throw new ErroFerramenta(
    dele.length ? `A venda tem mais de um ${nome}: pergunte qual tamanho ou cor.` : `A venda não tem "${nome}". Nada mudou.`,
    { itens_da_venda: listaDaVenda(atuais) },
  );
}

async function trocar(
  ctx: ContextoFerramentas,
  f: Funcoes,
  venda: LancamentoSalvo,
  atuais: readonly ItemVenda[],
  sai: ItemVenda,
  itens: ItemVendaArgs[],
): Promise<ExecucaoFerramenta> {
  const quantas = quantasPecas(itens);
  if (quantas > sai.quantidade) {
    throw new ErroFerramenta(
      `A venda tem ${sai.quantidade} ${sai.produto_nome}: não dá para trocar ${quantas}. Se foram mais peças, use corrigir_lancamento com a lista nova. Nada mudou.`,
    );
  }
  // Sem dizer tamanho, cor ou preço, valem os do item que sai.
  const plano = planejar(
    itens.map((i) => ({
      ...i,
      tamanho: i.tamanho ?? sai.tamanho,
      cor: i.cor ?? sai.cor,
      preco_unit_centavos: i.preco_unit_centavos ?? (sai.preco_unit_centavos || undefined),
    })),
    null,
    f.produtos,
  );
  if (plano.parecidos.length) {
    throw new ErroFerramenta("Ainda há produto parecido sem resposta: use o nome exato do produto, ou e_produto_novo true.");
  }
  if (plano.itens.some((i) => mesmaPeca(sai, i))) throw new ErroFerramenta("Isso já estava ligado a essa venda. Nada mudou.");
  const dita = (await quantidadeDitaDa(f, venda.id, atuais)) ?? quantasPecas(atuais);
  const r = await trocarItem(f.estoque, venda, atuais, sai, plano.itens, "conversa");
  if (!r) throw new ErroFerramenta("Não consegui trocar o produto dessa venda.");
  const retorno = await retornoDaVenda(r.efeitos, [{ lancamento: r.criado, plano, quantidadeDita: dita }], f);
  return {
    resultado: { trocado: true, saiu: sai.produto_nome, venda_id: r.criado.id, ...retorno.paraIA },
    efeitos: { corrigido: r.criado, substituiu: venda.id, estoque: retorno.estoque },
  };
}

export async function vincularProduto(args: z.infer<typeof VincularArgs>, ctx: ContextoFerramentas): Promise<ExecucaoFerramenta> {
  const f = await exigirProdutos(ctx);
  const venda = await vendaValendo(ctx, args.lancamento_id);
  const jaTem = await f.estoque.itensDe([venda.id]);
  if (args.trocar_de) return trocar(ctx, f, venda, jaTem, itemQueSai(jaTem, args.trocar_de), args.itens);

  const dita = await quantidadeDitaDa(f, venda.id, jaTem);
  const doItem = args.itens.length === 1 && jaTem.length === 0 ? venda.valor_centavos : null;
  const plano = planejar(args.itens, doItem, f.produtos);
  if (plano.parecidos.length) {
    throw new ErroFerramenta("Ainda há produto parecido sem resposta: use o nome exato do produto, ou e_produto_novo true.");
  }
  const total = quantasPecas(jaTem) + quantasPecas(plano.itens);
  if (dita !== null && total > dita) {
    throw new ErroFerramenta(
      `A pessoa disse ${dita} peça(s) nessa venda e ela já tem ${quantasPecas(jaTem)}. Nada mudou. Se um produto está errado, chame de novo com trocar_de; se foram mais peças, use corrigir_lancamento com a lista nova.`,
      { itens_da_venda: listaDaVenda(jaTem) },
    );
  }
  const parecidas = (await f.estoque.pendenciasDaVenda(venda.id).catch(() => [])).filter(
    (p) => p.estado === "aberta" && p.tipo === "parecido",
  );
  const r = await f.estoque.vincularItens(venda.id, plano.itens);
  if (!r) throw new ErroFerramenta("Não consegui ligar o produto a essa venda.");
  if (!r.efeitos.length) throw new ErroFerramenta("Isso já estava ligado a essa venda. Nada mudou.");
  // A pergunta "é o mesmo produto?" que isto responde se encerra.
  const respondida = (p: (typeof parecidas)[number]) =>
    r.efeitos.some(
      (e) =>
        p.dados.tipo === "parecido" &&
        (e.produto_id === p.dados.candidato.id || normalizarProduto(e.produto_nome) === normalizarProduto(p.dados.falado)),
    );
  const ids = new Set(parecidas.filter(respondida).map((p) => p.id));
  await fecharAbertas(
    f.estoque,
    (p) => ids.has(p.id),
    () => `ficou como ${r.efeitos.map((e) => e.produto_nome).join(", ")}`,
  );
  const retorno = await retornoDaVenda(r.efeitos, [{ lancamento: venda, plano, quantidadeDita: Math.max(total, dita ?? 0) }], f);
  return { resultado: { ligado: true, ...retorno.paraIA }, efeitos: { estoque: retorno.estoque } };
}

// --- resolver_pendencia ---------------------------------------------------------

export const ResolverPendenciaArgs = z.object({
  pendencia_id: z.uuid(),
  resposta: z
    .enum(["atualizar", "so_desta_vez", "mesmo", "novo", "informar", "depois", "outro_produto"])
    .describe(
      "Preço: atualizar ou so_desta_vez. Produto parecido: mesmo ou novo. Contagem: informar ou depois. outro_produto: a venda era de outro produto (preço ou parecido).",
    ),
  contagem: z.number().int().min(0).max(100_000).optional().describe("Só com informar."),
  produto: Nome.optional().describe("Só com outro_produto: o nome do produto certo."),
  tamanho: Variacao,
  cor: Variacao,
  quantidade: Quantidade.optional().describe("Só com outro_produto, se foi só parte das peças."),
});

export async function resolverPendencia(
  args: z.infer<typeof ResolverPendenciaArgs>,
  ctx: ContextoFerramentas,
): Promise<ExecucaoFerramenta> {
  const f = await exigirProdutos(ctx);
  const p = await f.estoque.pendencia(args.pendencia_id);
  if (!p) throw new ErroFerramenta("Essa pergunta não existe. Nada mudou.");
  const fechada = (desfecho: string) => ({ pendencias: [{ id: p.id, desfecho }] });

  if (args.resposta === "outro_produto") {
    const d = p.dados;
    if (d.tipo === "contagem") throw new ErroFerramenta("Essa pergunta é de contagem. Nada mudou.");
    if (!args.produto) throw new ErroFerramenta("Pergunte o nome do produto certo. Nada mudou.");
    if (!(await f.estoque.fecharPendencia(p.id, frase("conversa", "era outro produto")))) {
      const agora = await f.estoque.pendencia(p.id);
      throw new ErroFerramenta(`Essa pergunta já foi encerrada (${agora ? desfechoDe(agora) : DESFECHO_EXPIRADA}). Nada mudou.`);
    }
    try {
      const venda = await vendaValendo(ctx, p.lancamento_id!);
      const atuais = await f.estoque.itensDe([venda.id]);
      const item = (quantidade: number, preco?: number): ItemVendaArgs => ({
        produto: args.produto!,
        tamanho: args.tamanho ?? (d.tipo === "parecido" ? d.tamanho : null),
        cor: args.cor ?? (d.tipo === "parecido" ? d.cor : null),
        quantidade,
        e_produto_novo: true,
        ...(preco ? { preco_unit_centavos: preco } : {}),
      });
      let feito: ExecucaoFerramenta;
      let resumo: string;
      if (d.tipo === "preco") {
        const sai = atuais.find((i) => i.produto_id === d.produtoId && (!d.pecaId || i.peca_id === d.pecaId));
        if (!sai) throw new ErroFerramenta("Esse produto já não está na venda. Nada mudou.");
        feito = await trocar(ctx, f, venda, atuais, sai, [item(args.quantidade ?? sai.quantidade)]);
        resumo = `era ${nomeDeProduto(args.produto)}, preço mantido`;
      } else {
        feito = await vincularProduto(
          { lancamento_id: venda.id, itens: [item(Math.min(args.quantidade ?? d.quantidade, d.quantidade), d.precoUnit)] },
          ctx,
        );
        resumo = `ficou como ${nomeDeProduto(args.produto)}`;
      }
      const desfecho = frase("conversa", resumo);
      await f.estoque.concluirPendencia(p.id, desfecho);
      return { resultado: { ...(feito.resultado as object), pergunta: desfecho }, efeitos: { ...feito.efeitos, ...fechada(desfecho) } };
    } catch (e) {
      await f.estoque.reabrirPendencia(p.id);
      throw e;
    }
  }

  const r = await responderPendencia(
    {
      repo: ctx.repo,
      estoque: f.estoque,
      contando: f.contando,
      produtos: f.produtos,
      retorno: async (efeitos) => (await retornoDaVenda(efeitos, [], f)).estoque,
    },
    p.id,
    { acao: args.resposta, contagem: args.contagem },
    "conversa",
  );
  if (!r.ok) {
    return {
      resultado: { erro: r.desfecho, instrucao: "Nada mudou por esta pergunta. Diga isso com simplicidade." },
      efeitos: r.motivo === "invalida" ? {} : fechada(r.desfecho),
    };
  }
  return { resultado: { pergunta: r.desfecho }, efeitos: { estoque: r.resposta, ...fechada(r.desfecho) } };
}

/** Peças devolvidas ou descontadas de novo, como eco (só com o Estoque ligado). */
export const ecosDeDevolucao = (efeitos: readonly EfeitoPeca[]): Eco[] =>
  efeitos.map(ecoDaDevolucao).filter((x): x is Eco => x !== null);
