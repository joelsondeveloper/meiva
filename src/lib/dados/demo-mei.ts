import { readFileSync } from "node:fs";
import { join } from "node:path";
import { criarRepositorioContasMemoria } from "@/lib/contas/repositorio-memoria";
import { NOME_DAS } from "@/lib/contas/servico";
import { hojeBR } from "@/lib/datas";
import type { RepositorioLancamentos } from "@/lib/lancamentos/tipos";
import type { DadosConsulta } from "@/lib/mei/consulta";
import { lerParametrosDoBanco, type ParametrosMei } from "@/lib/mei/parametros";
import { criarRepositorioMeiMemoria, type RepositorioMei } from "@/lib/mei/repositorio";
import type { CenarioDemo } from "./modo-demo";

/**
 * MEI e contas do modo demonstração (só `next dev` com MEIVA_DADOS_DEMO).
 *
 * Os parâmetros legais NÃO são copiados aqui: são lidos da própria migração
 * 0013 (o mesmo INSERT que vai para o banco), para os screenshots mostrarem
 * exatamente o que a produção vai mostrar. Cenário "mei-sem-ano": nenhum ano
 * cadastrado (a tela sem número).
 */

const global = globalThis as typeof globalThis & {
  __meivaMeiDemo?: RepositorioMei;
  __meivaContasDemo?: Promise<ReturnType<typeof criarRepositorioContasMemoria>>;
};

/** CNPJ fictício (dígitos verificadores válidos, não existe na Receita). */
export const CNPJ_DEMO = "48273159000106";

/** Quanto do teto o cenário já "faturou" (para mostrar cada faixa). */
const PARTE_DO_TETO: Partial<Record<CenarioDemo, number>> = {
  mei: 0.47,
  "mei-das": 0.47,
  "mei-atencao": 0.86,
  "mei-passou": 1.07,
  "mei-muito": 1.31,
};

export const ehCenarioMei = (c: CenarioDemo) => c.startsWith("mei");

/** Lê os anos cadastrados no INSERT da migração 0013. */
export function parametrosDaMigracao(): ParametrosMei[] {
  const sql = readFileSync(join(process.cwd(), "supabase/migrations/0013_mei_contas.sql"), "utf8");
  const m = sql.match(/insert into public\.parametros_mei \(([\s\S]*?)\) values \(([\s\S]*?)\)\s*on conflict/);
  if (!m) return [];
  const colunas = m[1].split(",").map((c) => c.trim());
  const valores: string[] = [];
  // Valores separados por vírgula fora de aspas; textos com || são juntados.
  let atual = "";
  let aspas = false;
  for (const ch of m[2]) {
    if (ch === "'") aspas = !aspas;
    if (ch === "," && !aspas) {
      valores.push(atual.trim());
      atual = "";
    } else atual += ch;
  }
  valores.push(atual.trim());
  const linha: Record<string, unknown> = {};
  colunas.forEach((c, i) => {
    const v = valores[i] ?? "";
    const textos = [...v.matchAll(/'((?:[^']|'')*)'/g)].map((t) => t[1].replace(/''/g, "'"));
    linha[c] = textos.length ? textos.join("") : Number(v);
  });
  const p = lerParametrosDoBanco(linha);
  return p ? [p] : [];
}

export function meiDemo(cenario: CenarioDemo, lancamentos: RepositorioLancamentos): RepositorioMei {
  if (global.__meivaMeiDemo) return global.__meivaMeiDemo;
  const parametros = cenario === "mei-sem-ano" ? [] : parametrosDaMigracao();
  const base = criarRepositorioMeiMemoria(
    lancamentos,
    parametros,
    ehCenarioMei(cenario)
      ? {
          cnpj: CNPJ_DEMO,
          mei_optante: true,
          mei_desde: "2019-03-11",
          data_abertura: "2019-03-11",
          atividade_tipo: "comercio",
          cnpj_conferido_em: "2026-12-01T12:00:00.000Z",
        }
      : {},
  );
  const parte = PARTE_DO_TETO[cenario];
  const repo: RepositorioMei = {
    ...base,
    lerCampos: () => base.lerCampos(),
    salvarCampos: (c) => base.salvarCampos(c),
    parametros: (ano) => base.parametros(ano),
    // O que foi anotado na semana + o que "já tinha sido vendido" no ano.
    async faturamento(ano) {
      const anotado = await base.faturamento(ano);
      const p = parametros.find((x) => x.ano === ano);
      if (!parte || !p) return anotado;
      return Math.max(anotado, Math.round((p.teto_anual_centavos * parte) / 100) * 100);
    },
  };
  global.__meivaMeiDemo = repo;
  return repo;
}

/** Hoje do cenário: "mei-das" finge ser dia do vencimento do DAS, para o cartão aparecer. */
export function agoraDemo(cenario: CenarioDemo): () => Date {
  const dia = cenario === "mei-das" ? parametrosDaMigracao()[0]?.das_dia_vencimento : undefined;
  if (!dia) return () => new Date();
  const mes = hojeBR().slice(0, 7);
  return () => new Date(`${mes}-${String(dia).padStart(2, "0")}T15:00:00.000Z`);
}

export function contasDemo(cenario: CenarioDemo, lancamentos: RepositorioLancamentos) {
  global.__meivaContasDemo ??= montarContasDemo(cenario, lancamentos);
  return global.__meivaContasDemo;
}

async function montarContasDemo(cenario: CenarioDemo, lancamentos: RepositorioLancamentos) {
  const agora = agoraDemo(cenario);
  const repo = criarRepositorioContasMemoria(lancamentos, { agora });
  if (!ehCenarioMei(cenario)) return repo;
  const hoje = hojeBR(agora());
  const diaHoje = Number(hoje.slice(8, 10));
  const aluguel = await repo.criar({ nome: "Aluguel", valor_centavos: 80000, dia_vencimento: diaHoje, forma_pagamento: "pix", tipo: "conta" });
  const internet = await repo.criar({
    nome: "Internet",
    valor_centavos: 9990,
    dia_vencimento: Math.max(1, diaHoje - 4),
    forma_pagamento: null,
    tipo: "conta",
  });
  const luz = await repo.criar({ nome: "Luz", valor_centavos: null, dia_vencimento: Math.max(1, diaHoje - 6), forma_pagamento: "pix", tipo: "conta" });
  const p = cenario === "mei-sem-ano" ? undefined : parametrosDaMigracao()[0];
  if (p) {
    await repo.criar({ nome: NOME_DAS, valor_centavos: null, dia_vencimento: p.das_dia_vencimento, forma_pagamento: null, tipo: "das" });
  }
  // Contas "cadastradas" no começo do mês passado, com o mês passado em dia:
  // o que aparece em aberto é só deste mês (aluguel hoje, internet atrasada).
  const mes = hoje.slice(0, 7);
  const mesAntes = (m: string) => new Date(Date.parse(`${m}-15T12:00:00.000Z`) - 30 * 86_400_000).toISOString().slice(0, 7);
  const mesPassado = mesAntes(mes);
  const dia = (m: string, d: number) => `${m}-${String(Math.min(d, 28)).padStart(2, "0")}`;
  for (const c of repo.contas) c.criada_em = `${mesPassado}-01T12:00:00.000Z`;
  await repo.pagar(luz.id, mes, 18734, "pix", hoje);
  await repo.pagar(luz.id, mesPassado, 17210, "pix", dia(mesPassado, luz.dia_vencimento));
  await repo.pagar(aluguel.id, mesPassado, 80000, "pix", dia(mesPassado, diaHoje));
  await repo.pagar(internet.id, mesPassado, 9990, "pix", dia(mesPassado, internet.dia_vencimento));
  const das = repo.contas.find((c) => c.tipo === "das");
  // O DAS que venceu no mês passado (competência de dois meses atrás) já foi pago.
  if (das && p) await repo.pagar(das.id, mesAntes(mesPassado), p.das_comercio_centavos, "pix", dia(mesPassado, p.das_dia_vencimento));
  return repo;
}

/** Consulta fictícia (o modo demonstração não acessa a rede). */
export function consultaDemo(cnpj: string): DadosConsulta {
  return {
    cnpj,
    nomeEmpresarial: "CIDA DOCES LTDA (EXEMPLO)",
    atividadePrincipal: "Comércio varejista de doces, balas e bombons",
    dataAbertura: "2019-03-11",
    meiOptante: true,
    meiDesde: "2019-03-11",
    meiExcluido: false,
    situacao: "Ativa",
    atividadeTipo: "comercio",
    fonte: "brasilapi",
  };
}
