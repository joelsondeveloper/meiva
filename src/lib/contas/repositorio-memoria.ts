import type { RepositorioLancamentos } from "@/lib/lancamentos/tipos";
import { ErroContas, type Conta, type Lembrete, type Pagamento, type RepositorioContas } from "./tipos";

/**
 * Contas em memória (testes e modo demonstração), com as mesmas regras do
 * banco: pagar é tudo ou nada e idempotente por competência; encerrar só marca.
 */
export function criarRepositorioContasMemoria(
  lancamentos: RepositorioLancamentos,
  { agora = () => new Date() }: { agora?: () => Date } = {},
): RepositorioContas & { contas: Conta[]; pagamentosGravados: Omit<Pagamento, "anulado">[]; lembretesGravados: Lembrete[] } {
  const contas: Conta[] = [];
  const pagamentosGravados: Omit<Pagamento, "anulado">[] = [];
  const lembretesGravados: Lembrete[] = [];
  let seq = 0;
  const novoId = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, "0")}`;
  const iso = () => agora().toISOString();
  const aberto = (l: Lembrete) => l.estado === "aberta" && Date.parse(l.expira_em) > agora().getTime();

  return {
    contas,
    pagamentosGravados,
    lembretesGravados,

    async listar(incluirEncerradas = false) {
      return contas.filter((c) => incluirEncerradas || c.ativa).map((c) => ({ ...c }));
    },

    async criar(nova) {
      if (nova.tipo === "das" && contas.some((c) => c.tipo === "das" && c.ativa)) throw new ErroContas("Já existe um DAS ativo.");
      const c: Conta = { ...nova, id: novoId(), ativa: true, criada_em: iso(), encerrada_em: null };
      contas.push(c);
      return { ...c };
    },

    async atualizar(id, campos) {
      const c = contas.find((x) => x.id === id && x.ativa);
      if (!c) return null;
      Object.assign(c, campos);
      return { ...c };
    },

    async encerrar(id) {
      const c = contas.find((x) => x.id === id && x.ativa);
      if (!c) return null;
      c.ativa = false;
      c.encerrada_em = iso();
      return { ...c };
    },

    async pagamentos(desde) {
      const lista: Pagamento[] = [];
      for (const p of pagamentosGravados.filter((x) => x.competencia >= desde)) {
        const l = await lancamentos.buscarPorId(p.lancamento_id);
        lista.push({ ...p, anulado: !l || l.anulado_em !== null });
      }
      return lista;
    },

    async pagar(contaId, competencia, valor, forma, data) {
      const conta = contas.find((c) => c.id === contaId);
      if (!conta) throw new ErroContas("conta não encontrada");
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(competencia)) throw new ErroContas("competência inválida");
      if (!Number.isInteger(valor) || valor <= 0) throw new ErroContas("valor inválido");
      const existente = pagamentosGravados.find((p) => p.conta_id === contaId && p.competencia === competencia);
      if (existente) {
        const l = await lancamentos.buscarPorId(existente.lancamento_id);
        if (l && !l.anulado_em) return { jaPago: true, lancamento: l, pagamento: { ...existente } };
      }
      const [lancamento] = await lancamentos.inserir([
        { tipo: "saida", natureza: "despesa", valor_centavos: valor, descricao: conta.nome, forma_pagamento: forma, pessoa: null, data },
      ]);
      if (existente) {
        Object.assign(existente, { lancamento_id: lancamento.id, valor_centavos: valor, pago_em: iso() });
        return { jaPago: false, lancamento, pagamento: { ...existente } };
      }
      const pagamento = { id: novoId(), conta_id: contaId, competencia, lancamento_id: lancamento.id, valor_centavos: valor, pago_em: iso() };
      pagamentosGravados.push(pagamento);
      return { jaPago: false, lancamento, pagamento: { ...pagamento } };
    },

    async lembretesDesde(desdeISO) {
      return lembretesGravados.filter((l) => l.criada_em >= desdeISO).map((l) => ({ ...l }));
    },

    async lembretesAbertos() {
      return lembretesGravados.filter(aberto).map((l) => ({ ...l }));
    },

    async criarLembrete(chave, dados, expiraEm) {
      const l: Lembrete = { id: novoId(), chave, dados, estado: "aberta", desfecho: null, criada_em: iso(), expira_em: expiraEm };
      lembretesGravados.push(l);
      return { ...l };
    },

    async lembrete(id) {
      const l = lembretesGravados.find((x) => x.id === id);
      return l ? { ...l } : null;
    },

    async fecharLembrete(id, desfecho) {
      const l = lembretesGravados.find((x) => x.id === id);
      if (!l || !aberto(l)) return false;
      l.estado = "resolvida";
      l.desfecho = desfecho;
      return true;
    },

    async concluirLembrete(id, desfecho) {
      const l = lembretesGravados.find((x) => x.id === id);
      if (l) l.desfecho = desfecho;
    },

    async reabrirLembrete(id) {
      const l = lembretesGravados.find((x) => x.id === id);
      if (l) {
        l.estado = "aberta";
        l.desfecho = null;
      }
    },
  };
}
