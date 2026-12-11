import type { LancamentoSalvo, RepositorioLancamentos } from "@/lib/lancamentos/tipos";
import { formatarCentavos } from "@/lib/formatacao";
import { conteudo } from "./com-estoque";
import { nomeDeProduto, normalizarCor, normalizarProduto, normalizarTamanho } from "./normalizacao";
import type { Eco, Pergunta, RespostaEstoque } from "./textos";
import type { ItemNovo, ItemVenda, Pendencia, ProdutoComPecas, RepositorioEstoque } from "./tipos";
import { refDoItem } from "./venda";

/**
 * Pendências: o lado do servidor dos cartões com botões. Toda ação (botão ou
 * resposta por texto/voz) passa por aqui, que:
 *   1. recusa pendência resolvida ou vencida;
 *   2. fecha antes de agir (só a primeira resposta vale);
 *   3. confere o estado ATUAL da venda e do produto antes de mudar algo.
 */

export type AcaoPendencia = "atualizar" | "so_desta_vez" | "mesmo" | "novo" | "informar" | "depois";

export const ACOES_DO_TIPO: Record<Pergunta["tipo"], readonly AcaoPendencia[]> = {
  preco: ["atualizar", "so_desta_vez"],
  parecido: ["mesmo", "novo"],
  contagem: ["informar", "depois"],
};

export const DESFECHO_EXPIRADA = "Essa pergunta expirou. Nada foi alterado.";
export const DESFECHO_MUDOU = "Não mudei nada: a venda ou o produto mudou depois desta pergunta.";

export type Origem = "botao" | "conversa" | "assunto";

/** "Respondido na conversa: preço mantido". */
export function frase(origem: Origem, resumo: string): string {
  if (origem === "conversa") return `Respondido na conversa: ${resumo}`;
  if (origem === "assunto") return `A conversa seguiu: ${resumo}`;
  return `${resumo.charAt(0).toUpperCase()}${resumo.slice(1)}.`;
}

/** O que acontece quando a pessoa muda de assunto sem responder. */
const SEM_RESPOSTA: Record<Pergunta["tipo"], string> = {
  preco: "preço mantido",
  parecido: "a venda ficou sem esse produto",
  contagem: "contagem para depois",
};

/** O texto de quem já não está aberta. */
export const desfechoDe = (p: Pick<Pendencia, "desfecho">) => p.desfecho ?? DESFECHO_EXPIRADA;

/**
 * Grava as perguntas e devolve cada uma com o id da pendência. Sem como gravar
 * (banco sem a 0009), não há cartão: a venda já está salva.
 */
export async function abrirPerguntas(estoque: RepositorioEstoque, perguntas: readonly Pergunta[]): Promise<Pergunta[]> {
  if (!perguntas.length) return [];
  try {
    const criadas = await estoque.criarPendencias(
      perguntas.map((p) => ({
        tipo: p.tipo,
        chave: p.chave,
        lancamento_id: p.tipo === "contagem" ? null : p.lancamentoId,
        quantidade_dita: p.tipo === "contagem" ? null : p.quantidadeDita,
        dados: p,
      })),
    );
    return criadas.map((c) => ({ ...c.dados, id: c.id }));
  } catch (e) {
    console.error("[estoque] sem as perguntas na tela", e);
    return [];
  }
}

/** Abertas agora. Sem como ler, nenhuma. */
export async function abertas(estoque: RepositorioEstoque): Promise<Pendencia[]> {
  try {
    return await estoque.pendenciasAbertas();
  } catch (e) {
    console.error("[estoque] sem ler as perguntas abertas", e);
    return [];
  }
}

/** Fecha (como respondidas) as abertas que o filtro escolher. */
export async function fecharAbertas(
  estoque: RepositorioEstoque,
  filtro: (p: Pendencia) => boolean,
  resumo: (p: Pendencia) => string,
  origem: Origem = "conversa",
): Promise<void> {
  for (const p of (await abertas(estoque)).filter(filtro)) await estoque.fecharPendencia(p.id, frase(origem, resumo(p)));
}

/**
 * Fim de uma mensagem: o que estava aberto antes dela e ninguém respondeu é
 * fechado sem mudar nada. Devolve o desfecho de cada uma, para a tela.
 */
export async function encerrarDaConversa(
  estoque: RepositorioEstoque,
  antes: readonly Pendencia[],
): Promise<{ id: string; desfecho: string }[]> {
  const fechadas: { id: string; desfecho: string }[] = [];
  for (const { id, tipo } of antes) {
    try {
      await estoque.fecharPendencia(id, frase("assunto", SEM_RESPOSTA[tipo]));
      const agora = await estoque.pendencia(id);
      if (agora) fechadas.push({ id, desfecho: desfechoDe(agora) });
    } catch (e) {
      console.error("[estoque] pergunta não encerrada", e);
    }
  }
  return fechadas;
}

// --- trocar o produto de uma venda --------------------------------------------

/** O item novo é a mesma peça do que sai? */
export function mesmaPeca(sai: ItemVenda, entra: ItemNovo): boolean {
  if ("peca_id" in entra) return entra.peca_id === sai.peca_id;
  const produto = "produto_id" in entra ? entra.produto_id === sai.produto_id : entra.nome_normalizado === normalizarProduto(sai.produto_nome);
  return produto && entra.tamanho === sai.tamanho && entra.cor === sai.cor;
}

/**
 * Troca (nunca soma): tira `entram` de dentro de `sai`. O que sobra de `sai`
 * continua na venda. A peça errada volta para a contagem (se foi contada) e a
 * certa sai. A venda é refeita (o id muda); o valor no caixa não muda.
 * null = a venda não está mais valendo.
 */
export async function trocarItem(
  estoque: RepositorioEstoque,
  venda: LancamentoSalvo,
  atuais: readonly ItemVenda[],
  sai: ItemVenda,
  entram: readonly ItemNovo[],
  origem: Origem,
  /** Nova descrição da venda (quando a antiga foi feita a partir do nome do produto que saiu). */
  descricao?: string,
) {
  const trocadas = entram.reduce((s, i) => s + i.quantidade, 0);
  if (trocadas > sai.quantidade) throw new RangeError("troca maior que o item");
  const manter = (i: ItemVenda, quantidade: number) => ({ peca_id: i.peca_id, quantidade, preco_unit_centavos: i.preco_unit_centavos });
  const sobra = sai.quantidade - trocadas;
  const r = await estoque.substituirVenda(venda.id, conteudo(venda, descricao ? { descricao } : {}), [
    ...atuais.filter((i) => i.id !== sai.id).map((i) => manter(i, i.quantidade)),
    ...(sobra > 0 ? [manter(sai, sobra)] : []),
    ...entram,
  ]);
  if (!r) return null;
  // A venda já foi refeita: falhar aqui não pode desfazer a resposta.
  await estoque.moverPendencias(venda.id, r.criado.id).catch((e) => console.error("[estoque] perguntas não movidas", e));
  // A pergunta de preço do produto que saiu da venda não vale mais.
  const aindaTem = sobra > 0 || atuais.some((i) => i.id !== sai.id && i.produto_id === sai.produto_id);
  if (!aindaTem) {
    await fecharAbertas(
      estoque,
      (p) => p.dados.tipo === "preco" && p.lancamento_id === r.criado.id && p.dados.produtoId === sai.produto_id,
      () => "era outro produto, preço mantido",
      origem,
    );
  }
  return r;
}

// --- responder -----------------------------------------------------------------

export type Resposta = { acao: AcaoPendencia; contagem?: number };

export type ResultadoPendencia =
  | { ok: true; desfecho: string; resposta: RespostaEstoque }
  | { ok: false; motivo: "nao_existe" | "fechada" | "mudou" | "invalida"; desfecho: string };

export type Dependencias = {
  repo: RepositorioLancamentos;
  estoque: RepositorioEstoque;
  contando: boolean;
  produtos: ProdutoComPecas[];
  /** Ecos e perguntas novas do que as peças sofreram. */
  retorno: (efeitos: NonNullable<Awaited<ReturnType<RepositorioEstoque["vincularItens"]>>>["efeitos"]) => Promise<RespostaEstoque>;
};

class Mudou extends Error {}

async function vendaValendo(deps: Dependencias, id: string) {
  const venda = await deps.repo.buscarPorId(id);
  if (!venda || venda.anulado_em) throw new Mudou();
  return { venda, itens: await deps.estoque.itensDe([id]) };
}

const produtoAtivo = (deps: Dependencias, id: string) => {
  const p = deps.produtos.find((x) => x.id === id && !x.arquivado_em);
  if (!p) throw new Mudou();
  return p;
};

/** Faz o que a resposta pede. Lança Mudou antes de qualquer escrita se o estado não bate. */
async function aplicar(deps: Dependencias, p: Pendencia, r: Resposta): Promise<{ resumo: string; resposta: RespostaEstoque }> {
  const nada: RespostaEstoque = { ecos: [], perguntas: [] };
  const d = p.dados;

  if (d.tipo === "preco") {
    if (r.acao !== "atualizar") return { resumo: "preço mantido", resposta: nada };
    const { itens } = await vendaValendo(deps, p.lancamento_id!);
    const produto = produtoAtivo(deps, d.produtoId);
    if (!itens.some((i) => i.produto_id === d.produtoId)) throw new Mudou();
    const peca = d.pecaId ? produto.pecas.find((x) => x.id === d.pecaId) : undefined;
    const atual = d.pecaId ? peca?.preco_centavos : produto.preco_centavos;
    if (atual !== d.precoAtual) throw new Mudou();
    const campos = { preco_centavos: d.precoNovo };
    if (d.pecaId) await deps.estoque.atualizarPeca(d.pecaId, campos);
    else await deps.estoque.atualizarProduto(d.produtoId, campos);
    return { resumo: `preço atualizado para ${formatarCentavos(d.precoNovo)}`, resposta: nada };
  }

  if (d.tipo === "contagem") {
    if (r.acao !== "informar") return { resumo: "contagem para depois", resposta: nada };
    const peca = deps.produtos.flatMap((x) => x.pecas).find((x) => x.id === d.pecaId);
    if (!deps.contando || !peca?.conferir) throw new Mudou();
    const efeito = await deps.estoque.contar({ peca_id: d.pecaId }, r.contagem!);
    const eco: Eco = { lancamentoId: null, texto: `Contagem acertada: ${d.nome}, ${efeito.contagem}` };
    return { resumo: `você tem ${r.contagem} ${d.nome}`, resposta: { ecos: [eco], perguntas: [] } };
  }

  const { itens } = await vendaValendo(deps, p.lancamento_id!);
  const jaNaVenda = itens.reduce((s, i) => s + i.quantidade, 0);
  if (jaNaVenda + d.quantidade > d.quantidadeDita) throw new Mudou();
  const mesmo = r.acao === "mesmo";
  const produto = mesmo ? produtoAtivo(deps, d.candidato.id) : null;
  const feito = await deps.estoque.vincularItens(p.lancamento_id!, [
    {
      ...refDoItem(nomeDeProduto(d.falado), produto, normalizarTamanho(d.tamanho), normalizarCor(d.cor), d.precoUnit || null),
      quantidade: d.quantidade,
      preco_unit_centavos: d.precoUnit,
    },
  ]);
  if (!feito?.efeitos.length) throw new Mudou();
  return {
    resumo: mesmo ? `juntei com ${d.candidato.nome}` : `ficou como outro produto: ${d.falado}`,
    resposta: await deps.retorno(feito.efeitos),
  };
}

export async function responderPendencia(
  deps: Dependencias,
  id: string,
  r: Resposta,
  origem: Origem,
): Promise<ResultadoPendencia> {
  const p = await deps.estoque.pendencia(id);
  if (!p) return { ok: false, motivo: "nao_existe", desfecho: DESFECHO_EXPIRADA };
  if (!ACOES_DO_TIPO[p.tipo].includes(r.acao) || (r.acao === "informar" && r.contagem === undefined)) {
    return { ok: false, motivo: "invalida", desfecho: "Essa resposta não serve para essa pergunta." };
  }
  // Fecha antes de agir: uma segunda resposta ao mesmo tempo para aqui.
  if (!(await deps.estoque.fecharPendencia(id, frase(origem, "respondida")))) {
    const agora = await deps.estoque.pendencia(id);
    return { ok: false, motivo: "fechada", desfecho: agora?.estado === "resolvida" ? desfechoDe(agora) : DESFECHO_EXPIRADA };
  }
  try {
    const feito = await aplicar(deps, p, r);
    const desfecho = frase(origem, feito.resumo);
    await deps.estoque.concluirPendencia(id, desfecho);
    return { ok: true, desfecho, resposta: feito.resposta };
  } catch (e) {
    if (e instanceof Mudou) {
      await deps.estoque.concluirPendencia(id, DESFECHO_MUDOU);
      return { ok: false, motivo: "mudou", desfecho: DESFECHO_MUDOU };
    }
    await deps.estoque.reabrirPendencia(id);
    throw e;
  }
}
