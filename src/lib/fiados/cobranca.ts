import { formatarCentavos } from "@/lib/formatacao";
import type { Lancamento } from "@/lib/interpreter/schema";

/**
 * Mensagem de cobrança do fiado para mandar pelo WhatsApp.
 *
 * Função pura: não lê data do relógio nem nada do aparelho. A tela passa a
 * conta em aberto da pessoa (somada no banco), a data de hoje e a chave Pix
 * (se houver).
 * Nada daqui é gravado: o texto só vira um link https://wa.me/?text=…
 */

/** Lançamento do histórico do fiado (venda fiado ou recebimento). */
export type LancamentoDoFiado = Pick<
  Lancamento,
  "natureza" | "valor_centavos" | "forma_pagamento" | "descricao" | "data"
> & { created_at?: string; anulado_em?: string | null };

export type DadosCobranca = {
  /** Nome como está no fiado ("Marta", "Dona Cida", "Sem nome"). */
  pessoa: string;
  conta: ContaDaPessoa;
  /** Hoje (YYYY-MM-DD): o ano só aparece nas datas de outro ano. */
  hoje: string;
  chavePix?: string;
  /** Teto do link; padrão MAX_TAMANHO_LINK (só muda nos testes). */
  maxTamanhoLink?: number;
};

/** Quantas compras a mensagem lista, no máximo. As outras viram "e mais N". */
export const MAX_COMPRAS_NA_MENSAGEM = 5;

/**
 * Teto do link inteiro (já codificado). Navegadores aceitam muito mais, mas o
 * WhatsApp e alguns celulares cortam links longos; 2.000 caracteres é o limite
 * seguro mais citado para URLs e cabe com folga uma mensagem de 5 compras.
 */
export const MAX_TAMANHO_LINK = 2000;

/** Descrição longa é cortada para a mensagem não virar um extrato. */
const MAX_DESCRICAO = 40;

/** Tratamentos comuns no balcão: "Dona Cida" continua "Dona Cida", não "Dona". */
const TRATAMENTOS = new Set(["dona", "seu", "sr", "sr.", "sra", "sra.", "dr", "dr.", "dra", "dra.", "tia", "tio"]);

const meses = new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "long", timeZone: "UTC" });

/** R$ com espaço comum (o Intl usa espaço não separável, que atrapalha ao copiar). */
export const reais = (centavos: number) => formatarCentavos(centavos).replace(/\s/g, " ");

/** "maria das graças" -> "Maria"; "dona cida" -> "Dona Cida"; "Sem nome" -> null. */
export function primeiroNome(pessoa: string): string | null {
  const partes = pessoa.trim().split(/\s+/).filter(Boolean);
  if (partes.length === 0 || pessoa.trim().toLowerCase() === "sem nome") return null;
  const maiuscula = (p: string) => p.charAt(0).toLocaleUpperCase("pt-BR") + p.slice(1);
  const usa = TRATAMENTOS.has(partes[0].toLowerCase()) && partes.length > 1 ? 2 : 1;
  return partes.slice(0, usa).map(maiuscula).join(" ");
}

const doMesmoAno = (data: string, hoje: string) => data.slice(0, 4) === hoje.slice(0, 4);

/** "2026-11-05" -> "05/11" (ou "05/11/2025" se for de outro ano). */
export function dataCurta(data: string, hoje: string): string {
  const [a, m, d] = data.split("-");
  return doMesmoAno(data, hoje) ? `${d}/${m}` : `${d}/${m}/${a}`;
}

/** "2026-11-05" -> "5 de novembro" (ou "5 de novembro de 2025"). */
export function dataLonga(data: string, hoje: string): string {
  const texto = meses.format(new Date(`${data}T00:00:00Z`));
  return doMesmoAno(data, hoje) ? texto : `${texto} de ${data.slice(0, 4)}`;
}

const plural = (n: number, um: string, varios: string) => (n === 1 ? `1 ${um}` : `${n} ${varios}`);

function encurtar(descricao: string): string {
  const limpa = descricao.trim().replace(/\s+/g, " ");
  const texto = limpa.length > MAX_DESCRICAO ? `${limpa.slice(0, MAX_DESCRICAO - 1).trimEnd()}…` : limpa;
  return texto.charAt(0).toLocaleUpperCase("pt-BR") + texto.slice(1);
}

export type ContaEmAberto = {
  /** Total que falta receber (igual ao da tela). */
  total: number;
  /** Compras ainda não pagas, da mais recente para a mais antiga. */
  compras: LancamentoDoFiado[];
  /** Parte já paga da compra mais antiga ainda em aberto (pagamento parcial). */
  abatido: number;
};

/** Compra ainda em aberto, como a mensagem lista. */
export type CompraEmAberto = Pick<LancamentoDoFiado, "natureza" | "forma_pagamento" | "descricao" | "valor_centavos" | "data">;

/**
 * A conta em aberto resumida: o que a mensagem precisa, sem carregar o
 * histórico inteiro. No Supabase é a função conta_em_aberto (migração 0007).
 */
export type ContaDaPessoa = {
  total: number;
  /** Quantas compras ainda estão em aberto. */
  quantidade: number;
  /** Data da compra mais antiga em aberto (null = nenhuma). */
  desde: string | null;
  abatido: number;
  /** As mais recentes em aberto (no máximo MAX_COMPRAS_NA_MENSAGEM). */
  recentes: CompraEmAberto[];
};

/** Resume a conta de um histórico completo (repositório em memória). */
export function contaDaPessoa(historico: readonly LancamentoDoFiado[]): ContaDaPessoa {
  const { total, compras, abatido } = contaEmAberto(historico);
  return {
    total,
    quantidade: compras.length,
    desde: compras.at(-1)?.data ?? null,
    abatido,
    recentes: compras
      .slice(0, MAX_COMPRAS_NA_MENSAGEM)
      .map(({ natureza, forma_pagamento, valor_centavos, descricao, data }) => ({
        natureza,
        forma_pagamento,
        valor_centavos,
        descricao,
        data,
      })),
  };
}

/**
 * Quais compras ainda estão em aberto. Os pagamentos quitam primeiro as
 * compras mais antigas (como num caderno de fiado): assim "desde quando" é a
 * compra mais antiga que ainda não foi paga, não a primeira da vida.
 */
export function contaEmAberto(historico: readonly LancamentoDoFiado[]): ContaEmAberto {
  const validos = historico.filter((l) => !l.anulado_em);
  let pago = validos
    .filter((l) => l.natureza === "recebimento_fiado")
    .reduce((s, l) => s + l.valor_centavos, 0);
  const comprasAntigasPrimeiro = validos
    .filter((l) => l.natureza === "venda" && l.forma_pagamento === "fiado")
    .sort((a, b) => a.data.localeCompare(b.data) || (a.created_at ?? "").localeCompare(b.created_at ?? ""));

  const abertas: LancamentoDoFiado[] = [];
  let abatido = 0;
  for (const c of comprasAntigasPrimeiro) {
    if (pago >= c.valor_centavos) {
      pago -= c.valor_centavos;
      continue;
    }
    if (abertas.length === 0) abatido = pago;
    pago = 0;
    abertas.push(c);
  }

  const total = abertas.reduce((s, c) => s + c.valor_centavos, 0) - abatido;
  return { total, compras: abertas.reverse(), abatido };
}

/** Monta o texto com no máximo `maxItens` compras listadas. */
function montarTexto(dados: DadosCobranca, maxItens: number): string {
  const { hoje } = dados;
  const nome = primeiroNome(dados.pessoa);
  const { total, quantidade, desde, abatido, recentes } = dados.conta;
  const linhas: string[] = [nome ? `Oi, ${nome}! Tudo bem?` : "Oi! Tudo bem?", ""];

  if (quantidade === 1 && desde) {
    linhas.push(`Passando para lembrar do fiado: ficou ${reais(total)} em aberto, da compra de ${dataLonga(desde, hoje)}.`);
  } else if (desde) {
    linhas.push(
      `Passando para lembrar do fiado: ficou ${reais(total)} em aberto, de ${quantidade} compras, desde ${dataLonga(desde, hoje)}.`,
    );
  } else {
    linhas.push(`Passando para lembrar do fiado: ficou ${reais(total)} em aberto.`);
  }

  const listadas = recentes.slice(0, Math.max(0, maxItens));
  if (listadas.length > 0) {
    linhas.push("");
    for (const c of listadas) {
      linhas.push(`• ${dataCurta(c.data, hoje)} · ${encurtar(c.descricao)} · ${reais(c.valor_centavos)}`);
    }
    const resto = quantidade - listadas.length;
    if (resto > 0) linhas.push(`e mais ${plural(resto, "compra", "compras")}`);
  }

  if (abatido > 0) linhas.push("", `Já descontei ${reais(abatido)} que você pagou.`);

  const chave = dados.chavePix?.trim();
  if (chave) linhas.push("", `Pode pagar por Pix: ${chave}`);

  linhas.push("", "Quando fica bom para você acertar? Um abraço!");
  return linhas.join("\n");
}

/** Link do WhatsApp com o texto pronto; a pessoa escolhe o contato no próprio app. */
export function linkWhatsApp(texto: string): string {
  return `https://wa.me/?text=${encodeURIComponent(texto)}`;
}

/** true quando o link cabe no teto (vale também para o texto editado à mão). */
export const linkCabe = (texto: string, teto = MAX_TAMANHO_LINK) => linkWhatsApp(texto).length <= teto;

/**
 * Mensagem padrão da cobrança. Lista até 5 compras (as mais recentes) e, se
 * o link passar do teto, tira compras da lista até caber (somando no "e mais N").
 */
export function montarMensagemCobranca(dados: DadosCobranca): string {
  for (let itens = Math.min(MAX_COMPRAS_NA_MENSAGEM, dados.conta.recentes.length); itens > 0; itens--) {
    const texto = montarTexto(dados, itens);
    if (linkCabe(texto, dados.maxTamanhoLink)) return texto;
  }
  return montarTexto(dados, 0);
}
