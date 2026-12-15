import { PASSO_FINAL } from "./boas-vindas";
import type { ItemCartao } from "./cartao";
import { dependentesDe, habilidade, habilidadesProntas, precisaDe, type Aba, type IdHabilidade } from "./catalogo";
import {
  blocoDeEstado,
  comDesligada,
  comIgnoradas,
  comLigada,
  comRecusa,
  comResposta,
  comSugestao,
  normalizarLinha,
  podeSugerir,
} from "./regras";
import {
  linhaNova,
  PERFIL_NOVO,
  type LinhaHabilidade,
  type Origem,
  type Perfil,
  type RegistroSugestao,
  type RepositorioHabilidades,
} from "./tipos";

/**
 * Operações de habilidades de UMA pessoa, com as regras de regras.ts.
 * Usado pelas rotas (/api/habilidades, /api/sugestoes, /api/boas-vindas),
 * pelas páginas e pelas ferramentas do agente.
 *
 * Modo de segurança ("legado"): se as tabelas não puderem ser lidas (ex.:
 * migração 0005 ainda não aplicada), o app segue como antes: sem
 * boas-vindas, com as funções que já existiam antes ligadas e sem sugestões.
 * Nada é gravado nesse modo.
 */

export class ErroHabilidades extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ErroHabilidades";
  }
}

export type EstadoHabilidades = {
  perfil: Perfil;
  /** Uma linha para cada habilidade pronta (as que não existem no banco vêm zeradas). */
  linhas: Map<IdHabilidade, LinhaHabilidade>;
  pendentes: RegistroSugestao[];
  legado: boolean;
};

/** Como a tela vê cada habilidade. */
export type VisaoHabilidade = {
  id: IdHabilidade;
  nome: string;
  frase: string;
  ondeAparece: string;
  ligada: boolean;
  /** "precisa de Produtos e preços" (função que depende de outra). */
  precisa?: string;
  /** Nomes das ligadas que desligam junto com esta. */
  desligaJunto?: string[];
  /** Aba ligada que a pessoa ainda não abriu: selo "Novo". */
  novo: boolean;
  aba: Aba | null;
};

export type Visao = {
  perfil: Perfil;
  habilidades: VisaoHabilidade[];
  legado: boolean;
};

const PERFIL_LEGADO: Perfil = {
  ...PERFIL_NOVO,
  boas_vindas_concluida_em: "1970-01-01T00:00:00.000Z",
  boas_vindas_passo: PASSO_FINAL,
  sugestoes_ligadas: false,
  marcos: { escondido: true },
};

export type ServicoHabilidades = ReturnType<typeof criarServicoHabilidades>;

export function criarServicoHabilidades(
  repo: RepositorioHabilidades,
  {
    agora = () => new Date(),
    aoLigar,
  }: {
    agora?: () => Date;
    /**
     * Depois de ligar de verdade (não quando já estava ligada). Ex.: "MEI em
     * dia" cria a conta do DAS. Falha aqui não desfaz o ligar: vira log.
     */
    aoLigar?: (id: IdHabilidade) => Promise<void>;
  } = {},
) {
  const agoraISO = () => agora().toISOString();

  async function carregar(): Promise<EstadoHabilidades> {
    try {
      const [perfil, lista, pendentes] = await Promise.all([repo.lerPerfil(), repo.listar(), repo.pendentes()]);
      const porId = new Map(lista.map((l) => [l.habilidade, l]));
      const momento = agoraISO();
      const linhas = new Map(
        habilidadesProntas().map((h) => [h.id, normalizarLinha(porId.get(h.id) ?? linhaNova(h.id), momento)]),
      );
      // Sem a função de que depende, a dependente não vale como ligada.
      for (const h of habilidadesProntas()) {
        const linha = linhas.get(h.id)!;
        if (h.depende_de && linha.ligada && !linhas.get(h.depende_de)?.ligada) linhas.set(h.id, { ...linha, ligada: false });
      }
      return { perfil: perfil ? { ...PERFIL_NOVO, ...perfil, marcos: perfil.marcos ?? {} } : { ...PERFIL_NOVO }, linhas, pendentes, legado: false };
    } catch (e) {
      console.error("[habilidades] sem acesso às tabelas; seguindo no modo de segurança", e);
      const linhas = new Map(
        habilidadesProntas().map((h) => [
          h.id,
          { ...linhaNova(h.id), ligada: Boolean(h.legada), aba_aberta_em: "1970-01-01T00:00:00.000Z" },
        ]),
      );
      return { perfil: { ...PERFIL_LEGADO }, linhas, pendentes: [], legado: true };
    }
  }

  async function carregarParaGravar(): Promise<EstadoHabilidades> {
    const estado = await carregar();
    if (estado.legado) throw new ErroHabilidades("As funções extras ainda não estão disponíveis.");
    return estado;
  }

  function linhaDe(estado: EstadoHabilidades, id: IdHabilidade): LinhaHabilidade {
    if (!habilidade(id).pronta) throw new ErroHabilidades("Esta função ainda não existe.");
    const linha = estado.linhas.get(id);
    if (!linha) throw new ErroHabilidades("Esta função ainda não existe.");
    return linha;
  }

  /** Liga; a função de que esta depende liga junto (volta em `junto`). */
  async function ligar(id: IdHabilidade, origem: Origem): Promise<{ jaEstava: boolean; junto: IdHabilidade[] }> {
    const estado = await carregarParaGravar();
    const linha = linhaDe(estado, id);
    const base = habilidade(id).depende_de;
    const junto: IdHabilidade[] = [];
    if (base && !linhaDe(estado, base).ligada) {
      await ligar(base, origem);
      junto.push(base);
    }
    if (linha.ligada) return { jaEstava: true, junto };
    await repo.salvar(comLigada(linha, origem, agoraISO()));
    if (aoLigar) await aoLigar(id).catch((e) => console.error(`[habilidades] depois de ligar ${id}`, e));
    return { jaEstava: false, junto };
  }

  /** As dependentes ligadas agora (desligam junto). */
  const ligadasQueDependem = (estado: EstadoHabilidades, id: IdHabilidade) =>
    dependentesDe(id).filter((h) => estado.linhas.get(h.id)?.ligada);

  return {
    carregar,

    async visao(): Promise<Visao> {
      const { perfil, linhas, legado } = await carregar();
      return {
        perfil,
        legado,
        habilidades: habilidadesProntas().map((h) => {
          const l = linhas.get(h.id)!;
          const precisa = precisaDe(h.id);
          const desligaJunto = dependentesDe(h.id)
            .filter((d) => linhas.get(d.id)?.ligada)
            .map((d) => d.nome);
          return {
            ...(precisa ? { precisa } : {}),
            ...(desligaJunto.length ? { desligaJunto } : {}),
            id: h.id,
            nome: h.nome,
            frase: h.frase,
            ondeAparece: h.ondeAparece,
            ligada: l.ligada,
            novo: l.ligada && h.aba !== null && l.aba_aberta_em === null,
            aba: h.aba,
          };
        }),
      };
    },

    /** Habilidade ligada? (rotas de habilidade e o Resumo). */
    async ligada(id: IdHabilidade): Promise<boolean> {
      const { linhas } = await carregar();
      return linhas.get(id)?.ligada ?? false;
    },

    /** Bloco de estado e quem é a pessoa, para o prompt do agente (lido a cada mensagem). */
    async contextoParaAgente(): Promise<{ bloco: string; perfil: Perfil }> {
      const { perfil, linhas, pendentes } = await carregar();
      return { bloco: blocoDeEstado(perfil, linhas, agoraISO(), pendentes), perfil };
    },

    /** Itens do cartão "mostrar habilidades": todas as prontas e se estão ligadas. */
    async itensDoCartao(): Promise<ItemCartao[]> {
      const { linhas } = await carregar();
      return habilidadesProntas().map((h) => {
        const precisa = precisaDe(h.id);
        return { id: h.id, nome: h.nome, frase: h.frase, ligada: linhas.get(h.id)!.ligada, ...(precisa ? { precisa } : {}) };
      });
    },

    /** Pedido do agente para sugerir. Nunca liga: só registra e devolve o cartão. */
    async sugerir(id: IdHabilidade, motivo: string, jaSugeriuNestaResposta: boolean) {
      const estado = await carregarParaGravar();
      const linha = linhaDe(estado, id);
      const momento = agoraISO();
      const decisao = podeSugerir(estado.perfil, linha, momento, {
        motivo,
        jaSugeriuNestaResposta,
        pendentes: estado.pendentes,
        baseLigada: estado.linhas.get(habilidade(id).depende_de ?? id)?.ligada,
      });
      if (!decisao.ok) return decisao;
      await repo.salvar(comSugestao(linha, momento));
      const sugestao = await repo.registrarSugestao(id, momento);
      return { ok: true as const, sugestao };
    },

    /**
     * Resposta da pessoa a uma sugestão (botão do cartão, ou texto/voz pelo
     * agente). Aceitar liga com origem 'sugestao'; recusar conta uma recusa.
     * Se não houver sugestão registrada (ex.: a pessoa respondeu depois de
     * outra mensagem), ainda vale: o sim liga, o não conta como recusa.
     */
    async responder(id: IdHabilidade, aceitou: boolean) {
      const estado = await carregarParaGravar();
      const linha = linhaDe(estado, id);
      const momento = agoraISO();
      const ultima = await repo.ultimaSugestao(id);
      if (ultima && (ultima.resposta === null || ultima.resposta === "ignorou")) {
        await repo.responderSugestao(ultima.id, aceitou ? "aceitou" : "recusou", momento);
      }
      await repo.salvarPerfil({ ignoradas_seguidas: comResposta(estado.perfil).ignoradas_seguidas });
      if (aceitou) {
        const { junto } = await ligar(id, "sugestao");
        return { ligada: true, junto };
      }
      if (!linha.ligada) await repo.salvar(comRecusa(linha, momento));
      return { ligada: linha.ligada, junto: [] as IdHabilidade[] };
    },

    /** Pedido explícito, boas-vindas ou menu: liga em qualquer estado. */
    ligar,

    /** Desliga; as que dependem desta desligam junto (os dados ficam). */
    async desligar(id: IdHabilidade) {
      const estado = await carregarParaGravar();
      const linha = linhaDe(estado, id);
      const junto: IdHabilidade[] = [];
      for (const d of ligadasQueDependem(estado, id)) {
        await repo.salvar(comDesligada(linhaDe(estado, d.id)));
        junto.push(d.id);
      }
      if (!linha.ligada) return { jaEstava: true, junto };
      await repo.salvar(comDesligada(linha));
      return { jaEstava: false, junto };
    },

    /** Nomes das ligadas que desligariam junto com `id` (para a pergunta de confirmação). */
    async dependentesLigadas(id: IdHabilidade): Promise<string[]> {
      return ligadasQueDependem(await carregar(), id).map((h) => h.nome);
    },

    async definirSugestoes(ligadas: boolean) {
      await carregarParaGravar();
      // Religar também tira a pausa do dia: a pessoa pediu.
      await repo.salvarPerfil(
        ligadas
          ? { sugestoes_ligadas: true, sugestoes_pausadas_em: null, ignoradas_seguidas: 0 }
          : { sugestoes_ligadas: false },
      );
    },

    /**
     * Fim de cada mensagem: sugestões feitas ANTES desta mensagem e ainda sem
     * resposta foram ignoradas (a pessoa escreveu outra coisa). Duas seguidas
     * pausam as sugestões até o fim do dia. Devolve quantas foram marcadas.
     */
    async fecharIgnoradas(feitasAntesDe: string): Promise<number> {
      const estado = await carregar();
      if (estado.legado) return 0;
      const pendentes = await repo.pendentes();
      const ignoradas = pendentes.filter((s) => Date.parse(s.sugerida_em) < Date.parse(feitasAntesDe));
      if (ignoradas.length === 0) return 0;
      const momento = agoraISO();
      for (const s of ignoradas) await repo.responderSugestao(s.id, "ignorou", momento);
      const novo = comIgnoradas(estado.perfil, ignoradas.length, momento);
      await repo.salvarPerfil({
        ignoradas_seguidas: novo.ignoradas_seguidas,
        sugestoes_pausadas_em: novo.sugestoes_pausadas_em,
      });
      return ignoradas.length;
    },

    /** A pessoa abriu a aba: some o selo "Novo". */
    async marcarAbaAberta(id: IdHabilidade) {
      const estado = await carregarParaGravar();
      const linha = linhaDe(estado, id);
      if (linha.aba_aberta_em) return;
      await repo.salvar({ ...linha, aba_aberta_em: agoraISO() });
    },

    async salvarPerfil(campos: Partial<Perfil>) {
      await carregarParaGravar();
      await repo.salvarPerfil(campos);
    },
  };
}
