import type { Eco, Pergunta, RespostaEstoque } from "@/lib/estoque/textos";
import { ehLinkDoCartao, type Cartao } from "@/lib/habilidades/cartao";
import type { LancamentoSalvo, MensagemChat } from "@/lib/lancamentos/tipos";

/** Uma mensagem do chat (do usuário ou da MEIva). */
export type Mensagem =
  | { id: string; autor: "usuario"; texto: string }
  | {
      id: string;
      autor: "meiva";
      tipo: "resposta";
      /** Texto escrito pela IA. */
      texto: string;
      /** Lançamentos gravados nesta resposta (vazio numa pergunta ou consulta). */
      lancamentos: LancamentoSalvo[];
      /** Ids desfeitos pelo botão "Desfazer". */
      desfeitos: string[];
      /** Sugestão de função ou lista de funções embaixo do texto. */
      cartao?: Cartao;
      /** Ecos do comprovante e perguntas com botões, de produtos e estoque. */
      estoque?: RespostaEstoque;
    }
  /**
   * Nota de algo que a pessoa fez pela tela (anulou, restaurou, corrigiu).
   * Não aparece na conversa (o extrato e o aviso já mostram); vai no
   * histórico para a IA saber. "desfeito" é o nome antigo, mantido para
   * conversas já guardadas.
   */
  | { id: string; autor: "meiva"; tipo: "desfeito" | "nota"; texto: string }
  | { id: string; autor: "meiva"; tipo: "erro"; texto: string };

let contador = 0;

/** Id único para a key do React (randomUUID só existe em HTTPS/localhost). */
export function novoId(): string {
  contador++;
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${contador}`;
}

/**
 * Id (uuid v4) de UMA mensagem enviada ao agente. A tela reenvia o mesmo id se
 * tentar de novo a mesma mensagem; o servidor nunca grava duas vezes o mesmo id.
 * randomUUID só existe em HTTPS/localhost: fora disso, monta o uuid à mão.
 */
export function novaChave(): string {
  const c = globalThis.crypto;
  if (c?.randomUUID) return c.randomUUID();
  const b = c?.getRandomValues ? c.getRandomValues(new Uint8Array(16)) : Uint8Array.from({ length: 16 }, () => Math.floor(Math.random() * 256));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/*
 * Histórico da conversa guardado no sessionStorage da aba, para não perder a
 * conversa ao recarregar a página. Guarda só as últimas MAX_MENSAGENS.
 *
 * É um "store" externo para usar com useSyncExternalStore: no servidor (e na
 * hidratação) a conversa é vazia; no navegador, lida do sessionStorage. Todo
 * acesso ao storage fica em try/catch (modo privado, storage cheio ou
 * bloqueado): se falhar, a conversa só fica em memória.
 */

/** Tamanho do histórico guardado e enviado ao agente (o agente também usa só 10). */
export const MAX_MENSAGENS = 10;
/** Notas (o que foi gravado ou feito pela tela) guardadas e enviadas: não ocupam as vagas das mensagens. */
export const MAX_NOTAS = 8;
/** v2: formato do agente (texto da IA + lançamentos). O v1, do interpretador antigo, é ignorado. */
export const CHAVE_STORAGE = "meiva:conversa:v2";

const VAZIA: Mensagem[] = [];
let cache: Mensagem[] | null = null;
const ouvintes = new Set<() => void>();

const FORMAS = new Set(["pix", "dinheiro", "cartao", "fiado", "outro", null]);
const NATUREZAS = new Set(["venda", "despesa", "recebimento_fiado", "aporte", "retirada_pessoal"]);

const ehTexto = (v: unknown): v is string => typeof v === "string";
const ehObjeto = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

function ehLancamento(v: unknown): boolean {
  return (
    ehObjeto(v) &&
    ehTexto(v.id) &&
    (v.tipo === "entrada" || v.tipo === "saida") &&
    NATUREZAS.has(v.natureza as string) &&
    Number.isInteger(v.valor_centavos) &&
    (v.valor_centavos as number) > 0 &&
    ehTexto(v.descricao) &&
    FORMAS.has(v.forma_pagamento as string | null) &&
    (v.pessoa === null || ehTexto(v.pessoa)) &&
    ehTexto(v.data)
  );
}

function ehCartao(v: unknown): v is Cartao {
  if (!ehObjeto(v)) return false;
  if (v.tipo === "sugestao") {
    return ehTexto(v.habilidade) && ehTexto(v.nome) && ehTexto(v.frase) && (v.resposta === null || v.resposta === "aceitou" || v.resposta === "recusou");
  }
  if (v.tipo === "link") return ehLinkDoCartao(v.href) && ehTexto(v.rotulo);
  return (
    v.tipo === "habilidades" &&
    Array.isArray(v.itens) &&
    v.itens.every((i) => ehObjeto(i) && ehTexto(i.id) && ehTexto(i.nome) && ehTexto(i.frase) && typeof i.ligada === "boolean")
  );
}

const ehPergunta = (p: unknown): boolean => {
  if (!ehObjeto(p) || !ehTexto(p.id) || !ehTexto(p.texto) || p.resposta === undefined) return false;
  if (p.tipo === "contagem") return ehTexto(p.pecaId) && ehTexto(p.nome);
  if (p.tipo === "preco") return ehTexto(p.produtoId) && Number.isInteger(p.precoNovo);
  return (
    p.tipo === "parecido" &&
    ehTexto(p.lancamentoId) &&
    ehTexto(p.falado) &&
    Number.isInteger(p.quantidade) &&
    Number.isInteger(p.precoUnit) &&
    ehObjeto(p.candidato) &&
    ehTexto(p.candidato.id) &&
    ehTexto(p.candidato.nome)
  );
};

const ehEstoque = (v: unknown): boolean =>
  ehObjeto(v) &&
  Array.isArray(v.ecos) &&
  v.ecos.every((e) => ehObjeto(e) && ehTexto(e.texto) && (e.lancamentoId === null || ehTexto(e.lancamentoId))) &&
  Array.isArray(v.perguntas) &&
  v.perguntas.every(ehPergunta);

function ehMensagem(v: unknown): v is Mensagem {
  if (!ehObjeto(v) || !ehTexto(v.id)) return false;
  if (v.autor === "usuario") return ehTexto(v.texto);
  if (v.autor !== "meiva") return false;
  if (v.tipo === "desfeito" || v.tipo === "nota" || v.tipo === "erro") return ehTexto(v.texto);
  return (
    v.tipo === "resposta" &&
    ehTexto(v.texto) &&
    Array.isArray(v.desfeitos) &&
    v.desfeitos.every(ehTexto) &&
    Array.isArray(v.lancamentos) &&
    v.lancamentos.every(ehLancamento) &&
    (v.cartao === undefined || ehCartao(v.cartao)) &&
    (v.estoque === undefined || ehEstoque(v.estoque))
  );
}

/** Lê o que veio do storage descartando o que estiver fora do formato. */
export function validarConversa(bruto: unknown): Mensagem[] {
  if (!Array.isArray(bruto)) return VAZIA;
  return limitar(bruto.filter(ehMensagem));
}

const ehErro = (m: Mensagem) => m.autor === "meiva" && m.tipo === "erro";

/**
 * Aplica os limites: as últimas MAX_MENSAGENS da pessoa e da MEIva (as notas
 * não contam vaga) e as últimas MAX_NOTAS notas. Erros da tela só ficam dentro
 * dessa janela e também não gastam vaga.
 */
export function limitar(mensagens: readonly Mensagem[]): Mensagem[] {
  let vagas = MAX_MENSAGENS;
  let vagasNotas = MAX_NOTAS;
  const mantidas: Mensagem[] = [];
  for (let i = mensagens.length - 1; i >= 0; i--) {
    const m = mensagens[i];
    if (ehNota(m)) {
      if (vagasNotas > 0) {
        mantidas.push(m);
        vagasNotas--;
      }
    } else if (ehErro(m)) {
      if (vagas > 0) mantidas.push(m);
    } else if (vagas > 0) {
      mantidas.push(m);
      vagas--;
    }
  }
  return mantidas.reverse();
}

/** O limite que a API aceita para uma mensagem da MEIva. */
const MAX_DA_MEIVA = 2000;

/** As perguntas ainda abertas vão junto do texto, para a IA entender a resposta ("tenho 5"). */
function comPerguntas(m: Mensagem): string {
  if (m.autor !== "meiva" || m.tipo !== "resposta") return m.texto;
  const abertas = (m.estoque?.perguntas ?? []).filter((p) => p.resposta === null).map((p) => p.texto);
  return abertas.length ? [m.texto, ...abertas].join("\n").slice(0, MAX_DA_MEIVA) : m.texto;
}

/**
 * Histórico enviado ao agente: só o texto da pessoa e da MEIva, sem os erros da
 * tela nem as notas (que vão à parte, em notasParaApi), nas últimas
 * MAX_MENSAGENS. A API exige que a última seja do usuário.
 */
export function historicoParaApi(mensagens: readonly Mensagem[]): MensagemChat[] {
  return mensagens
    .filter((m) => !ehErro(m) && !ehNota(m) && m.texto.trim() !== "")
    .slice(-MAX_MENSAGENS)
    .map((m) => ({ role: m.autor === "usuario" ? "user" : "assistant", content: comPerguntas(m) }));
}

/** As notas mais recentes (até MAX_NOTAS), da mais antiga para a mais nova: viram um bloco de contexto, não vagas do histórico. */
export function notasParaApi(mensagens: readonly Mensagem[]): string[] {
  return mensagens
    .filter((m) => ehNota(m) && m.texto.trim() !== "")
    .slice(-MAX_NOTAS)
    .map((m) => m.texto.trim());
}

/** Erros (ex.: "sem internet") não fazem sentido depois de recarregar. */
const paraGuardar = (mensagens: Mensagem[]) => limitar(mensagens.filter((m) => !ehErro(m)));

function carregar(): Mensagem[] {
  try {
    const bruto = window.sessionStorage.getItem(CHAVE_STORAGE);
    return bruto ? validarConversa(JSON.parse(bruto)) : VAZIA;
  } catch {
    return VAZIA;
  }
}

function avisar() {
  for (const ouvinte of ouvintes) ouvinte();
}

/** Snapshot do navegador (mesma referência enquanto nada muda). */
export function lerConversa(): Mensagem[] {
  if (cache === null) cache = carregar();
  return cache;
}

/** Snapshot do servidor e da hidratação: sempre vazio. */
export const conversaNoServidor = (): Mensagem[] => VAZIA;

export function assinarConversa(ouvinte: () => void): () => void {
  ouvintes.add(ouvinte);
  return () => {
    ouvintes.delete(ouvinte);
  };
}

export function atualizarConversa(mudar: (atual: Mensagem[]) => Mensagem[]): void {
  cache = limitar(mudar(lerConversa()));
  try {
    window.sessionStorage.setItem(CHAVE_STORAGE, JSON.stringify(paraGuardar(cache)));
  } catch {
    // Sem storage: a conversa continua em memória até fechar a aba.
  }
  avisar();
}

export const adicionarMensagem = (mensagem: Mensagem) =>
  atualizarConversa((atual) => [...atual, mensagem]);

/** Marca um lançamento como desfeito na mensagem que o criou. */
export const marcarDesfeito = (mensagemId: string, lancamentoId: string) =>
  atualizarConversa((atual) =>
    atual.map((m) =>
      m.id === mensagemId && m.autor === "meiva" && m.tipo === "resposta" && !m.desfeitos.includes(lancamentoId)
        ? { ...m, desfeitos: [...m.desfeitos, lancamentoId] }
        : m,
    ),
  );

/** Notas não aparecem na conversa: só vão no histórico para a IA. */
export const ehNota = (m: Mensagem) => m.autor === "meiva" && (m.tipo === "desfeito" || m.tipo === "nota");

/** "Nova conversa": limpa a tela e o storage (não apaga lançamentos). */
export function limparConversa(): void {
  cache = VAZIA;
  try {
    window.sessionStorage.removeItem(CHAVE_STORAGE);
  } catch {
    // ignora
  }
  avisar();
}

/** Atualiza o cartão de uma mensagem (resposta da pessoa, função ligada/desligada). */
export const atualizarCartao = (mensagemId: string, mudar: (c: Cartao) => Cartao) =>
  atualizarConversa((atual) =>
    atual.map((m) =>
      m.id === mensagemId && m.autor === "meiva" && m.tipo === "resposta" && m.cartao ? { ...m, cartao: mudar(m.cartao) } : m,
    ),
  );

/** Marca como respondidas as sugestões ainda abertas desta função (a pessoa respondeu em texto ou voz). */
export const marcarSugestoesRespondidas = (habilidade: string, aceitou: boolean) =>
  atualizarConversa((atual) =>
    atual.map((m) =>
      m.autor === "meiva" &&
      m.tipo === "resposta" &&
      m.cartao?.tipo === "sugestao" &&
      m.cartao.habilidade === habilidade &&
      m.cartao.resposta === null
        ? { ...m, cartao: { ...m.cartao, resposta: aceitou ? "aceitou" : "recusou" } }
        : m,
    ),
  );

/** Marca a pergunta como respondida e junta o que a resposta gerou (ecos e perguntas novas). */
export const responderPergunta = (
  mensagemId: string,
  perguntaId: string,
  resposta: Pergunta["resposta"],
  novo: { ecos?: Eco[]; perguntas?: Pergunta[] } = {},
) =>
  atualizarConversa((atual) =>
    atual.map((m) => {
      if (m.id !== mensagemId || m.autor !== "meiva" || m.tipo !== "resposta" || !m.estoque) return m;
      const perguntas = m.estoque.perguntas.map((p) => (p.id === perguntaId ? ({ ...p, resposta } as Pergunta) : p));
      return { ...m, estoque: { ecos: [...m.estoque.ecos, ...(novo.ecos ?? [])], perguntas: [...perguntas, ...(novo.perguntas ?? [])] } };
    }),
  );

/** O servidor encerrou estas perguntas (resposta por texto/voz ou outro assunto): os botões saem. */
export const encerrarPerguntas = (pendencias: readonly { id: string; desfecho: string }[]) =>
  atualizarConversa((atual) =>
    atual.map((m) => {
      if (m.autor !== "meiva" || m.tipo !== "resposta" || !m.estoque) return m;
      const perguntas = m.estoque.perguntas.map((p) => {
        const fim = p.resposta === null ? pendencias.find((x) => x.id === p.id) : undefined;
        return fim ? { ...p, resposta: fim.desfecho } : p;
      });
      return { ...m, estoque: { ...m.estoque, perguntas } };
    }),
  );
