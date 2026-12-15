/**
 * Do CNAE (atividade da Receita) para o tipo de DAS do MEI: comércio (ICMS),
 * serviços (ISS) ou os dois. Só responde quando é SEGURO; em qualquer dúvida
 * devolve null e o app pergunta à pessoa com 3 botões.
 *
 * Regra (suposição registrada em docs/mei/teto.md e na PR; precisa de
 * validação de contador): olha a divisão do CNAE (os 2 primeiros dígitos).
 *   * 45, 46 e 47 (comércio de veículos, atacado e varejo): comércio;
 *   * divisões de serviço puro, sem ICMS no MEI: serviços;
 *   * o resto (indústria, alimentação, transporte, agro, construção...) é
 *     AMBÍGUO: no MEI o mesmo grupo pode pagar ICMS, ISS ou os dois,
 *     conforme a ocupação. Pergunta.
 * Com a atividade principal e as secundárias: todas comércio = comércio;
 * todas serviços = serviços; as duas coisas = comércio e serviços; qualquer
 * uma ambígua = pergunta.
 */

export type AtividadeTipo = "comercio" | "servicos" | "comercio_servicos";

export const ATIVIDADES: readonly { valor: AtividadeTipo; rotulo: string }[] = [
  { valor: "comercio", rotulo: "Produtos" },
  { valor: "servicos", rotulo: "Serviços" },
  { valor: "comercio_servicos", rotulo: "Os dois" },
];

export const ehAtividadeTipo = (v: unknown): v is AtividadeTipo =>
  v === "comercio" || v === "servicos" || v === "comercio_servicos";

const COMERCIO = new Set([45, 46, 47]);

/**
 * Serviços sem venda de mercadoria no MEI: informática (62, 63), escritório e
 * apoio (69 a 75, 77 a 82), educação (85), saúde e assistência (86 a 88),
 * arte e lazer (90 a 93), reparação (95) e serviços pessoais como cabeleireiro
 * e lavanderia (96).
 */
const SERVICOS = new Set([62, 63, 69, 70, 71, 72, 73, 74, 75, 77, 78, 79, 80, 81, 82, 85, 86, 87, 88, 90, 91, 92, 93, 95, 96]);

/** CNAE com 7 dígitos (4781400) ou o texto "47.81-4-00". */
export function divisaoDoCnae(cnae: number | string): number | null {
  const d = String(cnae).replace(/\D/g, "");
  if (d.length < 5 || d.length > 7) return null;
  return Number(d.padStart(7, "0").slice(0, 2));
}

function tipoDeUm(cnae: number | string): "comercio" | "servicos" | null {
  const div = divisaoDoCnae(cnae);
  if (div === null) return null;
  if (COMERCIO.has(div)) return "comercio";
  if (SERVICOS.has(div)) return "servicos";
  return null;
}

/** Tipo de DAS pelas atividades (principal primeiro). null = não dá para saber com segurança: pergunte. */
export function tipoDasAtividades(cnaes: readonly (number | string)[]): AtividadeTipo | null {
  const validos = cnaes.filter((c) => Number(String(c).replace(/\D/g, "")) > 0);
  if (validos.length === 0) return null;
  const tipos = validos.map(tipoDeUm);
  if (tipos.some((t) => t === null)) return null;
  const temComercio = tipos.includes("comercio");
  const temServicos = tipos.includes("servicos");
  if (temComercio && temServicos) return "comercio_servicos";
  return temComercio ? "comercio" : "servicos";
}

export const rotuloDaAtividade = (t: AtividadeTipo): string =>
  t === "comercio" ? "comércio" : t === "servicos" ? "serviços" : "comércio e serviços";
