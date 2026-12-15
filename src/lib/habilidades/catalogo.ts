/**
 * Catálogo de habilidades: funções extras que começam escondidas e a pessoa
 * liga quando precisa (nas boas-vindas, aceitando uma sugestão, pedindo no
 * chat ou no menu "Mais").
 *
 * O núcleo NÃO está aqui e nunca desliga: Conversa (chat), saldo, a lista
 * "Hoje" e o Resumo.
 *
 * Desligar uma habilidade só esconde a tela. Os dados ficam como estão e as
 * regras de dinheiro não mudam (fiado continua fora do saldo, etc.).
 *
 * Para criar uma nova: acrescente o id em IdHabilidade, a entrada em
 * HABILIDADES (com `pronta: false` até a tela existir) e, se tiver aba, a
 * posição dela em ORDEM_DAS_ABAS. Habilidade não pronta não aparece para a
 * pessoa nem para o agente.
 */

/** Ids possíveis. As futuras entram aqui quando forem começadas. */
export type IdHabilidade = "fiado" | "extrato_completo" | "produtos" | "estoque" | "contas" | "mei";

export type Aba = {
  href: string;
  /** Rótulo curto da aba (barra de baixo e lateral). */
  rotulo: string;
};

export type Habilidade = {
  id: IdHabilidade;
  /** Nome para a pessoa ("os Fiados"). */
  nome: string;
  /** Nome com artigo, para frases ("Liguei os Fiados"). */
  nomeComArtigo: string;
  /** Título da tela quando a pessoa abre a rota com a função desligada. */
  tituloDesligada: string;
  /** O que faz, numa frase curta e sem jargão. */
  frase: string;
  /** Para o agente: em que situação da conversa ela ajuda de verdade. */
  quandoAjuda: string;
  /** Onde aparece na tela quando ligada (para o agente e para os avisos). */
  ondeAparece: string;
  /** Aba própria, se tiver. */
  aba: Aba | null;
  /** Tela da função sem aba própria (abre por um link em outra tela). */
  rota?: string;
  /** false = ainda não existe a tela: não aparece para ninguém. */
  pronta: boolean;
  /**
   * Só funciona com esta outra ligada: ligar esta liga a outra junto, desligar
   * a outra desliga esta, e o agente não sugere esta antes daquela.
   */
  depende_de?: IdHabilidade;
  /** Já existia antes das habilidades: fica ligada no modo de segurança. */
  legada?: boolean;
};

export const HABILIDADES: readonly Habilidade[] = [
  {
    id: "fiado",
    nome: "Fiados",
    nomeComArtigo: "os Fiados",
    tituloDesligada: "Os Fiados estão desligados",
    frase: "Mostra quem comprou fiado, quanto cada pessoa deve e ajuda a cobrar.",
    quandoAjuda:
      "A pessoa vende fiado (pra pagar depois), fala de cliente que deve, de caderninho, ou pergunta quem está devendo.",
    ondeAparece: "na aba Fiados",
    aba: { href: "/fiados", rotulo: "Fiados" },
    pronta: true,
    legada: true,
  },
  {
    id: "extrato_completo",
    nome: "Extrato completo",
    nomeComArtigo: "o Extrato completo",
    tituloDesligada: "O Extrato completo está desligado",
    frase: "Mostra tudo o que entrou e saiu, dia por dia, com busca e filtros.",
    quandoAjuda:
      "A pessoa quer ver a lista de movimentações de dias passados, procurar uma venda antiga ou conferir o mês inteiro.",
    ondeAparece: "no Resumo, em “Ver todas as movimentações”",
    // Sem aba própria: com 5 abas, "Conversa" não cabe em 320px. Abre pelo
    // Resumo (que fica marcado na barra) e pelos links do agente.
    aba: null,
    rota: "/extrato",
    pronta: true,
    legada: true,
  },
  {
    id: "produtos",
    nome: "Produtos e preços",
    nomeComArtigo: "os Produtos e preços",
    tituloDesligada: "Produtos e preços está desligado",
    frase: "O produto nasce da venda e o preço fica guardado para a próxima.",
    quandoAjuda:
      "A pessoa repete o mesmo produto e preço, pergunta quanto custa algo ou quer não ter que dizer o preço toda vez.",
    ondeAparece: "na aba Produtos",
    aba: { href: "/produtos", rotulo: "Produtos" },
    pronta: true,
  },
  {
    id: "estoque",
    nome: "Estoque",
    nomeComArtigo: "o Estoque",
    tituloDesligada: "O Estoque está desligado",
    frase: "Conta as peças: baixa quando vende, soma quando chega e avisa o que está acabando.",
    quandoAjuda: "A pessoa fala de reposição, de mercadoria que chegou ou acabou, ou pergunta quantas peças tem.",
    ondeAparece: "na aba Produtos",
    aba: null,
    pronta: true,
    depende_de: "produtos",
  },
  {
    id: "contas",
    nome: "Contas do mês",
    nomeComArtigo: "as Contas do mês",
    tituloDesligada: "As Contas do mês estão desligadas",
    frase: "Lembra das contas que vencem todo mês, como aluguel e luz, e anota quando você paga.",
    quandoAjuda:
      "A pessoa paga a mesma conta todo mês (aluguel, luz, internet), anota o mesmo gasto em meses diferentes ou pergunta o que vence.",
    ondeAparece: "em Mais > Contas do mês, e os lembretes aparecem na Conversa",
    // Sem aba própria: a barra já tem 5 itens em 320px. Abre pelo menu Mais e pelos lembretes.
    aba: null,
    rota: "/contas",
    pronta: true,
  },
  {
    id: "mei",
    nome: "MEI em dia",
    nomeComArtigo: "o MEI em dia",
    tituloDesligada: "O MEI em dia está desligado",
    frase: "Mostra quanto falta para o limite do MEI e lembra do DAS todo mês.",
    quandoAjuda: "A pessoa fala de MEI, DAS, CNPJ, imposto do MEI ou do limite de faturamento.",
    ondeAparece: "no Resumo (limite do MEI) e na Conversa (lembrete do DAS)",
    // Sem rota própria de propósito: "Meu MEI" (ver e apagar o CNPJ) abre mesmo com a função desligada.
    aba: null,
    pronta: true,
  },
];

/**
 * Ordem FIXA das abas: uma aba ligada sempre entra no mesmo lugar e nunca
 * troca de posição. "Mais" é sempre a última.
 */
export const ORDEM_DAS_ABAS: readonly string[] = ["/conversa", "/resumo", "/fiados", "/produtos", "/ferramentas"];

const PORTA = new Map(HABILIDADES.map((h) => [h.id, h]));

export function habilidade(id: IdHabilidade): Habilidade {
  const h = PORTA.get(id);
  if (!h) throw new Error(`Habilidade desconhecida: ${id}`);
  return h;
}

/** As que a pessoa pode ver, ligar e desligar. */
export const habilidadesProntas = (): Habilidade[] => HABILIDADES.filter((h) => h.pronta);

/** As que só funcionam com `id` ligada. */
export const dependentesDe = (id: IdHabilidade): Habilidade[] => habilidadesProntas().filter((h) => h.depende_de === id);

/** "precisa de Produtos e preços", ou null. */
export const precisaDe = (id: IdHabilidade): string | null => {
  const base = habilidade(id).depende_de;
  return base ? `precisa de ${habilidade(base).nome}` : null;
};

export function ehIdHabilidade(v: unknown): v is IdHabilidade {
  return typeof v === "string" && PORTA.has(v as IdHabilidade);
}

export function ehHabilidadePronta(v: unknown): v is IdHabilidade {
  return ehIdHabilidade(v) && habilidade(v).pronta;
}

/** Habilidade dona de uma rota (ex.: "/fiados" → fiado), ou null para rotas do núcleo. */
export function habilidadeDaRota(pathname: string): Habilidade | null {
  const dela = (href: string | undefined) => Boolean(href) && (pathname === href || pathname.startsWith(`${href}/`));
  return HABILIDADES.find((h) => dela(h.aba?.href) || dela(h.rota)) ?? null;
}
