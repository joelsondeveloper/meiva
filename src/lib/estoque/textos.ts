import { formatarCentavos } from "@/lib/formatacao";
import { rotuloPeca } from "./normalizacao";
import type { EfeitoPeca, ItemVenda, TipoMovimento } from "./tipos";
import type { ItemParecido, PrecoDiferente, PrecoUsado } from "./venda";

/**
 * Frases do estoque: o eco no comprovante e as perguntas com botões. Saem do
 * servidor (do que o banco devolveu), nunca da cabeça da IA.
 */

export type Eco = { lancamentoId: string | null; texto: string };

/**
 * Pergunta com botões. `id` é o da pendência no servidor; `resposta` é o
 * desfecho (null = ainda aberta), e com ele o cartão fica sem botões.
 */
export type Pergunta = { id: string; chave: string; texto: string; resposta: string | null } & (
  | { tipo: "contagem"; pecaId: string; nome: string }
  | {
      tipo: "preco";
      produtoId: string;
      pecaId: string | null;
      precoAtual: number;
      precoNovo: number;
      lancamentoId: string;
      quantidadeDita: number;
    }
  | {
      tipo: "parecido";
      lancamentoId: string;
      falado: string;
      tamanho: string | null;
      cor: string | null;
      quantidade: number;
      precoUnit: number;
      candidato: { id: string; nome: string };
      quantidadeDita: number;
    }
);

export type RespostaEstoque = { ecos: Eco[]; perguntas: Pergunta[] };

const nomeDo = (e: Pick<EfeitoPeca, "produto_nome" | "tamanho" | "cor">) => rotuloPeca(e.produto_nome, e.tamanho, e.cor);
const ficam = (n: number) => (n === 1 ? "fica 1" : `ficam ${n}`);

/** "Produto novo: Blusa M, R$ 50,00". */
export function ecoDeProdutoNovo(e: EfeitoPeca): Eco | null {
  if (!e.produto_criado) return null;
  const preco = e.preco_centavos === null ? "" : `, ${formatarCentavos(e.preco_centavos)}`;
  return { lancamentoId: e.lancamento_id, texto: `Produto novo: ${nomeDo(e)}${preco}` };
}

/** "Tirei 2 Blusa M, ficam 8". null quando a peça não é contada. */
export function ecoDaContagem(e: EfeitoPeca): Eco | null {
  if (!e.contada || e.contagem === null || e.quantidade === 0) return null;
  const verbo = e.quantidade < 0 ? "Tirei" : "Coloquei";
  const fim = e.contagem < 0 ? "a contagem ficou abaixo de zero" : ficam(e.contagem);
  return { lancamentoId: e.lancamento_id, texto: `${verbo} ${Math.abs(e.quantidade)} ${nomeDo(e)}, ${fim}` };
}

/** Anular devolve; o texto é "Devolvi". */
export function ecoDaDevolucao(e: EfeitoPeca): Eco | null {
  const eco = ecoDaContagem(e);
  return eco && e.quantidade > 0 ? { ...eco, texto: eco.texto.replace(/^Coloquei/, "Devolvi") } : eco;
}

export function ecoDaChegada(e: EfeitoPeca): Eco {
  return (
    ecoDaContagem(e) ?? {
      lancamentoId: e.lancamento_id,
      texto: `Chegaram ${e.quantidade} ${nomeDo(e)}. Ainda não conto essa peça.`,
    }
  );
}

export function ecoDoInformado(e: EfeitoPeca): Eco {
  const comeco = e.antes === null ? "Comecei a contar" : "Contagem acertada";
  return { lancamentoId: null, texto: `${comeco}: ${nomeDo(e)}, ${e.contagem}` };
}

export const ecoDoPrecoUsado = (u: PrecoUsado): string =>
  u.quantidade === 1
    ? `1 ${u.nome} a ${formatarCentavos(u.unit)}`
    : `${u.quantidade} ${u.nome} a ${formatarCentavos(u.unit)} cada, ${formatarCentavos(u.unit * u.quantidade)}`;

/** Uma frase quando a venda deixa a peça no mínimo que a pessoa definiu (ou abaixo). */
export function avisoDeAcabando(e: EfeitoPeca): string | null {
  if (!e.contada || e.contagem === null || e.estoque_minimo === null || e.contagem < 0) return null;
  if (e.contagem > e.estoque_minimo) return null;
  return e.contagem === 0 ? `${nomeDo(e)} acabou.` : `${nomeDo(e)} está acabando: ${ficam(e.contagem).replace(/^fica/, "sobra")}.`;
}

/** A venda deixou a contagem negativa: pergunta quantas tem. */
export function perguntaDeContagem(e: EfeitoPeca): Pergunta | null {
  if (!e.contada || e.contagem === null || e.contagem >= 0 || e.quantidade >= 0) return null;
  const nome = nomeDo(e);
  return {
    tipo: "contagem",
    id: `contagem-${e.peca_id}`,
    chave: `contagem-${e.peca_id}`,
    pecaId: e.peca_id,
    nome,
    texto: `Você tinha ${Math.max(e.antes ?? 0, 0)} ${nome} e vendeu ${-e.quantidade}. Quantas tem agora?`,
    resposta: null,
  };
}

export function perguntaDePreco(p: PrecoDiferente, lancamentoId: string, quantidadeDita: number): Pergunta {
  return {
    tipo: "preco",
    id: `preco-${p.peca_id ?? p.produto_id}`,
    chave: `preco-${p.peca_id ?? p.produto_id}`,
    precoAtual: p.atual,
    lancamentoId,
    quantidadeDita,
    produtoId: p.produto_id,
    pecaId: p.peca_id,
    precoNovo: p.novo,
    texto: `O preço guardado de ${p.nome} é ${formatarCentavos(p.atual)}. Atualizar para ${formatarCentavos(p.novo)}?`,
    resposta: null,
  };
}

export function perguntaDeParecido(p: ItemParecido, lancamentoId: string, indice: number, quantidadeDita: number): Pergunta {
  return {
    tipo: "parecido",
    id: `parecido-${lancamentoId}-${indice}`,
    chave: `parecido-${lancamentoId}-${indice}`,
    quantidadeDita,
    lancamentoId,
    falado: p.falado,
    tamanho: p.tamanho,
    cor: p.cor,
    quantidade: p.quantidade,
    precoUnit: p.preco_unit_centavos,
    candidato: p.candidato,
    texto: `“${p.falado}” é o mesmo produto que “${p.candidato.nome}”?`,
    resposta: null,
  };
}

/** "2 Blusa M, 1 Calça 38": o que foi vendido, para as listas. */
export const resumoDosItens = (itens: readonly ItemVenda[]) =>
  itens.map((i) => `${i.quantidade} ${rotuloPeca(i.produto_nome, i.tamanho, i.cor)}`).join(", ");

export const ROTULO_MOVIMENTO: Record<TipoMovimento, string> = {
  contagem_inicial: "Começou a contar",
  entrada: "Chegaram peças",
  venda: "Venda",
  ajuste: "Acerto da contagem",
  devolucao: "Devolução",
  anulacao_venda: "Venda anulada",
  restauracao_venda: "Venda restaurada",
  correcao_venda: "Venda corrigida",
};
