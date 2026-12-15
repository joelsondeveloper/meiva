import { z } from "zod";
import { FORMAS_CONTA, type Conta, type FormaConta } from "@/lib/contas/tipos";
import { NOME_DAS, type Ocorrencia, type ServicoContas } from "@/lib/contas/servico";
import { diaPorExtenso, nomeDoMes } from "@/lib/contas/datas";
import { formatarCentavos } from "@/lib/formatacao";
import { cnpjValido, somenteDigitos } from "@/lib/mei/cnpj";
import { ATIVIDADES, rotuloDaAtividade } from "@/lib/mei/cnae";
import { paraTela, resumoParaIA, textoDoMotivo } from "@/lib/mei/consulta";
import { PGMEI, PORTAL_EMPREENDEDOR, TEXTO_SEM_PARAMETROS, dataCurta } from "@/lib/mei/parametros";
import { consultarCnpjDoServidor } from "@/lib/mei/rota";
import type { ServicoMei } from "@/lib/mei/servico";
import { textoDaFaixa } from "@/lib/mei/teto";
import { LINK_CONTAS, LINK_MEU_MEI, type Cartao } from "@/lib/habilidades/cartao";
import { ErroFerramenta } from "./erro-ferramenta";
import type { ContextoFerramentas, ExecucaoFerramenta } from "./ferramentas";

/**
 * Ferramentas de "MEI em dia" (CNPJ, teto e DAS) e "Contas do mês".
 *
 * PRINCÍPIO: nenhum valor legal sai daqui escrito no código. Tudo vem dos
 * parâmetros do ano (banco). Sem parâmetros, a ferramenta devolve
 * `sem_parametros` e a instrução de não dizer número (o agente ainda confere a
 * resposta final: ver agente.ts).
 *
 * O CNPJ consultado NÃO vai para o modelo: ele recebe só o resumo derivado
 * (é MEI?, tipo de atividade, ano de abertura). Os dados da empresa vão
 * direto para a tela, no cartão "É você?".
 */

const sem = (resultado: unknown): ExecucaoFerramenta => ({ resultado, efeitos: {} });

function servicos(ctx: ContextoFerramentas): { mei: ServicoMei; contas: ServicoContas } {
  if (!ctx.mei || !ctx.contas) throw new ErroFerramenta("Esta função não está disponível agora.");
  return { mei: ctx.mei, contas: ctx.contas };
}

const INSTRUCAO_SEM_PARAMETROS = `Não diga NENHUM valor em reais nem porcentagem. Responda só: "${TEXTO_SEM_PARAMETROS}" e mande o link ${PORTAL_EMPREENDEDOR}.`;

// --- CNPJ ---------------------------------------------------------------------

export const InformarCnpjArgs = z.object({ cnpj: z.string().trim().min(11).max(30) });

export async function informarCnpj(args: z.infer<typeof InformarCnpjArgs>, ctx: ContextoFerramentas): Promise<ExecucaoFerramenta> {
  servicos(ctx);
  const cnpj = somenteDigitos(args.cnpj);
  if (!cnpjValido(cnpj)) return sem({ erro: textoDoMotivo("invalido"), instrucao: "Peça para conferir os 14 números." });
  const r = await consultarCnpjDoServidor(cnpj);
  if (!r.ok) return sem({ erro: textoDoMotivo(r.motivo), instrucao: `Diga exatamente: "${textoDoMotivo(r.motivo)}"` });
  const d = r.dados;
  return {
    resultado: {
      ...resumoParaIA(d),
      instrucao:
        "A tela mostra os dados da empresa para a pessoa conferir, com os botões Sim e Não. NÃO repita nome, atividade nem datas. Diga só: \"Achei. Confira na tela e toque em Sim se for você.\" Nada foi guardado ainda.",
    },
    efeitos: { cnpj: paraTela(d) },
  };
}

export const InformarAtividadeArgs = z.object({ tipo: z.enum(["comercio", "servicos", "comercio_servicos"]) });

export async function informarAtividade(
  args: z.infer<typeof InformarAtividadeArgs>,
  ctx: ContextoFerramentas,
): Promise<ExecucaoFerramenta> {
  const { mei } = servicos(ctx);
  await mei.definirAtividade(args.tipo);
  return sem({ ok: true, tipo_atividade: args.tipo, rotulo: rotuloDaAtividade(args.tipo) });
}

// --- teto e DAS ---------------------------------------------------------------

export async function consultarMei(_args: unknown, ctx: ContextoFerramentas): Promise<ExecucaoFerramenta> {
  const { mei } = servicos(ctx);
  const s = await mei.situacao(ctx.hoje);
  if (s.naoEhMei) {
    return sem({
      nao_eh_mei: true,
      instrucao:
        "Pelo cadastro público, o CNPJ informado não está como MEI agora. Diga isso com cuidado, sem números de teto ou DAS de MEI, e sugira conferir com um contador ou no Portal do Empreendedor.",
    });
  }
  if (!s.parametros) {
    return {
      resultado: { sem_parametros: true, instrucao: INSTRUCAO_SEM_PARAMETROS },
      efeitos: { semParametros: true, cartao: { tipo: "link", href: PORTAL_EMPREENDEDOR, rotulo: "Abrir o Portal do Empreendedor" } },
    };
  }
  const p = s.parametros;
  const base = {
    ano: s.ano,
    fonte: p.fonte_url,
    valores_conferidos_em: dataCurta(p.conferido_em),
    tem_cnpj: s.campos.cnpj !== null,
    tipo_atividade: s.campos.atividade_tipo,
  };
  const das =
    s.das !== null
      ? { das_centavos: s.das, das_texto: formatarCentavos(s.das), das_dia: p.das_dia_vencimento, pagar_em: PGMEI }
      : {
          das_centavos: null,
          instrucao_das: `Para saber o DAS, pergunte: "Você vende produtos, serviços ou os dois?" (${ATIVIDADES.map((a) => a.rotulo).join(", ")}) e use informar_atividade.`,
        };
  if (!s.teto) return sem({ ...base, ...das, teto: null, motivo: "CNPJ aberto depois deste ano." });
  const t = s.teto;
  return sem({
    ...base,
    ...das,
    teto: {
      faturamento_centavos: t.faturamento,
      limite_centavos: t.limite,
      falta_centavos: t.falta,
      percentual: t.percentual,
      faixa: t.faixa,
      frase_da_faixa: textoDaFaixa(t),
      proporcional: t.proporcional,
      meses: t.meses,
    },
    instrucao:
      "Use SÓ estes números. Diga que é uma estimativa pelo que a pessoa anotou e que o valor exato da guia está no PGMEI (link). Em 'passou' ou 'passou_muito', recomende conversar com um contador. Nunca diga que o app emite ou paga a guia.",
  });
}

// --- contas -------------------------------------------------------------------

const Nome = z.string().trim().min(1).max(60);
const Valor = z.number().int().positive().max(100_000_000);
const Forma = z.enum(FORMAS_CONTA);

/** Contas do mês não dependem do serviço do MEI (só o DAS, que vem pronto). */
function contasLigadas(ctx: ContextoFerramentas): { contas: ServicoContas } {
  if (!ctx.contas) throw new ErroFerramenta("Esta função não está disponível agora.");
  return { contas: ctx.contas };
}

async function acharUma(contas: ServicoContas, busca: string): Promise<Conta> {
  const achadas = await contas.achar(busca);
  if (achadas.length === 0) {
    const todas = await contas.listar();
    throw new ErroFerramenta(`Não achei a conta "${busca}".`, { contas_cadastradas: todas.map((c) => c.nome) });
  }
  if (achadas.length > 1) throw new ErroFerramenta(`Mais de uma conta casa com "${busca}". Pergunte qual.`, { candidatas: achadas.map((c) => c.nome) });
  return achadas[0];
}

const frase = (nome: string, valor: number | null, dia: number) =>
  `${nome.charAt(0).toLowerCase()}${nome.slice(1)}, ${valor ? formatarCentavos(valor) : "valor muda todo mês"}, todo dia ${dia}`;

export const CadastrarContaArgs = z.object({
  nome: Nome,
  /** null = valor muda todo mês (luz, água): pergunta na hora de pagar. */
  valor_centavos: Valor.nullable(),
  dia: z.number().int().min(1).max(31),
  forma_pagamento: Forma.nullable().optional(),
  /** true só depois que a pessoa disse sim a "Vou anotar: ... Certo?". */
  confirmado: z.boolean(),
});

export async function cadastrarConta(
  args: z.infer<typeof CadastrarContaArgs>,
  ctx: ContextoFerramentas,
): Promise<ExecucaoFerramenta> {
  const { contas } = contasLigadas(ctx);
  if (/^(das|das do mei)$/i.test(args.nome.trim())) {
    return sem({ erro: "O DAS é criado sozinho ao ligar MEI em dia.", instrucao: "Ofereça ligar MEI em dia (ligar_habilidade 'mei')." });
  }
  if (!args.confirmado) {
    const extra = args.dia > 28 ? ` Nos meses mais curtos, lembro no último dia.` : "";
    return sem({ pergunta: `Vou anotar: ${frase(args.nome, args.valor_centavos, args.dia)}. Certo?${extra}`, instrucao: "Faça a pergunta e espere o sim. Nada foi guardado." });
  }
  const conta = await contas.cadastrar({
    nome: args.nome,
    valor: args.valor_centavos,
    dia: args.dia,
    forma: args.forma_pagamento ?? null,
  });
  const h = ctx.habilidades;
  const ligou = h ? !(await h.servico.ligada("contas")) : false;
  if (h && ligou) await h.servico.ligar("contas", "pedido");
  return {
    resultado: {
      ok: true,
      conta: { nome: conta.nome, valor_centavos: conta.valor_centavos, dia: conta.dia_vencimento },
      instrucao: `Diga: "Anotei: ${frase(conta.nome, conta.valor_centavos, conta.dia_vencimento)}. Eu lembro aqui na conversa quando estiver perto." ${ligou ? "Diga também que as contas ficam em Mais > Contas do mês." : ""}`,
    },
    efeitos: { habilidadesMudaram: ligou },
  };
}

export const PagarContaArgs = z.object({
  conta: Nome,
  /** Obrigatório para conta de valor variável ou quando a pessoa disse outro valor. */
  valor_centavos: Valor.optional(),
  forma_pagamento: Forma.optional(),
  /** YYYY-MM: só quando a pessoa disse de qual mês ("paguei o aluguel de novembro"). */
  competencia: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional(),
});

export async function pagarConta(args: z.infer<typeof PagarContaArgs>, ctx: ContextoFerramentas): Promise<ExecucaoFerramenta> {
  const { contas } = contasLigadas(ctx);
  const conta = await acharUma(contas, args.conta);
  const r = await contas.pagar(conta, {
    competencia: args.competencia,
    valor: args.valor_centavos,
    forma: args.forma_pagamento,
    data: ctx.hoje,
  });
  if (!r.ok) {
    switch (r.motivo) {
      case "ja_pago":
        return sem({ ja_pago: true, competencia: r.competencia, instrucao: `Diga que ${conta.nome.toLowerCase()} deste mês já estava anotado como pago. Nada novo foi anotado.` });
      case "nada_a_pagar":
        return sem({ erro: "Não há nada em aberto dessa conta." });
      case "precisa_valor":
        return sem({ erro: "Falta o valor.", instrucao: `Pergunte: "Quanto deu ${conta.nome.toLowerCase()} este mês?" Nada foi anotado.` });
      case "precisa_forma":
        return sem({ erro: "Falta a forma.", instrucao: "Pergunte: \"Pagou no Pix, dinheiro ou cartão?\" Nada foi anotado." });
      case "sem_parametros":
        return {
          resultado: { erro: "Sem os valores oficiais do ano.", instrucao: `Peça o valor que a pessoa pagou. ${INSTRUCAO_SEM_PARAMETROS}` },
          efeitos: { semParametros: true },
        };
    }
  }
  const nomeMes = nomeDoMes(r.competencia);
  return {
    resultado: {
      ok: true,
      ja_pago: r.jaPago,
      conta: conta.nome,
      competencia: r.competencia,
      valor_centavos: r.lancamento.valor_centavos,
      lancamento_id: r.lancamento.id,
      instrucao: r.jaPago
        ? "Já estava pago: nada novo foi anotado."
        : `Confirme curto: "Anotei: ${conta.nome} de ${nomeMes}, ${formatarCentavos(r.lancamento.valor_centavos)}, como saída." Não repita os botões.`,
    },
    efeitos: {
      ...(r.jaPago ? {} : { criados: [r.lancamento] }),
      contasPagas: [`${conta.id}:${r.competencia}`],
    },
  };
}

export const ConsultarContasArgs = z.object({
  quais: z.enum(["semana", "atrasadas", "mes", "todas"]),
});

function ocorrenciaParaIA(o: Ocorrencia) {
  return {
    conta: o.conta.nome,
    competencia: o.competencia,
    vence: diaPorExtenso(o.vence),
    vence_em: o.vence,
    valor_centavos: o.valor,
    valor_texto: o.valor !== null ? formatarCentavos(o.valor) : o.semParametros ? null : "valor muda todo mês",
    estado: o.estado,
    ...(o.semParametros ? { sem_parametros: true } : {}),
  };
}

export async function consultarContas(args: z.infer<typeof ConsultarContasArgs>, ctx: ContextoFerramentas): Promise<ExecucaoFerramenta> {
  const { contas } = contasLigadas(ctx);
  const lista = await contas.ocorrencias(ctx.hoje);
  if (lista.length === 0 && (await contas.listar()).length === 0) {
    return sem({ nenhuma_conta: true, instrucao: "Diga que ainda não há contas anotadas e que é só falar, por exemplo: \"aluguel de 800 todo dia 5\"." });
  }
  const semana = new Date(`${ctx.hoje}T12:00:00Z`);
  semana.setUTCDate(semana.getUTCDate() + 7);
  const ate = semana.toISOString().slice(0, 10);
  const mes = ctx.hoje.slice(0, 7);
  const filtradas = lista.filter((o) => {
    if (args.quais === "atrasadas") return o.estado === "atrasada";
    if (args.quais === "semana") return o.estado !== "paga" && o.vence >= ctx.hoje && o.vence <= ate;
    if (args.quais === "mes") return o.vence.startsWith(mes) || o.estado === "atrasada";
    return true;
  });
  const semParametros = filtradas.some((o) => o.semParametros);
  return {
    resultado: {
      quais: args.quais,
      contas: filtradas.map(ocorrenciaParaIA),
      ...(semParametros ? { instrucao: `Para o DAS sem valor: ${INSTRUCAO_SEM_PARAMETROS}` } : {}),
    },
    efeitos: semParametros ? { semParametros: true } : {},
  };
}

export const AtualizarContaArgs = z.object({
  conta: Nome,
  valor_centavos: Valor.nullable().optional(),
  dia: z.number().int().min(1).max(31).optional(),
  forma_pagamento: Forma.nullable().optional(),
  confirmado: z.boolean(),
});

export async function atualizarConta(args: z.infer<typeof AtualizarContaArgs>, ctx: ContextoFerramentas): Promise<ExecucaoFerramenta> {
  const { contas } = contasLigadas(ctx);
  const conta = await acharUma(contas, args.conta);
  if (conta.tipo === "das" && args.valor_centavos !== undefined) {
    return sem({ erro: "O valor do DAS vem da tabela oficial do ano e não muda aqui.", instrucao: `Diga isso e mande conferir no PGMEI: ${PGMEI}` });
  }
  if (args.valor_centavos === undefined && args.dia === undefined && args.forma_pagamento === undefined) {
    return sem({ erro: "Diga o que muda: valor, dia ou forma." });
  }
  const partes = [
    args.valor_centavos !== undefined ? (args.valor_centavos ? `valor ${formatarCentavos(args.valor_centavos)}` : "valor muda todo mês") : null,
    args.dia !== undefined ? `todo dia ${args.dia}` : null,
    args.forma_pagamento !== undefined ? (args.forma_pagamento ? `pago no ${args.forma_pagamento}` : "sem forma fixa") : null,
  ].filter(Boolean);
  if (!args.confirmado) {
    return sem({ pergunta: `${conta.nome}: ${partes.join(", ")} daqui para a frente. Certo?`, instrucao: "Faça a pergunta e espere o sim. Nada mudou ainda." });
  }
  await contas.atualizar(conta, {
    valor: args.valor_centavos,
    dia: args.dia,
    forma: args.forma_pagamento as FormaConta | null | undefined,
  });
  return sem({ ok: true, instrucao: `Diga: "Pronto: ${conta.nome.toLowerCase()} agora é ${partes.join(", ")}. O que já foi pago fica como estava."` });
}

export const EncerrarContaArgs = z.object({ conta: Nome, confirmado: z.boolean() });

export async function encerrarConta(args: z.infer<typeof EncerrarContaArgs>, ctx: ContextoFerramentas): Promise<ExecucaoFerramenta> {
  const { contas } = contasLigadas(ctx);
  const conta = await acharUma(contas, args.conta);
  if (conta.tipo === "das") {
    return sem({ erro: "O DAS sai junto com MEI em dia.", instrucao: "Se a pessoa não quer mais o lembrete do DAS, ofereça desligar MEI em dia (desligar_habilidade 'mei')." });
  }
  if (!args.confirmado) {
    return sem({ pergunta: `Parar de lembrar de ${conta.nome.toLowerCase()}? O que já foi pago continua no caixa.`, instrucao: "Faça a pergunta e espere o sim." });
  }
  await contas.encerrar(conta);
  return sem({ ok: true, instrucao: `Diga: "Pronto, não lembro mais de ${conta.nome.toLowerCase()}."` });
}

/**
 * Para o registrar_lancamentos: uma despesa com o mesmo nome em outro mês já
 * anotada? Devolve a dica "Quer que eu lembre todo mês?" (só sugere, nunca cria).
 */
export async function dicaDeContaRepetida(
  ctx: ContextoFerramentas,
  despesas: { descricao: string; valor_centavos: number; data: string }[],
): Promise<string | null> {
  if (!ctx.contas || despesas.length === 0) return null;
  const contas = await ctx.contas.listar().catch(() => []);
  const conhecidas = new Set(contas.map((c) => c.nome.toLowerCase()));
  const norm = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();
  for (const d of despesas) {
    const nome = norm(d.descricao);
    if (nome.length < 3 || conhecidas.has(nome) || nome.includes(norm(NOME_DAS))) continue;
    const mes = d.data.slice(0, 7);
    const inicio = new Date(`${mes}-01T12:00:00Z`);
    inicio.setUTCMonth(inicio.getUTCMonth() - 3);
    const anteriores = await ctx.repo
      .listar({ de: inicio.toISOString().slice(0, 10), ate: `${mes}-01` })
      .catch(() => []);
    const repetida = anteriores.some(
      (l) => l.natureza === "despesa" && !l.anulado_em && norm(l.descricao) === nome && l.data.slice(0, 7) !== mes,
    );
    if (repetida) {
      return `"${d.descricao}" também foi anotada em outro mês. Depois de confirmar o registro, pergunte: "Quer que eu lembre todo mês?" Se a pessoa disser sim, pergunte o dia e use cadastrar_conta.`;
    }
  }
  return null;
}


// --- Caminho para a tela certa ------------------------------------------------

const DE_CONTAS = new Set(["cadastrar_conta", "pagar_conta", "consultar_contas", "atualizar_conta", "encerrar_conta"]);
const DE_MEI = new Set(["consultar_mei", "informar_atividade"]);

/** Deu certo e não é só uma pergunta de confirmação ("Vou anotar: ... Certo?"). */
function concluida(resultado: unknown): boolean {
  if (!resultado || typeof resultado !== "object") return false;
  const r = resultado as Record<string, unknown>;
  return !("erro" in r) && !("pergunta" in r) && r.sem_parametros !== true;
}

/**
 * Resposta que mexeu em contas, DAS ou limite ganha um botão para a tela
 * certa (as telas não têm aba própria). Contas vencem MEI: o DAS mora lá.
 * Só quando nenhuma ferramenta pôs outro cartão.
 */
export function cartaoDaTela(chamadas: readonly { nome: string; resultado: unknown }[]): Cartao | null {
  const ok = chamadas.filter((c) => concluida(c.resultado));
  if (ok.some((c) => DE_CONTAS.has(c.nome))) return { tipo: "link", href: LINK_CONTAS, rotulo: "Abrir Contas do mês" };
  if (ok.some((c) => DE_MEI.has(c.nome))) return { tipo: "link", href: LINK_MEU_MEI, rotulo: "Meu MEI" };
  return null;
}
