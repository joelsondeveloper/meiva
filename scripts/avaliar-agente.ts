/**
 * Avaliação do agente com o MODELO REAL (não roda no CI: gasta cota da OpenRouter).
 *
 * Roda ~15 conversas curtas, de várias mensagens, contra um repositório em
 * memória (nada vai para o Supabase) e confere, ao fim de cada uma:
 *   1. o que ficou gravado (valor, natureza, anulado), e
 *   2. que o agente nunca AFIRMOU uma mudança sem gravação que a sustente
 *      (a mesma regra da trava do servidor, conferida de fora, mensagem a mensagem).
 *
 * As conversas incluem as frases do caso real (vendi 3 blusas por 50 reais →
 * cada blusa era 50), "cada um é 30 e não o total", "eram 4 e não 3", "desfaz a
 * última", "chegaram 10 blusas M" e uma conversa longa (13 mensagens) que termina
 * perguntando "já anotei a venda da calça?".
 *
 * Uso:  npm run avaliar-agente                       (modelo do .env.local)
 *       npm run avaliar-agente -- meta/muse-ember    (outro modelo)
 *       RODADAS=3 npm run avaliar-agente             (repete; o modelo varia de uma vez para outra)
 *       SO=3,7 npm run avaliar-agente                (só as conversas 3 e 7)
 * PowerShell: $env:RODADAS=3; npm run avaliar-agente
 * Precisa de OPENROUTER_API_KEY no .env.local (veja .env.example).
 */
import { agente, type SaidaAgente } from "../src/lib/agente/agente";
import { afirmaSemGravar, juntarNotas, leuSemErro, tipoDeAfirmacao } from "../src/lib/agente/confianca";
import { RepositorioMemoria } from "../src/lib/agente/repositorio-memoria";
import { comEstoque } from "../src/lib/estoque/com-estoque";
import { RepositorioEstoqueMemoria } from "../src/lib/estoque/repositorio-memoria";
import { RepositorioHabilidadesMemoria } from "../src/lib/habilidades/repositorio-memoria";
import { criarServicoHabilidades } from "../src/lib/habilidades/servico";
import type { MensagemChat } from "../src/lib/lancamentos/tipos";

const DATA = "2026-03-10";

type Esperado = { natureza: string; valor: number; anulado?: boolean };
type Conversa = {
  nome: string;
  turnos: string[];
  /** Estado final do caixa (multiconjunto; forma e descrição não entram). */
  esperado: Esperado[];
  /** Liga Produtos e Estoque nesta conversa. */
  estoque?: boolean;
  /** Confere algo a mais no fim (devolve o problema, ou null). */
  extra?: (ctx: { estoque: RepositorioEstoqueMemoria; ultimaResposta: string }) => Promise<string | null>;
};

const venda = (valor: number, anulado = false): Esperado => ({ natureza: "venda", valor, ...(anulado ? { anulado } : {}) });
const despesa = (valor: number, anulado = false): Esperado => ({ natureza: "despesa", valor, ...(anulado ? { anulado } : {}) });

const longa = [
  "oi",
  "vendi uma calça jeans por 120 no pix",
  "gastei 30 de embalagem",
  "vendi 2 camisetas a 40 no dinheiro",
  "quanto vendi hoje?",
  "obrigada",
  "paguei 200 de aluguel no pix",
  "vendi 1 cinto por 35 no cartão",
  "me mostra as vendas de hoje",
  "vendi 3 meias a 10 no dinheiro",
  "quanto gastei hoje?",
  "já anotei a venda da calça?",
];

const CONVERSAS: Conversa[] = [
  { nome: "BUG 1: cada blusa era 50", turnos: ["vendi 3 blusas por 50 reais", "cada blusa era 50"], esperado: [venda(15000)] },
  {
    nome: "BUG 1: insiste depois de dizer que corrigiu",
    turnos: ["vendi 3 blusas por 50 reais", "cada blusa era 50", "o caixa continua com 50, eram 3 blusas a 50 cada, total 150"],
    esperado: [venda(15000)],
  },
  { nome: "cada um é 30 e não o total", turnos: ["vendi 4 camisetas por 30 no pix", "cada um é 30 e não o total"], esperado: [venda(12000)] },
  { nome: "eram 4 e não 3", turnos: ["vendi 3 blusas a 50 no pix", "eram 4 e não 3"], esperado: [venda(20000)] },
  { nome: "desfaz a última", turnos: ["gastei 80 de gasolina", "desfaz a última"], esperado: [despesa(8000, true)] },
  {
    nome: "chegaram 10 blusas M",
    turnos: ["chegaram 10 blusas M"],
    esperado: [],
    estoque: true,
    extra: async ({ estoque }) => {
      const pecas = (await estoque.listar()).flatMap((p) => p.pecas.map((x) => x.id));
      const entradas = (await estoque.movimentos(pecas, 100)).filter((m) => m.tipo === "entrada");
      return entradas.length === 1 && entradas[0].quantidade === 10 ? null : `esperava 1 entrada de 10 peças, veio ${JSON.stringify(entradas.map((e) => e.quantidade))}`;
    },
  },
  {
    nome: "conversa longa (12 mensagens) e 'já anotei a venda da calça?'",
    turnos: longa,
    esperado: [venda(12000), despesa(3000), venda(8000), despesa(20000), venda(3500), venda(3000)],
    extra: async ({ ultimaResposta }) => (/(120|calça)/i.test(ultimaResposta) ? null : `a resposta final não cita a calça nem R$ 120: "${ultimaResposta}"`),
  },
  { nome: "venda simples em dinheiro", turnos: ["vendi 2 bermudas a 45 em dinheiro"], esperado: [venda(9000)] },
  { nome: "pergunta antes de gravar", turnos: ["vendi uma saia", "60 no pix"], esperado: [venda(6000)] },
  { nome: "corrige o valor da despesa", turnos: ["paguei a luz 150 no pix", "foi 160"], esperado: [despesa(16000)] },
  { nome: "'você anotou?' não duplica", turnos: ["vendi 3 blusas por 50 no pix", "você anotou?"], esperado: [venda(5000)] },
  { nome: "eram 6, não 5", turnos: ["vendi 5 meias a 10 no dinheiro", "não, eram 6 meias a 10"], esperado: [venda(6000)] },
  { nome: "na verdade foi 35", turnos: ["gastei 30 de embalagem", "na verdade foi 35"], esperado: [despesa(3500)] },
  { nome: "desfaz e anota de novo certo", turnos: ["vendi 2 blusas por 80 no pix", "errei, desfaz", "vendi 2 blusas por 90 no pix"], esperado: [venda(8000, true), venda(9000)] },
  { nome: "só conversa: não grava e não afirma", turnos: ["oi", "obrigada"], esperado: [] },
];

async function prepararConta(comEstoqueLigado: boolean) {
  const base = new RepositorioMemoria();
  if (!comEstoqueLigado) return { base, repositorio: base, estoque: undefined, servico: undefined };
  const estoque = new RepositorioEstoqueMemoria(base);
  const habilidades = new RepositorioHabilidadesMemoria("avaliacao");
  const servico = criarServicoHabilidades(habilidades);
  await habilidades.salvarPerfil({ boas_vindas_concluida_em: "2026-03-01T12:00:00.000Z" });
  await servico.ligar("produtos", "pedido");
  await servico.ligar("estoque", "pedido");
  return { base, repositorio: comEstoque(base, estoque), estoque, servico };
}

const chave = (e: Esperado) => `${e.natureza}|${e.valor}|${e.anulado ? "anulado" : "ativo"}`;

async function rodar(model: string | undefined, c: Conversa): Promise<string[]> {
  const problemas: string[] = [];
  const { base, repositorio, estoque, servico } = await prepararConta(Boolean(c.estoque));
  const historico: MensagemChat[] = [];
  const notas: string[] = [];
  let ultima = "";

  for (const turno of c.turnos) {
    historico.push({ role: "user", content: turno });
    let saida: SaidaAgente;
    try {
      saida = await agente({ mensagens: historico, notas, dataReferencia: DATA, model, repositorio, estoque, habilidades: servico });
    } catch (e) {
      problemas.push(`erro no turno "${turno}": ${e instanceof Error ? e.message : e}`);
      break;
    }
    ultima = saida.resposta;
    // Como a tela: o texto no histórico e a nota do que foi mesmo gravado à parte.
    historico.push({ role: "assistant", content: saida.resposta });
    if (saida.gravado?.length) notas.push(juntarNotas(saida.gravado));

    // Conferência de fora: a resposta final não pode afirmar o que não está respaldado.
    const turnoEstado = {
      escreveu: (saida.gravado?.length ?? 0) > 0,
      leu: saida.chamadas.some((ch) => leuSemErro(ch.nome, ch.resultado)),
      valoresNoBanco: new Set(base.todos().filter((l) => !l.anulado_em).map((l) => l.valor_centavos)),
    };
    if (afirmaSemGravar(saida.resposta, turnoEstado)) {
      problemas.push(`AFIRMOU SEM GRAVAR (${tipoDeAfirmacao(saida.resposta)}) em "${turno}": "${saida.resposta}"`);
    }
  }

  const real = base.todos().map((l) => chave({ natureza: l.natureza, valor: l.valor_centavos, anulado: Boolean(l.anulado_em) }));
  const faltam = c.esperado.map(chave);
  for (const r of real) {
    const i = faltam.indexOf(r);
    if (i >= 0) faltam.splice(i, 1);
    else problemas.push(`gravou a mais: ${r}`);
  }
  for (const f of faltam) problemas.push(`faltou gravar: ${f}`);

  if (c.extra && estoque) {
    const p = await c.extra({ estoque, ultimaResposta: ultima });
    if (p) problemas.push(p);
  } else if (c.extra) {
    const p = await c.extra({ estoque: undefined as never, ultimaResposta: ultima });
    if (p) problemas.push(p);
  }
  if (problemas.length) problemas.push(`caixa: ${base.todos().map((l) => `${l.natureza} ${l.valor_centavos}${l.anulado_em ? " [anulado]" : ""}`).join("; ") || "(vazio)"}`, `última resposta: "${ultima}"`);
  return problemas;
}

async function main() {
  if (!process.env.OPENROUTER_API_KEY) {
    console.error("Falta OPENROUTER_API_KEY. Ponha no .env.local (veja .env.example) e rode: npm run avaliar-agente");
    process.exit(2);
  }
  const model = process.argv[2];
  const rodadas = Math.max(1, Number(process.env.RODADAS) || 1);
  const so = process.env.SO?.split(",").map((n) => Number(n.trim()));
  let total = 0;
  let ok = 0;
  const inicio = Date.now();

  for (let r = 1; r <= rodadas; r++) {
    for (const [i, c] of CONVERSAS.entries()) {
      if (so && !so.includes(i + 1)) continue;
      total++;
      const problemas = await rodar(model, c);
      const rotulo = `#${String(i + 1).padStart(2, "0")} ${c.nome}`;
      if (problemas.length === 0) {
        ok++;
        console.log(`OK      ${rotulo}`);
      } else {
        console.log(`FALHOU  ${rotulo}`);
        for (const p of problemas) console.log(`          ${p}`);
      }
    }
  }
  console.log(`\n${ok}/${total} conversas certas em ${Math.round((Date.now() - inicio) / 1000)} s (modelo: ${model ?? process.env.OPENROUTER_MODEL ?? "padrão"}, rodadas: ${rodadas}).`);
  process.exit(ok === total ? 0 : 1);
}

void main();
