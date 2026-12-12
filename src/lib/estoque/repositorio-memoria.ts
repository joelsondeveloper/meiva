import type { RepositorioMemoria } from "@/lib/agente/repositorio-memoria";
import type { Lancamento } from "@/lib/interpreter/schema";
import type { LancamentoSalvo } from "@/lib/lancamentos/tipos";
import { hojeBR } from "@/lib/datas";
import { trocarNomeNaDescricao } from "./normalizacao";
import { aoAnular, aoChegar, aoContar, aoCorrigir, aoRestaurar, aoVender, aplicar, contadaNaCorrecao, juntarItens, podeAjustar, type Passo } from "./efeitos";
import {
  ErroEstoque,
  ErroNomeRepetido,
  type CamposPeca,
  type CamposProduto,
  type EfeitoPeca,
  type ItemEntrada,
  type ItemNovo,
  type ItemVenda,
  type Movimento,
  type Peca,
  type Pendencia,
  type PendenciaNova,
  type Produto,
  type RefPeca,
  type RepositorioEstoque,
  type UsoProduto,
  type VendaNova,
  PENDENCIA_SUBSTITUIDA,
  VALIDADE_PENDENCIA_MS,
} from "./tipos";

type Dono<T> = T & { user_id: string };
type ItemGuardado = Omit<ItemVenda, "produto_id" | "produto_nome" | "tamanho" | "cor">;

/** "Banco" em memória do estoque, compartilhado por várias contas (como o RLS). */
export class BancoEstoqueMemoria {
  produtos: Dono<Produto>[] = [];
  pecas: Dono<Peca>[] = [];
  itens: Dono<ItemGuardado>[] = [];
  movimentos: Dono<Movimento>[] = [];
  pendencias: Dono<Pendencia>[] = [];
  seq = 0;
}

type Garantia = { peca: Dono<Peca>; produto_criado: boolean; peca_criada: boolean };

const semDono = <T extends { user_id: string }>({ user_id: _u, ...resto }: T) => {
  void _u;
  return resto;
};

/** Mesmo contrato e mesmas regras das funções da migração 0008. Testes e demonstração. */
export class RepositorioEstoqueMemoria implements RepositorioEstoque {
  constructor(
    private readonly lancamentos: RepositorioMemoria,
    readonly banco: BancoEstoqueMemoria = new BancoEstoqueMemoria(),
    /** Relógio dos movimentos (a demonstração usa datas de verdade). */
    public agora: () => string = () => new Date(Date.UTC(2026, 0, 1, 0, 0, this.banco.seq)).toISOString(),
  ) {}

  /** Relógio da validade das pendências (os testes adiantam). */
  relogio: () => number = () => Date.now();

  private aberta(p: Pendencia) {
    return p.estado === "aberta" && Date.parse(p.expira_em) > this.relogio();
  }

  async criarPendencias(novas: readonly PendenciaNova[]) {
    return novas.map((n) => {
      for (const p of this.meus(this.banco.pendencias)) {
        if (p.chave === n.chave && p.estado === "aberta") Object.assign(p, { estado: "resolvida", desfecho: PENDENCIA_SUBSTITUIDA });
      }
      const nova: Dono<Pendencia> = {
        ...structuredClone(n),
        id: this.id(),
        estado: "aberta",
        desfecho: null,
        expira_em: new Date(this.relogio() + VALIDADE_PENDENCIA_MS).toISOString(),
        user_id: this.userId,
      };
      this.banco.pendencias.push(nova);
      return semDono(nova);
    });
  }

  async pendencia(id: string) {
    const p = this.meus(this.banco.pendencias).find((x) => x.id === id);
    return p ? semDono(p) : null;
  }

  async pendenciasAbertas() {
    return this.meus(this.banco.pendencias).filter((p) => this.aberta(p)).map(semDono);
  }

  async pendenciasDaVenda(lancamentoId: string) {
    return this.meus(this.banco.pendencias).filter((p) => p.lancamento_id === lancamentoId).map(semDono);
  }

  async fecharPendencia(id: string, desfecho: string) {
    const p = this.meus(this.banco.pendencias).find((x) => x.id === id);
    if (!p || !this.aberta(p)) return false;
    Object.assign(p, { estado: "resolvida", desfecho });
    return true;
  }

  async concluirPendencia(id: string, desfecho: string) {
    const p = this.meus(this.banco.pendencias).find((x) => x.id === id);
    if (p) p.desfecho = desfecho;
  }

  async reabrirPendencia(id: string) {
    const p = this.meus(this.banco.pendencias).find((x) => x.id === id);
    if (p) Object.assign(p, { estado: "aberta", desfecho: null });
  }

  async moverPendencias(de: string, para: string) {
    for (const p of this.meus(this.banco.pendencias)) if (p.lancamento_id === de) p.lancamento_id = para;
  }

  private get userId() {
    return this.lancamentos.userId;
  }

  private id() {
    return `00000000-0000-4000-9000-${String(++this.banco.seq).padStart(12, "0")}`;
  }

  private meus<T extends { user_id: string }>(lista: T[]): T[] {
    return lista.filter((x) => x.user_id === this.userId);
  }

  private produto(id: string) {
    return this.meus(this.banco.produtos).find((p) => p.id === id);
  }

  private peca(id: string) {
    return this.meus(this.banco.pecas).find((p) => p.id === id);
  }

  private garantir(ref: RefPeca): Garantia {
    if ("peca_id" in ref) {
      const peca = this.peca(ref.peca_id);
      if (!peca) throw new ErroEstoque("peça não encontrada");
      return { peca, produto_criado: false, peca_criada: false };
    }
    let produto: Dono<Produto> | undefined;
    let produto_criado = false;
    if ("produto_id" in ref) {
      produto = this.produto(ref.produto_id);
      if (!produto) throw new ErroEstoque("produto não encontrado");
    } else {
      produto = this.meus(this.banco.produtos).find((p) => p.nome_normalizado === ref.nome_normalizado && !p.arquivado_em);
      if (!produto) {
        produto = {
          id: this.id(),
          nome: ref.nome,
          nome_normalizado: ref.nome_normalizado,
          preco_centavos: ref.preco_produto_novo ?? null,
          custo_centavos: null,
          arquivado_em: null,
          criado_em: this.agora(),
          user_id: this.userId,
        };
        this.banco.produtos.push(produto);
        produto_criado = true;
      }
    }
    produto.preco_centavos ??= ref.preco_produto_novo ?? null;
    let peca = this.meus(this.banco.pecas).find(
      (p) => p.produto_id === produto.id && p.tamanho === ref.tamanho && p.cor === ref.cor,
    );
    const peca_criada = !peca;
    if (!peca) {
      peca = {
        id: this.id(),
        produto_id: produto.id,
        tamanho: ref.tamanho,
        cor: ref.cor,
        preco_centavos: null,
        contagem: null,
        estoque_minimo: null,
        conferir: false,
        user_id: this.userId,
      };
      this.banco.pecas.push(peca);
    }
    return { peca, produto_criado, peca_criada };
  }

  private mover(passo: Passo, lancamentoId: string | null) {
    const peca = this.peca(passo.peca_id)!;
    Object.assign(peca, aplicar(peca.contagem, peca.conferir, passo));
    this.banco.movimentos.push({
      id: this.id(),
      peca_id: passo.peca_id,
      tipo: passo.tipo,
      quantidade: passo.quantidade,
      contado: passo.contado,
      lancamento_id: lancamentoId,
      observacao: null,
      criado_em: this.agora(),
      user_id: this.userId,
    });
  }

  private efeito(g: Garantia, passo: Pick<Passo, "quantidade" | "contado">, antes: number | null, lancamentoId: string | null): EfeitoPeca {
    const produto = this.produto(g.peca.produto_id)!;
    return {
      peca_id: g.peca.id,
      produto_id: produto.id,
      produto_nome: produto.nome,
      tamanho: g.peca.tamanho,
      cor: g.peca.cor,
      preco_centavos: g.peca.preco_centavos ?? produto.preco_centavos,
      quantidade: passo.quantidade,
      contada: passo.contado,
      antes,
      contagem: g.peca.contagem,
      estoque_minimo: g.peca.estoque_minimo,
      produto_criado: g.produto_criado,
      peca_criada: g.peca_criada,
      lancamento_id: lancamentoId,
    };
  }

  private existente(pecaId: string): Garantia {
    return { peca: this.peca(pecaId)!, produto_criado: false, peca_criada: false };
  }

  private passoComEfeito(passo: Passo, lancamentoId: string | null, g = this.existente(passo.peca_id)): EfeitoPeca {
    const antes = g.peca.contagem;
    this.mover(passo, lancamentoId);
    return this.efeito(g, passo, antes, lancamentoId);
  }

  /** Uma linha por peça em cada venda: repetida, soma. */
  private gravarItem(lancamentoId: string, peca_id: string, item: ItemNovo, contada: boolean) {
    const ja = this.itensDo(lancamentoId).find((i) => i.peca_id === peca_id);
    if (ja) {
      Object.assign(ja, juntarItens(ja, { ...ja, quantidade: item.quantidade, preco_unit_centavos: item.preco_unit_centavos }));
      ja.contada ||= contada;
      return;
    }
    this.banco.itens.push({
      id: this.id(),
      lancamento_id: lancamentoId,
      peca_id,
      quantidade: item.quantidade,
      preco_unit_centavos: item.preco_unit_centavos,
      contada,
      user_id: this.userId,
    });
  }

  private vender(lancamentoId: string, item: ItemNovo, g = this.garantir(item)): EfeitoPeca {
    const passo = aoVender(g.peca.id, g.peca.contagem, item.quantidade);
    this.gravarItem(lancamentoId, g.peca.id, item, passo.contado);
    return this.passoComEfeito(passo, lancamentoId, g);
  }

  private itensDo(lancamentoId: string) {
    return this.meus(this.banco.itens).filter((i) => i.lancamento_id === lancamentoId);
  }

  /** Vendas válidas (não anuladas) com peças deste produto, com o lançamento. */
  private vendasValidasDe(produtoId: string): { lancamento: LancamentoSalvo; itens: ItemGuardado[] }[] {
    const pecas = new Set(this.meus(this.banco.pecas).filter((x) => x.produto_id === produtoId).map((x) => x.id));
    const porVenda = new Map<string, ItemGuardado[]>();
    for (const i of this.meus(this.banco.itens)) {
      if (pecas.has(i.peca_id)) porVenda.set(i.lancamento_id, [...(porVenda.get(i.lancamento_id) ?? []), i]);
    }
    return [...porVenda].flatMap(([id, itens]) => {
      const l = this.lancamentos.todos().find((x) => x.id === id);
      return l && !l.anulado_em ? [{ lancamento: l, itens }] : [];
    });
  }

  async listar() {
    const pecas = this.meus(this.banco.pecas);
    const mes = hojeBR().slice(0, 7);
    return this.meus(this.banco.produtos).map((p) => {
      const dele = pecas.filter((x) => x.produto_id === p.id).map(semDono);
      const contadas = dele.flatMap((x) => (x.contagem === null ? [] : [x.contagem]));
      // O mesmo total que estoque_produtos soma no banco.
      const total = contadas.length ? contadas.reduce((s, n) => s + n, 0) : null;
      // Idem: peças de vendas válidas deste mês (pela data da venda).
      const vendido_mes = this.vendasValidasDe(p.id)
        .filter(({ lancamento }) => lancamento.natureza === "venda" && lancamento.data.startsWith(mes))
        .reduce((s, { itens }) => s + itens.reduce((t, i) => t + i.quantidade, 0), 0);
      return { ...semDono(p), total, vendido_mes, pecas: dele };
    });
  }

  async itensDe(ids: readonly string[]): Promise<ItemVenda[]> {
    return this.meus(this.banco.itens)
      .filter((i) => ids.includes(i.lancamento_id))
      .map((i) => {
        const peca = this.peca(i.peca_id)!;
        const produto = this.produto(peca.produto_id)!;
        return { ...semDono(i), produto_id: produto.id, produto_nome: produto.nome, tamanho: peca.tamanho, cor: peca.cor };
      });
  }

  async movimentos(pecaIds: readonly string[], limite: number) {
    return this.meus(this.banco.movimentos)
      .filter((m) => pecaIds.includes(m.peca_id))
      .reverse()
      .slice(0, limite)
      .map(semDono);
  }

  async registrarVendas(vendas: readonly VendaNova[]) {
    const criados = await this.lancamentos.inserir(vendas.map((v) => v.lancamento));
    const efeitos = vendas.flatMap((v, i) => v.itens.map((item) => this.vender(criados[i].id, item)));
    return { criados, efeitos };
  }

  async vincularItens(lancamentoId: string, itens: readonly ItemNovo[]) {
    const l = await this.lancamentos.buscarPorId(lancamentoId);
    if (!l || l.anulado_em || l.natureza !== "venda") return null;
    // Peça que já estava na venda é ignorada: efeitos vazio = nada mudou.
    const ja = new Set(this.itensDo(lancamentoId).map((i) => i.peca_id));
    const efeitos = itens.flatMap((item) => {
      const g = this.garantir(item);
      return ja.has(g.peca.id) ? [] : [this.vender(lancamentoId, item, g)];
    });
    return { efeitos };
  }

  async anularVenda(id: string) {
    const lancamento = await this.lancamentos.anular(id);
    if (!lancamento) return null;
    return { lancamento, efeitos: aoAnular(this.itensDo(id)).map((p) => this.passoComEfeito(p, id)) };
  }

  async restaurarVenda(id: string) {
    const lancamento = await this.lancamentos.restaurar(id);
    if (!lancamento) return null;
    return { lancamento, efeitos: aoRestaurar(this.itensDo(id)).map((p) => this.passoComEfeito(p, id)) };
  }

  async substituirVenda(id: string, novo: Lancamento, itens: readonly ItemNovo[]) {
    const feito = await this.lancamentos.substituir(id, novo);
    if (!feito) return null;
    const antigos = this.itensDo(id);
    const garantias = new Map<string, Garantia>();
    for (const item of itens) {
      const g = this.garantir(item);
      garantias.set(g.peca.id, g);
      this.gravarItem(feito.criado.id, g.peca.id, item, contadaNaCorrecao(antigos, g.peca.id, g.peca.contagem));
    }
    const efeitos = aoCorrigir(antigos, this.itensDo(feito.criado.id)).map((p) => this.passoComEfeito(p, feito.criado.id, garantias.get(p.peca_id)));
    return { ...feito, efeitos };
  }

  async entrada(itens: readonly ItemEntrada[], tipo: "entrada" | "devolucao", despesa: Lancamento | null) {
    const [criada] = despesa ? await this.lancamentos.inserir([despesa]) : [];
    const efeitos = itens.map((item) => {
      const g = this.garantir(item);
      return this.passoComEfeito(aoChegar(g.peca.id, g.peca.contagem, item.quantidade, tipo), criada?.id ?? null, g);
    });
    return { despesa: criada ?? null, efeitos };
  }

  async contar(ref: RefPeca, contagem: number) {
    const g = this.garantir(ref);
    const antes = g.peca.contagem;
    const passo = aoContar(g.peca.id, antes, contagem);
    // Começar a contar: o movimento define a contagem (não há de onde somar).
    g.peca.contagem ??= 0;
    this.mover(passo, null);
    g.peca.conferir = false;
    return this.efeito(g, passo, antes, null);
  }

  async ajustar(pecaId: string, delta: number) {
    const peca = this.peca(pecaId);
    if (!peca || !podeAjustar(peca.contagem, delta)) return null;
    return this.passoComEfeito({ peca_id: pecaId, tipo: "ajuste", quantidade: delta, contado: true }, null);
  }

  async criarPeca(ref: RefPeca) {
    const g = this.garantir(ref);
    return this.efeito(g, { quantidade: 0, contado: false }, null, null);
  }

  async atualizarProduto(id: string, campos: CamposProduto) {
    const p = this.produto(id);
    if (!p) return null;
    const nome = campos.nome_normalizado ?? p.nome_normalizado;
    const ficaAtivo = campos.arquivado_em === undefined ? !p.arquivado_em : campos.arquivado_em === null;
    if (ficaAtivo && this.meus(this.banco.produtos).some((x) => x.id !== id && !x.arquivado_em && x.nome_normalizado === nome)) {
      throw new ErroNomeRepetido();
    }
    Object.assign(p, campos);
    return semDono(p);
  }

  async usoDoProduto(id: string): Promise<UsoProduto> {
    const vendas = this.vendasValidasDe(id);
    const pecas = new Set(this.meus(this.banco.pecas).filter((x) => x.produto_id === id).map((x) => x.id));
    const proprios = new Set(["contagem_inicial", "entrada", "ajuste", "devolucao"]);
    return {
      vendas_ativas: vendas.length,
      primeira_venda_em: vendas.map((v) => v.lancamento.created_at).sort()[0] ?? null,
      movimentos_proprios: this.meus(this.banco.movimentos).filter((m) => pecas.has(m.peca_id) && proprios.has(m.tipo)).length,
    };
  }

  /** Descrição das vendas válidas que usam o produto: o nome antigo vira o novo. */
  private async redescrever(produtoId: string, antigo: string, novo: string): Promise<number> {
    let n = 0;
    for (const { lancamento } of this.vendasValidasDe(produtoId)) {
      const descricao = trocarNomeNaDescricao(lancamento.descricao, antigo, novo);
      if (descricao !== lancamento.descricao && (await this.lancamentos.atualizar(lancamento.id, { descricao }))) n++;
    }
    return n;
  }

  async renomearProduto(id: string, nome: string, nomeNormalizado: string) {
    const p = this.produto(id);
    if (!p) return null;
    if (!p.arquivado_em && this.meus(this.banco.produtos).some((x) => x.id !== id && !x.arquivado_em && x.nome_normalizado === nomeNormalizado)) {
      throw new ErroNomeRepetido();
    }
    const antigo = p.nome;
    Object.assign(p, { nome, nome_normalizado: nomeNormalizado });
    return { produto: semDono(p), descricoes: await this.redescrever(id, antigo, nome) };
  }

  async juntarProdutos(deId: string, paraId: string) {
    const de = this.produto(deId);
    const para = this.produto(paraId);
    if (!de || !para || de.id === para.id || de.arquivado_em || para.arquivado_em) return null;

    const vendas = this.vendasValidasDe(deId).map((v) => v.lancamento.id);
    let pecasJuntadas = 0;
    for (const peca of this.meus(this.banco.pecas).filter((x) => x.produto_id === deId)) {
      const alvo = this.meus(this.banco.pecas).find((x) => x.produto_id === paraId && x.tamanho === peca.tamanho && x.cor === peca.cor);
      if (!alvo) {
        peca.produto_id = paraId;
        continue;
      }
      for (const item of this.meus(this.banco.itens).filter((i) => i.peca_id === peca.id)) {
        const existente = this.meus(this.banco.itens).find((i) => i.lancamento_id === item.lancamento_id && i.peca_id === alvo.id);
        if (existente) {
          Object.assign(existente, juntarItens(existente, item));
          existente.contada ||= item.contada;
          this.banco.itens = this.banco.itens.filter((i) => i !== item);
        } else {
          item.peca_id = alvo.id;
        }
      }
      for (const m of this.meus(this.banco.movimentos)) if (m.peca_id === peca.id) m.peca_id = alvo.id;
      // A contagem é a soma dos movimentos contados: some as duas (nenhuma contada = continua sem contar).
      alvo.contagem = alvo.contagem === null && peca.contagem === null ? null : (alvo.contagem ?? 0) + (peca.contagem ?? 0);
      alvo.conferir ||= peca.conferir;
      alvo.estoque_minimo ??= peca.estoque_minimo;
      alvo.preco_centavos ??= peca.preco_centavos;
      this.banco.pecas = this.banco.pecas.filter((x) => x !== peca);
      pecasJuntadas++;
    }
    para.preco_centavos ??= de.preco_centavos;
    para.custo_centavos ??= de.custo_centavos;
    de.arquivado_em = this.agora();
    for (const id of vendas) {
      const l = this.lancamentos.todos().find((x) => x.id === id);
      if (l) await this.lancamentos.atualizar(id, { descricao: trocarNomeNaDescricao(l.descricao, de.nome, para.nome) });
    }
    return { vendas: vendas.length, pecas: pecasJuntadas };
  }

  async atualizarPeca(id: string, campos: CamposPeca) {
    const p = this.peca(id);
    if (!p) return null;
    Object.assign(p, campos);
    return semDono(p);
  }
}
