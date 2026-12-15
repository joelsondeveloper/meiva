import { hojeBR } from "@/lib/datas";
import { formatarCentavos } from "@/lib/formatacao";
import type { AtividadeTipo } from "@/lib/mei/cnae";
import { dasDoTipo, PGMEI, type ParametrosMei } from "@/lib/mei/parametros";
import { segundosAteMeiaNoiteBR } from "@/lib/rate-limit";
import { diaPorExtenso, diasEntre, mesDe, nomeDoMes, somarMeses, vencimentoNoMes } from "./datas";
import {
  ErroContas,
  type Conta,
  type DadosLembrete,
  type FormaConta,
  type Lembrete,
  type Pagamento,
  type RepositorioContas,
  type ResultadoPagar,
} from "./tipos";

/**
 * Contas do mês de UMA pessoa: o que vence, o que está atrasado, pagar,
 * cadastrar, mudar e encerrar. Usado pela tela /contas, pelos lembretes no
 * chat e pelas ferramentas do agente. Nunca lança saída sem a pessoa pedir
 * (toque em "Paguei" ou "paguei o aluguel" na conversa).
 *
 * Regras:
 *   * dia 29 a 31 em mês curto = último dia do mês;
 *   * conta comum: a competência é o mês do vencimento;
 *   * DAS: a competência é o mês anterior ao vencimento (o DAS de novembro
 *     vence em dezembro), e o valor e o dia vêm de parametros_mei do ANO DA
 *     COMPETÊNCIA, nunca da conta. Sem parâmetros do ano: sem número;
 *   * lembrete só a partir do dia em que a conta foi cadastrada (não cobra
 *     meses anteriores).
 */

export type EstadoOcorrencia = "paga" | "atrasada" | "hoje" | "amanha" | "proxima";

export type Ocorrencia = {
  conta: Conta;
  competencia: string;
  /** YYYY-MM-DD */
  vence: string;
  /** null = valor muda, ou DAS sem parâmetros do ano / sem tipo de atividade. */
  valor: number | null;
  estado: EstadoOcorrencia;
  pagamento: Pagamento | null;
  /** DAS sem parâmetros do ano da competência: não mostrar número. */
  semParametros: boolean;
};

/** De onde o DAS tira o valor: parâmetros do ano e o tipo de atividade da pessoa. */
export type FonteDas = {
  parametros(ano: number): Promise<ParametrosMei | null>;
  atividade(): Promise<AtividadeTipo | null>;
};

export type ResultadoPagarConta =
  | ({ ok: true; competencia: string; conta: Conta } & ResultadoPagar)
  | { ok: false; motivo: "precisa_valor" | "precisa_forma" | "sem_parametros" | "ja_pago" | "nada_a_pagar"; conta: Conta; competencia: string | null };

export const NOME_DAS = "DAS do MEI";
/** Quantos meses para trás o app olha procurando conta atrasada. */
export const MESES_ATRASO = 2;

/** Para achar "a luz" em "Conta de luz". */
export function normalizarNomeConta(nome: string): string {
  return nome
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\b(a|o|as|os|de|da|do|das|dos|conta|minha|meu)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function contaCasa(conta: Pick<Conta, "nome" | "tipo">, busca: string): boolean {
  const q = normalizarNomeConta(busca);
  const n = normalizarNomeConta(conta.nome);
  if (conta.tipo === "das" && /\b(das|mei|imposto|guia)\b/.test(q)) return true;
  return q.length > 0 && (n === q || n.includes(q) || q.includes(n));
}

/** Início do dia de Brasília (00:00 BRT = 03:00 UTC). */
export const inicioDoDiaBR = (dia: string) => `${dia}T03:00:00.000Z`;

export type ServicoContas = ReturnType<typeof criarServicoContas>;

export function criarServicoContas(
  repo: RepositorioContas,
  fonte: FonteDas,
  { agora = () => new Date() }: { agora?: () => Date } = {},
) {
  const hoje = () => hojeBR(agora());

  async function valoresDoDas() {
    const cache = new Map<number, ParametrosMei | null>();
    const atividade = await fonte.atividade().catch(() => null);
    return {
      async parametros(ano: number) {
        if (!cache.has(ano)) cache.set(ano, await fonte.parametros(ano).catch(() => null));
        return cache.get(ano) ?? null;
      },
      atividade,
    };
  }

  /** Ocorrências de cada conta ativa do mês `dia` - MESES_ATRASO até o mês seguinte. */
  async function ocorrencias(dia: string = hoje(), { desdeCriacao = true } = {}): Promise<Ocorrencia[]> {
    const contas = await repo.listar();
    if (contas.length === 0) return [];
    const mes = mesDe(dia);
    const desde = somarMeses(mes, -MESES_ATRASO - 1);
    const pagamentos = await repo.pagamentos(desde);
    const das = contas.some((c) => c.tipo === "das") ? await valoresDoDas() : null;
    const amanha = somarDia(dia, 1);
    const lista: Ocorrencia[] = [];

    for (const conta of contas) {
      const criada = hojeBR(new Date(conta.criada_em));
      for (let i = -MESES_ATRASO; i <= 1; i++) {
        const mesDoVencimento = somarMeses(mes, i);
        const competencia = conta.tipo === "das" ? somarMeses(mesDoVencimento, -1) : mesDoVencimento;
        const p = conta.tipo === "das" ? await das!.parametros(Number(competencia.slice(0, 4))) : null;
        const diaVence = conta.tipo === "das" && p ? p.das_dia_vencimento : conta.dia_vencimento;
        const vence = vencimentoNoMes(mesDoVencimento, diaVence);
        if (desdeCriacao && vence < criada) continue;
        const pagamento = pagamentos.find((x) => x.conta_id === conta.id && x.competencia === competencia && !x.anulado) ?? null;
        const valorDaConta =
          conta.tipo === "das" ? (p && das!.atividade ? dasDoTipo(p, das!.atividade) : null) : conta.valor_centavos;
        const estado: EstadoOcorrencia = pagamento
          ? "paga"
          : vence < dia
            ? "atrasada"
            : vence === dia
              ? "hoje"
              : vence === amanha
                ? "amanha"
                : "proxima";
        lista.push({
          conta,
          competencia,
          vence,
          valor: pagamento ? pagamento.valor_centavos : valorDaConta,
          estado,
          pagamento,
          semParametros: conta.tipo === "das" && !p,
        });
      }
    }
    return lista.sort((a, b) => a.vence.localeCompare(b.vence) || a.conta.nome.localeCompare(b.conta.nome));
  }

  async function achar(busca: string): Promise<Conta[]> {
    return (await repo.listar()).filter((c) => contaCasa(c, busca));
  }

  /** Qual competência "paguei o aluguel" paga: a mais antiga em aberto até este mês. */
  async function competenciaParaPagar(conta: Conta, dia: string): Promise<{ oc: Ocorrencia | null; jaPaga: boolean }> {
    const todas = (await ocorrencias(dia, { desdeCriacao: false })).filter((o) => o.conta.id === conta.id);
    const criada = hojeBR(new Date(conta.criada_em));
    const mes = mesDe(dia);
    const candidatas = todas.filter((o) => mesDe(o.vence) <= mes && (o.vence >= criada || mesDe(o.vence) === mes));
    const aberta = candidatas.find((o) => o.estado !== "paga");
    if (aberta) return { oc: aberta, jaPaga: false };
    if (candidatas.some((o) => mesDe(o.vence) === mes && o.estado === "paga")) return { oc: null, jaPaga: true };
    return { oc: todas.find((o) => o.estado !== "paga" && mesDe(o.vence) > mes) ?? null, jaPaga: false };
  }

  async function pagar(
    conta: Conta,
    opcoes: { competencia?: string; valor?: number | null; forma?: FormaConta | null; data?: string } = {},
  ): Promise<ResultadoPagarConta> {
    const dia = opcoes.data ?? hoje();
    let oc: Ocorrencia | null;
    if (opcoes.competencia) {
      const todas = (await ocorrencias(dia, { desdeCriacao: false })).filter((o) => o.conta.id === conta.id);
      oc = todas.find((o) => o.competencia === opcoes.competencia) ?? null;
      if (!oc) {
        // Competência fora da janela: paga do mesmo jeito, com o valor dito ou o da conta.
        oc = {
          conta,
          competencia: opcoes.competencia,
          vence: dia,
          valor: conta.tipo === "das" ? null : conta.valor_centavos,
          estado: "atrasada",
          pagamento: null,
          semParametros: conta.tipo === "das",
        };
      }
    } else {
      const r = await competenciaParaPagar(conta, dia);
      if (r.jaPaga) return { ok: false, motivo: "ja_pago", conta, competencia: mesDe(dia) };
      oc = r.oc;
    }
    if (!oc) return { ok: false, motivo: "nada_a_pagar", conta, competencia: null };
    if (oc.estado === "paga" && oc.pagamento) return { ok: false, motivo: "ja_pago", conta, competencia: oc.competencia };

    const valor = opcoes.valor ?? oc.valor;
    if (!valor) {
      return { ok: false, motivo: oc.semParametros ? "sem_parametros" : "precisa_valor", conta, competencia: oc.competencia };
    }
    const forma = opcoes.forma ?? conta.forma_pagamento;
    if (opcoes.forma === undefined && !forma) return { ok: false, motivo: "precisa_forma", conta, competencia: oc.competencia };
    const r = await repo.pagar(conta.id, oc.competencia, valor, forma ?? null, dia);
    return { ok: true, competencia: oc.competencia, conta, ...r };
  }

  /** Lembrete: o texto, montado no servidor a partir do banco. */
  function textoDoLembrete(o: Ocorrencia): string {
    if (o.conta.tipo === "das") {
      const qual = `O DAS de ${nomeDoMes(o.competencia)}`;
      if (o.semParametros || o.valor === null) {
        return `${qual} vence em ${nomeDoMes(mesDe(o.vence))}. Confira o valor e o dia no Portal do Empreendedor.`;
      }
      const valor = formatarCentavos(o.valor);
      return o.estado === "atrasada"
        ? `${qual}, ${valor}, venceu ${diaPorExtenso(o.vence)}. Já pagou?`
        : `${qual}, ${valor}, vence ${o.estado === "hoje" ? "hoje" : o.estado === "amanha" ? "amanhã" : diaPorExtenso(o.vence)}.`;
    }
    const nome = o.conta.nome.charAt(0).toLowerCase() + o.conta.nome.slice(1);
    const valor = o.valor !== null ? `, ${formatarCentavos(o.valor)}` : "";
    if (o.estado === "atrasada") return `${o.conta.nome}${valor} venceu ${diaPorExtenso(o.vence)}. Já pagou?`;
    return `${o.estado === "hoje" ? "Hoje" : "Amanhã"} vence ${nome}${valor}. Já pagou?`;
  }

  return {
    listar: (incluirEncerradas = false) => repo.listar(incluirEncerradas),
    ocorrencias,
    achar,
    pagar,
    textoDoLembrete,

    async cadastrar(nova: { nome: string; valor: number | null; dia: number; forma: FormaConta | null }): Promise<Conta> {
      const nome = nova.nome.trim().replace(/\s+/g, " ");
      if (!nome) throw new ErroContas("Falta o nome da conta.");
      if (!Number.isInteger(nova.dia) || nova.dia < 1 || nova.dia > 31) throw new ErroContas("O dia precisa ser de 1 a 31.");
      if (nova.valor !== null && (!Number.isInteger(nova.valor) || nova.valor <= 0)) throw new ErroContas("Valor inválido.");
      const iguais = (await repo.listar()).filter((c) => normalizarNomeConta(c.nome) === normalizarNomeConta(nome));
      if (iguais.length) throw new ErroContas(`Já existe a conta "${iguais[0].nome}".`);
      const pronto = nome.charAt(0).toUpperCase() + nome.slice(1);
      return repo.criar({ nome: pronto, valor_centavos: nova.valor, dia_vencimento: nova.dia, forma_pagamento: nova.forma, tipo: "conta" });
    },

    /** Daqui para a frente: os pagamentos já feitos ficam como estão. */
    async atualizar(conta: Conta, campos: { valor?: number | null; dia?: number; forma?: FormaConta | null }) {
      if (conta.tipo === "das" && campos.valor !== undefined) throw new ErroContas("O valor do DAS vem da tabela oficial do ano.");
      return repo.atualizar(conta.id, {
        ...(campos.valor !== undefined ? { valor_centavos: campos.valor } : {}),
        ...(campos.dia !== undefined ? { dia_vencimento: campos.dia } : {}),
        ...(campos.forma !== undefined ? { forma_pagamento: campos.forma } : {}),
      });
    },

    encerrar: (conta: Conta) => repo.encerrar(conta.id),

    /**
     * Ao ligar "MEI em dia": cria a conta "DAS do MEI" se não houver. O dia
     * vem dos parâmetros do ano; sem parâmetros, não cria (tenta de novo
     * depois, quando o ano for cadastrado).
     */
    async garantirDas(): Promise<Conta | null> {
      const existente = (await repo.listar()).find((c) => c.tipo === "das");
      if (existente) return existente;
      const p = await fonte.parametros(Number(hoje().slice(0, 4)));
      if (!p) return null;
      return repo.criar({ nome: NOME_DAS, valor_centavos: null, dia_vencimento: p.das_dia_vencimento, forma_pagamento: null, tipo: "das" });
    },

    // --- lembretes no chat ------------------------------------------------------

    /**
     * Ao abrir a Conversa: cria os lembretes de hoje (vence hoje, venceu e não
     * foi paga, ou vence amanhã) que ainda não foram criados HOJE, e devolve os
     * abertos. Um lembrete fechado ("Ainda não", ou a conversa seguiu) só volta
     * no dia seguinte. Só para os tipos ligados.
     */
    async prepararLembretes(tipos: ReadonlySet<Conta["tipo"]>): Promise<Lembrete[]> {
      if (tipos.size === 0) return [];
      const dia = hoje();
      const devidas = (await ocorrencias(dia)).filter(
        (o) => tipos.has(o.conta.tipo) && (o.estado === "atrasada" || o.estado === "hoje" || o.estado === "amanha"),
      );
      if (devidas.length) {
        const deHoje = new Set((await repo.lembretesDesde(inicioDoDiaBR(dia))).map((l) => l.chave));
        const expira = new Date(agora().getTime() + segundosAteMeiaNoiteBR(agora().getTime()) * 1000).toISOString();
        for (const o of devidas) {
          const chave = `conta-${o.conta.id}-${o.competencia}`;
          if (deHoje.has(chave)) continue;
          const dados: DadosLembrete = {
            texto: textoDoLembrete(o),
            contaId: o.conta.id,
            competencia: o.competencia,
            nome: o.conta.nome,
            tipo: o.conta.tipo,
            valor: o.valor,
            vence: o.vence,
            precisaForma: !o.conta.forma_pagamento,
            ...(o.conta.tipo === "das" ? { portal: PGMEI } : {}),
          };
          await repo.criarLembrete(chave, dados, expira);
        }
      }
      return (await repo.lembretesAbertos()).filter((l) => tipos.has(l.dados.tipo));
    },

    lembretesAbertos: () => repo.lembretesAbertos(),

    /**
     * Botões do lembrete. Fecha ANTES de agir (só a primeira resposta vale).
     * "paguei": paga a competência do lembrete (idempotente). "ainda_nao":
     * só fecha; volta amanhã se ainda estiver em aberto.
     */
    async responderLembrete(
      id: string,
      acao: "paguei" | "ainda_nao",
      opcoes: { valor?: number | null; forma?: FormaConta | null } = {},
      origem: "botao" | "conversa" = "botao",
    ): Promise<
      | { ok: true; desfecho: string; pago?: Extract<ResultadoPagarConta, { ok: true }> }
      | { ok: false; motivo: "nao_existe" | "fechado" | "precisa_valor" | "precisa_forma" | "sem_parametros"; desfecho: string }
    > {
      const l = await repo.lembrete(id);
      if (!l) return { ok: false, motivo: "nao_existe", desfecho: "Esse lembrete não existe mais." };
      if (acao === "paguei") {
        const valor = opcoes.valor ?? l.dados.valor;
        if (!valor) return { ok: false, motivo: l.dados.tipo === "das" ? "sem_parametros" : "precisa_valor", desfecho: "Qual foi o valor?" };
        if (l.dados.precisaForma && !opcoes.forma) return { ok: false, motivo: "precisa_forma", desfecho: "Como você pagou?" };
      }
      const conta = (await repo.listar(true)).find((c) => c.id === l.dados.contaId);
      if (!(await repo.fecharLembrete(id, acao === "paguei" ? "Pagando…" : "Ainda não"))) {
        const atual = await repo.lembrete(id);
        return { ok: false, motivo: "fechado", desfecho: atual?.desfecho ?? "Esse lembrete já foi respondido." };
      }
      const prefixo = origem === "conversa" ? "Respondido na conversa: " : "";
      if (acao === "ainda_nao") {
        const desfecho = `${prefixo}Tudo bem, eu lembro de novo amanhã.`;
        await repo.concluirLembrete(id, desfecho);
        return { ok: true, desfecho };
      }
      try {
        if (!conta) throw new ErroContas("A conta não existe mais.");
        const r = await pagar(conta, {
          competencia: l.dados.competencia,
          valor: opcoes.valor ?? l.dados.valor,
          forma: opcoes.forma ?? conta.forma_pagamento ?? null,
        });
        if (!r.ok) {
          const desfecho = r.motivo === "ja_pago" ? `${prefixo}Já estava pago.` : "Não consegui anotar.";
          await repo.concluirLembrete(id, desfecho);
          return { ok: true, desfecho };
        }
        const desfecho = r.jaPago
          ? `${prefixo}Já estava pago.`
          : `${prefixo}Anotei a saída de ${formatarCentavos(r.lancamento.valor_centavos)}.`;
        await repo.concluirLembrete(id, desfecho);
        return { ok: true, desfecho, pago: r };
      } catch (e) {
        await repo.reabrirLembrete(id);
        throw e;
      }
    },

    /**
     * Fim de cada mensagem do chat (como nas perguntas da 0009): o que estava
     * aberto antes dela é fechado. Pago pela conversa = "pago"; o resto volta
     * amanhã se continuar em aberto.
     */
    async encerrarDaConversa(antes: readonly Lembrete[], pagas: ReadonlySet<string>): Promise<{ id: string; desfecho: string }[]> {
      const fechadas: { id: string; desfecho: string }[] = [];
      for (const l of antes) {
        const chave = `${l.dados.contaId}:${l.dados.competencia}`;
        const desfecho = pagas.has(chave)
          ? "Respondido na conversa: pago."
          : "A conversa seguiu. Se ainda estiver em aberto, eu lembro amanhã.";
        try {
          if (await repo.fecharLembrete(l.id, desfecho)) fechadas.push({ id: l.id, desfecho });
        } catch (e) {
          console.error("[contas] lembrete não encerrado", e);
        }
      }
      return fechadas;
    },

    /** Para o agente: "Hoje vence o aluguel" etc. (o que está aberto na tela). */
    diasAte: (vence: string) => diasEntre(hoje(), vence),
  };
}

function somarDia(dia: string, n: number): string {
  const d = new Date(`${dia}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
