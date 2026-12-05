import { procurarProduto } from "./correspondencia";
import { juntarItens } from "./efeitos";
import { nomeDeProduto, normalizarCor, normalizarProduto, normalizarTamanho, rotuloPeca } from "./normalizacao";
import type { ItemNovo, Peca, ProdutoComPecas, RefPeca } from "./tipos";

/**
 * Monta os itens de uma venda: acha (ou cria) o produto, escolhe o preço e
 * diz o que precisa perguntar. Funções puras; nada é gravado aqui.
 *
 * Preços ("por X" é o total; "a X" e "cada" são o unitário):
 *   * sem valor dito, vale o preço guardado;
 *   * valor dito diferente do guardado: vale o dito, e se pergunta uma vez se
 *     é para atualizar o guardado;
 *   * a MEIva nunca inventa preço.
 */

export type ItemPedido = {
  produto: string;
  tamanho?: string | null;
  cor?: string | null;
  quantidade: number;
  preco_unit_centavos?: number | null;
  /** Resposta a "é o mesmo produto?": o id do produto, ou "novo". */
  mesmo_que?: string | null;
};

export type ItemParecido = {
  falado: string;
  tamanho: string | null;
  cor: string | null;
  quantidade: number;
  preco_unit_centavos: number;
  candidato: { id: string; nome: string };
};

export type PrecoDiferente = {
  produto_id: string;
  /** Preenchido quando o preço guardado é o da peça (tamanho/cor). */
  peca_id: string | null;
  nome: string;
  atual: number;
  novo: number;
};

export type PrecoUsado = { nome: string; quantidade: number; unit: number };

export type PlanoVenda =
  | {
      ok: true;
      valor_centavos: number;
      itens: ItemNovo[];
      /** Itens que esperam a resposta "é o mesmo produto?" (a venda é anotada sem eles). */
      parecidos: ItemParecido[];
      precos: PrecoDiferente[];
      usados: PrecoUsado[];
    }
  | { ok: false; semPreco: string[]; parecidos: { falado: string; candidato: string }[] };

export function acharPeca(produto: ProdutoComPecas, tamanho: string | null, cor: string | null): Peca | undefined {
  return produto.pecas.find((p) => p.tamanho === tamanho && p.cor === cor);
}

export const precoDaPeca = (produto: ProdutoComPecas, peca: Peca | undefined) =>
  peca?.preco_centavos ?? produto.preco_centavos;

type Resolvido = {
  pedido: ItemPedido;
  tamanho: string | null;
  cor: string | null;
  produto: ProdutoComPecas | null;
  peca: Peca | undefined;
  candidato: { id: string; nome: string } | null;
  guardado: number | null;
  dito: number | null;
};

function resolver(pedido: ItemPedido, produtos: readonly ProdutoComPecas[]): Resolvido {
  const tamanho = normalizarTamanho(pedido.tamanho);
  const cor = normalizarCor(pedido.cor);
  let produto: ProdutoComPecas | null = null;
  let candidato: Resolvido["candidato"] = null;
  const escolhido = pedido.mesmo_que && pedido.mesmo_que !== "novo" ? produtos.find((p) => p.id === pedido.mesmo_que) : null;
  if (escolhido) produto = escolhido;
  else {
    const c = procurarProduto(pedido.produto, produtos);
    if (c.tipo === "igual") produto = c.produto;
    else if (c.tipo === "parecido" && pedido.mesmo_que !== "novo") {
      candidato = { id: c.candidatos[0].id, nome: c.candidatos[0].nome };
    }
  }
  const peca = produto ? acharPeca(produto, tamanho, cor) : undefined;
  return {
    pedido,
    tamanho,
    cor,
    produto,
    peca,
    candidato,
    guardado: produto ? precoDaPeca(produto, peca) : null,
    dito: pedido.preco_unit_centavos ?? null,
  };
}

/** Junta o que a frase repete: mesma peça = mesma chave. */
function somarRepetidos<T extends { quantidade: number; preco_unit_centavos: number }>(
  lista: readonly T[],
  chave: (item: T) => string,
): T[] {
  const juntos = new Map<string, T>();
  for (const item of lista) {
    const k = chave(item);
    const ja = juntos.get(k);
    juntos.set(k, ja ? juntarItens(ja, item) : item);
  }
  return [...juntos.values()];
}

const chaveDoItem = (i: ItemNovo) =>
  "peca_id" in i ? i.peca_id : JSON.stringify(["produto_id" in i ? i.produto_id : i.nome_normalizado, i.tamanho, i.cor]);

/** A peça que o item descreve (acha ou cria no banco). */
export function refDoItem(
  falado: string,
  produto: Pick<ProdutoComPecas, "id"> | null,
  tamanho: string | null,
  cor: string | null,
  precoNovo: number | null,
): RefPeca {
  return produto
    ? { produto_id: produto.id, tamanho, cor, preco_produto_novo: precoNovo }
    : { nome: nomeDeProduto(falado), nome_normalizado: normalizarProduto(falado), tamanho, cor, preco_produto_novo: precoNovo };
}

export function planejarVenda(
  pedidos: readonly ItemPedido[],
  valorDito: number | null,
  produtos: readonly ProdutoComPecas[],
): PlanoVenda {
  const lista = pedidos.map((p) => resolver(p, produtos));

  if (valorDito === null) {
    const sem = lista.filter((r) => (r.dito ?? r.guardado) === null);
    if (sem.length) {
      return {
        ok: false,
        semPreco: sem.map((r) => rotuloPeca(r.produto?.nome ?? nomeDeProduto(r.pedido.produto), r.tamanho, r.cor)),
        parecidos: sem.flatMap((r) => (r.candidato ? [{ falado: r.pedido.produto, candidato: r.candidato.nome }] : [])),
      };
    }
  }

  // Preço unitário de cada item e se ele é "limpo" (dá para guardar e comparar).
  const unidades = lista.map((r) => ({ unit: r.dito ?? r.guardado, limpo: r.dito !== null }));
  if (valorDito !== null) {
    const semDito = lista.flatMap((r, i) => (r.dito === null ? [i] : []));
    const total = unidades.reduce((s, u, i) => s + (u.unit ?? 0) * lista[i].pedido.quantidade, 0);
    const bate = unidades.every((u) => u.unit !== null) && total === valorDito;
    if (!bate && semDito.length > 0) {
      const dosDitos = lista.reduce((s, r) => s + (r.dito ?? 0) * r.pedido.quantidade, 0);
      if (semDito.length === 1) {
        const i = semDito[0];
        const resto = Math.max(0, valorDito - dosDitos);
        const q = lista[i].pedido.quantidade;
        unidades[i] = { unit: Math.round(resto / q), limpo: resto > 0 && resto % q === 0 };
      } else {
        // Vários sem preço: o guardado, e o que sobrar dividido por peça (sem guardar nem perguntar).
        const conhecidos = semDito.reduce((s, i) => s + (lista[i].guardado ?? 0) * lista[i].pedido.quantidade, 0);
        const pecas = semDito.filter((i) => lista[i].guardado === null).reduce((s, i) => s + lista[i].pedido.quantidade, 0);
        const porPeca = pecas ? Math.max(0, Math.round((valorDito - dosDitos - conhecidos) / pecas)) : 0;
        for (const i of semDito) unidades[i] = { unit: lista[i].guardado ?? porPeca, limpo: false };
      }
    }
  }

  const itens: ItemNovo[] = [];
  const parecidos: ItemParecido[] = [];
  const precos = new Map<string, PrecoDiferente>();
  const usados: PrecoUsado[] = [];

  lista.forEach((r, i) => {
    const unit = unidades[i].unit ?? 0;
    const { quantidade } = r.pedido;
    if (r.candidato) {
      parecidos.push({
        falado: nomeDeProduto(r.pedido.produto),
        tamanho: r.tamanho,
        cor: r.cor,
        quantidade,
        preco_unit_centavos: unit,
        candidato: r.candidato,
      });
      return;
    }
    const precoNovo = unidades[i].limpo && unit > 0 ? unit : null;
    itens.push({
      ...refDoItem(r.pedido.produto, r.produto, r.tamanho, r.cor, precoNovo),
      quantidade,
      preco_unit_centavos: unit,
    });
    const nome = rotuloPeca(r.produto?.nome ?? nomeDeProduto(r.pedido.produto), r.tamanho, r.cor);
    if (r.guardado !== null && r.produto) {
      if (r.dito === null && unit === r.guardado) usados.push({ nome, quantidade, unit });
      else if (unidades[i].limpo && unit !== r.guardado) {
        const daPeca = r.peca?.preco_centavos != null;
        precos.set(daPeca ? r.peca!.id : r.produto.id, {
          produto_id: r.produto.id,
          peca_id: daPeca ? r.peca!.id : null,
          nome: daPeca ? nome : r.produto.nome,
          atual: r.guardado,
          novo: unit,
        });
      }
    }
  });

  return {
    ok: true,
    valor_centavos: valorDito ?? unidades.reduce((s, u, i) => s + (u.unit ?? 0) * lista[i].pedido.quantidade, 0),
    itens: somarRepetidos(itens, chaveDoItem),
    // Uma pergunta por peça: a segunda resposta não teria o que ligar.
    parecidos: somarRepetidos(parecidos, (p) => JSON.stringify([normalizarProduto(p.falado), p.tamanho, p.cor])),
    precos: [...precos.values()],
    usados,
  };
}
