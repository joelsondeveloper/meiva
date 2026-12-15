"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Suspense,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { IconeNovaConversa, IconeSaldo } from "@/components/icones";
import { Marca } from "@/components/marca";
import { Valor } from "@/components/valor";
import {
  buscarDia,
  buscarPerfil,
  corrigirLancamento,
  desfazerLancamento,
  enviarMensagens,
  responderBoasVindas,
  responderSugestao,
  restaurarLancamento,
  salvarPreferencias,
  textoDoErro,
} from "@/lib/chat/api";
import {
  adicionarMensagem as adicionar,
  assinarConversa,
  atualizarCartao,
  atualizarConversa,
  conversaNoServidor,
  ehNota,
  historicoParaApi,
  notasParaApi,
  lerConversa,
  limparConversa,
  encerrarPerguntas,
  marcarDesfeito,
  marcarSugestoesRespondidas,
  novaChave,
  novoId,
  responderPergunta,
} from "@/lib/chat/conversa";
import { juntarNotas } from "@/lib/agente/confianca";
import {
  lerRespostaFiado,
  lerRespostaMei,
  mostrarBoasVindas,
  ROTEIRO,
  type EntradaBoasVindas,
  type RespostaFiado,
} from "@/lib/habilidades/boas-vindas";
import { habilidade } from "@/lib/habilidades/catalogo";
import type { Visao } from "@/lib/habilidades/servico";
import { PERFIL_NOVO } from "@/lib/habilidades/tipos";
import { formatarCentavos } from "@/lib/formatacao";
import type { Correcao } from "@/lib/lancamentos/acoes";
import type { ResumoCaixa } from "@/lib/lancamentos/saldo";
import { responderPendencia } from "@/lib/estoque/cliente";
import type { LancamentoSalvo } from "@/lib/lancamentos/tipos";
import { AvisoDesfazer, type Aviso } from "./aviso-desfazer";
import { BoasVindas } from "./boas-vindas";
import { CartaoMarcos } from "./cartoes";
import { RoteiroBoasVindas, type RespostaDoPassoMei } from "./roteiro-boas-vindas";
import { extrairCnpj } from "@/lib/mei/cnpj";
import type { EmpresaConsultada } from "@/lib/mei/consulta";
import { prepararLembretesApi, type LembreteNaTela } from "@/lib/contas/cliente";
import { CartaoLembrete } from "@/components/contas/cartao-lembrete";
import { ConferirCnpj } from "@/components/mei/conferir-cnpj";
import { ExtratoHoje } from "./extrato-hoje";
import { FolhaAcoes } from "./folha-acoes";
import { FolhaExplicarMicrofone, FolhaLiberarMicrofone } from "./folhas-microfone";
import { juntarAoCampo } from "@/lib/chat/audio";
import { BolhaAnotando, BolhaMensagem } from "./mensagens";
import type { Toque } from "./perguntas";
import { AvisoAcimaDoCampo, BotaoDoCampo, StatusNoCampo, acaoDoBotao, useGravador } from "./microfone";
import { PainelCaixa } from "./painel-caixa";
import { CartaoInstalar } from "@/components/instalar/cartao-instalar";

const MAX_CARACTERES = 500;
/** O contador só aparece perto do limite, para não poluir a tela. */
const MOSTRAR_CONTADOR_A_PARTIR_DE = 400;

/** Se o perfil não puder ser lido: o app segue como antes (sem boas-vindas nem marcos). */
const VISAO_SEM_PERFIL: Visao = {
  perfil: { ...PERFIL_NOVO, boas_vindas_concluida_em: "1970-01-01T00:00:00.000Z", boas_vindas_passo: 6, marcos: { escondido: true } },
  habilidades: [],
  legado: true,
};

export function Chat() {
  // Conversa vem do sessionStorage (vazia no servidor e na hidratação).
  const mensagens = useSyncExternalStore(assinarConversa, lerConversa, conversaNoServidor);
  const [texto, setTexto] = useState("");
  const [anotando, setAnotando] = useState(false);
  const [resumo, setResumo] = useState<ResumoCaixa | null>(null);
  const [erroResumo, setErroResumo] = useState<string | null>(null);
  /** Id do lançamento com uma ação (desfazer, restaurar) em andamento. */
  const [desfazendo, setDesfazendo] = useState<string | null>(null);
  /** Lançamentos de hoje, inclusive os anulados (null enquanto carrega). */
  const [dia, setDia] = useState<LancamentoSalvo[] | null>(null);
  /** Linha cuja folha de ações está aberta. */
  const [escolhido, setEscolhido] = useState<LancamentoSalvo | null>(null);
  const [aviso, setAviso] = useState<Aviso | null>(null);
  /** Perfil e funções da pessoa (null enquanto carrega). */
  const [visao, setVisao] = useState<Visao | null>(null);
  /** Boas-vindas na tela nesta visita (ficam até recarregar, mesmo depois de concluídas: nada some de repente). */
  const [roteiroNaTela, setRoteiroNaTela] = useState(false);
  const [respostaFiado, setRespostaFiado] = useState<RespostaFiado | null>(null);
  const [respostaMei, setRespostaMei] = useState<RespostaDoPassoMei | null>(null);
  /** Lembretes de contas abertos (vence hoje, atrasada, vence amanhã). Não ficam no histórico. */
  const [lembretes, setLembretes] = useState<LembreteNaTela[]>([]);
  /** CNPJ que a pessoa disse na conversa, para conferir ("É você?"). Não fica no histórico. */
  const [cnpjParaConferir, setCnpjParaConferir] = useState<EmpresaConsultada | null>(null);
  /** CNPJ escrito no campo de baixo no passo do CNPJ. */
  const [cnpjDoCampo, setCnpjDoCampo] = useState<string | null>(null);
  const [erroRoteiro, setErroRoteiro] = useState<string | null>(null);
  const [respondendoRoteiro, setRespondendoRoteiro] = useState(false);
  const router = useRouter();

  const campoRef = useRef<HTMLTextAreaElement>(null);
  /**
   * A mensagem que falhou e a chave dela: tentar de novo a MESMA mensagem manda a
   * mesma chave (o servidor não grava duas vezes). Texto diferente = mensagem nova.
   */
  const tentativaRef = useRef<{ frase: string; chave: string } | null>(null);
  const fimRef = useRef<HTMLDivElement>(null);

  function mostrarResumo(novo: ResumoCaixa) {
    setResumo(novo);
    setErroResumo(null);
  }

  async function recarregarResumo() {
    try {
      const dados = await buscarDia();
      mostrarResumo(dados.resumo);
      setDia(dados.lancamentos);
    } catch (e) {
      setErroResumo(textoDoErro(e));
      setDia((atual) => atual ?? []);
    }
  }

  /** Põe no extrato a versão nova de cada lançamento (troca pelo id ou acrescenta). */
  function trocarNoDia(...novos: LancamentoSalvo[]) {
    setDia((atual) => {
      const lista = [...(atual ?? [])];
      for (const n of novos) {
        const i = lista.findIndex((l) => l.id === n.id);
        if (i >= 0) lista[i] = n;
        else lista.push(n);
      }
      return lista;
    });
  }

  // setState só nos callbacks da promise (nunca síncrono no corpo do effect).
  useEffect(() => {
    let ativo = true;
    buscarDia().then(
      (dados) => {
        if (!ativo) return;
        mostrarResumo(dados.resumo);
        setDia(dados.lancamentos);
      },
      (e) => {
        if (!ativo) return;
        setErroResumo(textoDoErro(e));
        setDia([]);
      },
    );
    return () => {
      ativo = false;
    };
  }, []);

  useEffect(() => {
    let ativo = true;
    buscarPerfil().then(
      (v) => {
        if (!ativo) return;
        setVisao(v);
        if (mostrarBoasVindas(v.perfil)) setRoteiroNaTela(true);
      },
      () => {
        if (ativo) setVisao(VISAO_SEM_PERFIL);
      },
    );
    return () => {
      ativo = false;
    };
  }, []);

  // Lembretes de contas: o servidor cria os de hoje e devolve os abertos. Nunca atrapalha a Conversa.
  useEffect(() => {
    let ativo = true;
    prepararLembretesApi().then(
      (r) => {
        if (ativo) setLembretes(r.lembretes);
      },
      () => undefined,
    );
    return () => {
      ativo = false;
    };
  }, []);

  /** Lembrete respondido pelo botão: some, e o pagamento aparece como comprovante (com Desfazer). */
  function lembreteFeito(id: string, desfecho: string, lancamento: LancamentoSalvo | null) {
    setLembretes((atual) => atual.filter((l) => l.id !== id));
    adicionar({
      id: novoId(),
      autor: "meiva",
      tipo: "resposta",
      texto: desfecho,
      lancamentos: lancamento ? [lancamento] : [],
      desfeitos: [],
    });
    anotarNota(`Pela tela, no lembrete de conta: ${desfecho}`);
    if (lancamento) void recarregarResumo();
  }

  async function recarregarVisao() {
    try {
      setVisao(await buscarPerfil());
    } catch {
      // Fica a visão que já estava na tela.
    }
  }

  const concluida = visao !== null && !mostrarBoasVindas(visao.perfil);
  /** Passo das boas-vindas em andamento (null = sem boas-vindas). */
  const passoRoteiro = roteiroNaTela && visao && !concluida ? visao.perfil.boas_vindas_passo : null;
  /** Nos passos 1 a 5 o campo responde ao roteiro; no 6 já é a conversa com o agente. */
  const campoNoRoteiro = passoRoteiro !== null && passoRoteiro < 6;

  // Nos passos de nome e de "o que você vende", o campo já fica pronto para escrever.
  useEffect(() => {
    if (passoRoteiro === 2 || passoRoteiro === 3) campoRef.current?.focus();
  }, [passoRoteiro]);

  async function responderRoteiro(entrada: EntradaBoasVindas): Promise<boolean> {
    setRespondendoRoteiro(true);
    setErroRoteiro(null);
    try {
      const v = await responderBoasVindas(entrada);
      setVisao(v);
      if (entrada.acao === "pular") setRoteiroNaTela(false);
      if (entrada.acao === "fiado") {
        setRespostaFiado(entrada.resposta);
        // A aba Fiados aparece na barra.
        if (entrada.resposta !== "nao") router.refresh();
      }
      if (entrada.acao === "mei") setRespostaMei(entrada.resposta);
      return true;
    } catch (e) {
      setErroRoteiro(textoDoErro(e));
      return false;
    } finally {
      setRespondendoRoteiro(false);
    }
  }

  /** O que a pessoa escreveu (ou falou) num passo das boas-vindas. */
  async function enviarNoRoteiro(frase: string) {
    let entrada: EntradaBoasVindas;
    if (passoRoteiro === 1) entrada = { acao: "entendi" };
    else if (passoRoteiro === 2) entrada = { acao: "nome", nome: frase };
    else if (passoRoteiro === 3) entrada = { acao: "segmento", segmento: frase };
    else if (passoRoteiro === 5) {
      const cnpj = extrairCnpj(frase);
      if (cnpj) {
        setCnpjDoCampo(cnpj);
        setTexto("");
        return;
      }
      const resposta = lerRespostaMei(frase);
      if (!resposta) {
        setErroRoteiro(ROTEIRO.naoEntendiMei);
        return;
      }
      entrada = { acao: "mei", resposta };
    } else {
      const resposta = lerRespostaFiado(frase);
      if (!resposta) {
        setErroRoteiro(ROTEIRO.naoEntendiFiado);
        return;
      }
      entrada = { acao: "fiado", resposta };
    }
    if (await responderRoteiro(entrada)) setTexto("");
  }

  /** [Sim, quero] / [Agora não] do cartão de sugestão. */
  async function responderCartao(mensagemId: string, aceitou: boolean) {
    const m = mensagens.find((x) => x.id === mensagemId);
    if (!m || m.autor !== "meiva" || m.tipo !== "resposta" || m.cartao?.tipo !== "sugestao") return;
    const h = habilidade(m.cartao.habilidade);
    const base = h.depende_de ? habilidade(h.depende_de) : null;
    const ligaBase = base !== null && !visao?.habilidades.find((x) => x.id === base.id)?.ligada;
    const oQue = ligaBase ? `${h.nomeComArtigo} e ${base.nomeComArtigo}` : h.nomeComArtigo;
    try {
      setVisao(await responderSugestao(h.id, aceitou));
      atualizarCartao(mensagemId, (c) => ({ ...c, resposta: aceitou ? "aceitou" : "recusou" }) as typeof c);
      anotarNota(aceitou ? `A pessoa tocou em "Sim, quero": ${oQue} foram ligados.` : `A pessoa tocou em "Agora não" para ${h.nomeComArtigo}.`);
      adicionar({
        id: novoId(),
        autor: "meiva",
        tipo: "resposta",
        texto: aceitou
          ? `Pronto, liguei ${oQue}.${h.aba ? ` A aba ${h.aba.rotulo} já está na barra.` : ` Está ${h.ondeAparece}.`}`
          : "Tudo bem! Se precisar, é só me pedir.",
        lancamentos: [],
        desfeitos: [],
      });
      if (aceitou) router.refresh();
    } catch (err) {
      setAviso({ id: novoId(), texto: textoDoErro(err) });
    }
  }

  /** Botões das perguntas de produtos e estoque. Erro sobe para o cartão mostrar. */
  async function responderDoEstoque(mensagemId: string, perguntaId: string, t: Toque) {
    const m = mensagens.find((x) => x.id === mensagemId);
    if (!m || m.autor !== "meiva" || m.tipo !== "resposta") return;
    const p = m.estoque?.perguntas.find((x) => x.id === perguntaId);
    if (!p || p.resposta !== null) return;

    // Toda ação passa pela pendência no servidor, que recusa o que já foi resolvido ou mudou.
    const r = await responderPendencia(p.id, t.acao === "informar" ? { acao: t.acao, contagem: t.contagem } : { acao: t.acao });
    responderPergunta(mensagemId, perguntaId, r.desfecho, r);
    anotarNota(`Pela tela, na pergunta “${p.texto}”: ${r.desfecho}`);
    if (r.aplicada) void recarregarResumo();
  }

  /** Ligar/Desligar no cartão de funções ("o que mais você faz?"). */
  function funcoesMudaram(mensagemId: string, v: Visao) {
    setVisao(v);
    atualizarCartao(mensagemId, (c) =>
      c.tipo === "habilidades"
        ? { ...c, itens: c.itens.map((i) => ({ ...i, ligada: v.habilidades.find((h) => h.id === i.id)?.ligada ?? i.ligada })) }
        : c,
    );
    const ligadas = v.habilidades.filter((h) => h.ligada).map((h) => h.nome);
    anotarNota(`Pela tela, a pessoa mudou as funções. Ligadas agora: ${ligadas.length ? ligadas.join(", ") : "nenhuma"}.`);
    router.refresh();
  }

  function esconderMarcos() {
    setVisao((v) => (v ? { ...v, perfil: { ...v.perfil, marcos: { ...v.perfil.marcos, escondido: true } } } : v));
    salvarPreferencias({ marcosEscondidos: true }).catch(() => undefined);
  }

  // Mantém a última mensagem (ou o "Anotando…") à vista. Usa o id da última
  // mensagem, e não o tamanho da lista: com o limite de 10, o tamanho para de mudar.
  // O resumo chegando aumenta o último comprovante ("Caixa de hoje agora"): rola de novo nessa hora.
  const ultimaId = mensagens.at(-1)?.id;
  const temResumo = resumo !== null;
  const temVisao = visao !== null;
  useEffect(() => {
    fimRef.current?.scrollIntoView({ block: "end" });
  }, [ultimaId, anotando, temResumo, temVisao, dia?.length, passoRoteiro]);

  function preencher(frase: string) {
    setTexto(frase);
    // No próximo quadro: depois da transcrição o campo volta a aparecer (estava
    // escondido atrás do "Escrevendo o que você falou…") e só então recebe o foco.
    requestAnimationFrame(() => {
      const campo = campoRef.current;
      if (!campo) return;
      campo.focus();
      // Cursor no fim, para a pessoa completar a frase (ex.: "Marta pagou ").
      campo.setSelectionRange(frase.length, frase.length);
    });
  }

  // Áudio: a transcrição só entra no campo (junto do que já estava escrito)
  // e o foco volta para lá, para a pessoa conferir e tocar em Enviar.
  const gravacao = useGravador({
    onTexto: (falado) => preencher(juntarAoCampo(campoRef.current?.value ?? "", falado, MAX_CARACTERES)),
  });
  const [liberando, setLiberando] = useState(false);
  const gravandoOuTranscrevendo = gravacao.fase !== "parado";
  const statusNoCampo = gravacao.fase === "gravando" || gravacao.fase === "transcrevendo";
  const acao = acaoDoBotao(gravacao.fase, texto);
  const ocupado =
    gravacao.fase === "pedindo" || gravacao.fase === "transcrevendo" || (acao === "enviar" && (anotando || respondendoRoteiro));

  // Cresce com o texto, de 1 até 4 linhas (o teto está no CSS); depois rola por dentro.
  // Feito à mão porque o field-sizing ainda não existe no Safari e no Firefox.
  useLayoutEffect(() => {
    const campo = campoRef.current;
    if (!campo || statusNoCampo) return;
    campo.style.height = "auto";
    campo.style.height = `${campo.scrollHeight + campo.offsetHeight - campo.clientHeight}px`;
  }, [texto, statusNoCampo]);

  async function enviar(e?: FormEvent<HTMLFormElement>) {
    e?.preventDefault();
    const frase = texto.trim();
    if (campoNoRoteiro) {
      if (frase && !respondendoRoteiro && !gravandoOuTranscrevendo) await enviarNoRoteiro(frase);
      return;
    }
    if (!frase || anotando || gravandoOuTranscrevendo) return;
    gravacao.limparErro();

    const doUsuario = { id: novoId(), autor: "usuario", texto: frase } as const;
    adicionar(doUsuario);
    setTexto("");
    setAnotando(true);
    const chave = tentativaRef.current?.frase === frase ? tentativaRef.current.chave : novaChave();
    tentativaRef.current = { frase, chave };
    try {
      const res = await enviarMensagens(historicoParaApi(lerConversa()), chave, notasParaApi(lerConversa()));
      tentativaRef.current = null;
      adicionar({
        id: novoId(),
        autor: "meiva",
        tipo: "resposta",
        texto: res.resposta,
        lancamentos: res.lancamentosCriados,
        desfeitos: [],
        ...(res.cartao ? { cartao: res.cartao } : {}),
        ...(res.estoque && (res.estoque.ecos.length || res.estoque.perguntas.length) ? { estoque: res.estoque } : {}),
      });
      // O que foi MESMO gravado (só de ferramenta com sucesso): a IA lê isto no histórico.
      if (res.gravado?.length) anotarNota(juntarNotas(res.gravado));
      if (res.pendencias?.length) encerrarPerguntas(res.pendencias);
      // Lembretes respondidos (ou encerrados) pela conversa: saem da tela.
      if (res.lembretes?.length) {
        const fechados = new Set(res.lembretes.map((l) => l.id));
        setLembretes((atual) => atual.filter((l) => !fechados.has(l.id)));
      }
      setCnpjParaConferir(res.cnpj ?? null);
      for (const r of res.respondidas ?? []) marcarSugestoesRespondidas(r.habilidade, r.aceitou);
      if (res.habilidadesMudaram) router.refresh();
      // Boas-vindas em andamento ou função ligada/desligada: perfil de novo. Senão, só os marcos.
      if (res.habilidadesMudaram || (visao && !concluida)) void recarregarVisao();
      else if (res.marcos) {
        const marcos = res.marcos;
        setVisao((v) => (v ? { ...v, perfil: { ...v.perfil, marcos } } : v));
      }
      mostrarResumo(res.resumo);
      // O agente pode ter anotado, desfeito ou corrigido: o extrato vem de novo do servidor.
      void recarregarResumo();
    } catch (err) {
      // Não foi processada: sai do histórico (senão iria duas vezes ao reenviar).
      atualizarConversa((atual) => atual.filter((m) => m.id !== doUsuario.id));
      adicionar({ id: novoId(), autor: "meiva", tipo: "erro", texto: textoDoErro(err) });
      // Devolve a frase ao campo para tentar de novo com um toque.
      setTexto((atual) => atual || frase);
    } finally {
      setAnotando(false);
    }
  }

  /** Nota no histórico (não aparece na tela) para a IA saber o que a pessoa fez. */
  const anotarNota = (texto: string) => adicionar({ id: novoId(), autor: "meiva", tipo: "nota", texto });
  const descrever = (l: LancamentoSalvo) => `${l.descricao} (${formatarCentavos(l.valor_centavos)})`;

  /** Anula (extrato ou comprovante) e mostra o aviso com "Desfazer". Lança o erro para quem chamou. */
  async function anular(l: LancamentoSalvo) {
    const res = await desfazerLancamento(l.id);
    trocarNoDia(res.lancamento);
    mostrarResumo(res.resumo);
    anotarNota(`Anulado pela tela: ${descrever(l)}. Não conta mais no caixa.`);
    setAviso({
      id: novoId(),
      texto: ["Lançamento anulado.", ...(res.pecas ?? [])].join(" "),
      onDesfazer: () => void restaurar(res.lancamento, { comAviso: false }),
    });
  }

  async function restaurar(l: LancamentoSalvo, { comAviso = true } = {}) {
    setDesfazendo(l.id);
    try {
      const res = await restaurarLancamento(l.id);
      trocarNoDia(res.lancamento);
      mostrarResumo(res.resumo);
      anotarNota(`Restaurado pela tela: ${descrever(l)}. Voltou a contar no caixa.`);
      const texto = ["Lançamento restaurado. Voltou a contar no caixa.", ...(res.pecas ?? [])].join(" ");
      setAviso(comAviso ? { id: novoId(), texto } : null);
    } catch (err) {
      setAviso({ id: novoId(), texto: textoDoErro(err) });
    } finally {
      setDesfazendo(null);
    }
  }

  async function corrigir(l: LancamentoSalvo, correcao: Correcao) {
    const res = await corrigirLancamento(l.id, correcao);
    trocarNoDia(res.anulado, res.criado);
    mostrarResumo(res.resumo);
    anotarNota(`Corrigido pela tela: ${descrever(res.anulado)} virou ${descrever(res.criado)}.`);
    setAviso({
      id: novoId(),
      texto: "Lançamento corrigido.",
      onDesfazer: () => void desfazerCorrecao(res.anulado, res.criado),
    });
  }

  /** Volta ao que era antes da correção: anula o novo e restaura o antigo. */
  async function desfazerCorrecao(antigo: LancamentoSalvo, novo: LancamentoSalvo) {
    setDesfazendo(novo.id);
    try {
      const anulado = await desfazerLancamento(novo.id);
      const restaurado = await restaurarLancamento(antigo.id);
      trocarNoDia(anulado.lancamento, restaurado.lancamento);
      mostrarResumo(restaurado.resumo);
      anotarNota(`Correção desfeita pela tela: voltou a valer ${descrever(antigo)}.`);
    } catch (err) {
      setAviso({ id: novoId(), texto: textoDoErro(err) });
      void recarregarResumo();
    } finally {
      setDesfazendo(null);
    }
  }

  /** "Desfazer" de uma linha do comprovante: o mesmo anular do extrato. */
  async function desfazer(mensagemId: string, lancamento: LancamentoSalvo) {
    if (desfazendo) return;
    setDesfazendo(lancamento.id);
    try {
      await anular(lancamento);
      marcarDesfeito(mensagemId, lancamento.id);
    } catch (err) {
      adicionar({ id: novoId(), autor: "meiva", tipo: "erro", texto: textoDoErro(err) });
    } finally {
      setDesfazendo(null);
    }
  }

  function novaConversa() {
    limparConversa();
    setTexto("");
    campoRef.current?.focus();
  }

  function aoTeclar(e: KeyboardEvent<HTMLTextAreaElement>) {
    // Computador: Enter envia; Shift+Enter quebra a linha. Celular (toque): Enter
    // sempre quebra a linha e o envio é só pelo botão, para ninguém mandar uma
    // frase pela metade. Não envia no meio de uma composição (IME).
    const toque = window.matchMedia("(pointer: coarse)").matches;
    if (e.key === "Enter" && !e.shiftKey && !toque && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void enviar();
    }
  }

  const visiveis = mensagens.filter((m) => !ehNota(m));
  const temDia = dia !== null && dia.length > 0;
  // Sem nada anotado hoje e sem conversa: boas-vindas com os exemplos. Enquanto o dia carrega, nada pisca.
  const vazio = visiveis.length === 0 && !anotando && dia !== null && !temDia && visao !== null && !roteiroNaTela;
  const mostrarMarcos = visao !== null && !visao.legado && concluida && !visao.perfil.marcos.escondido;
  const fiadoLigado = visao?.habilidades.find((h) => h.id === "fiado")?.ligada ?? false;
  /** A última resposta espera um toque da pessoa: o convite para instalar fica para depois. */
  const ultima = visiveis.at(-1);
  const temPergunta =
    ultima?.autor === "meiva" &&
    ultima.tipo === "resposta" &&
    ((ultima.cartao?.tipo === "sugestao" && ultima.cartao.resposta === null) ||
      Boolean(ultima.estoque?.perguntas.some((p) => p.resposta === null)));
  const placeholder =
    passoRoteiro === 2
      ? "Escreva seu nome…"
      : passoRoteiro === 3
        ? "Escreva o que você vende…"
        : passoRoteiro === 5
          ? "Escreva o CNPJ…"
          : "Escreva aqui…";
  /** Estado de cada lançamento de hoje (anulado ou não), para o comprovante acompanhar o extrato. */
  const anuladoNoDia = new Map((dia ?? []).map((l) => [l.id, Boolean(l.anulado_em)]));
  // Só o comprovante mais recente mostra "Caixa de hoje agora" (os antigos ficariam desatualizados).
  const ultimoComprovanteId = mensagens.findLast((m) => m.autor === "meiva" && m.tipo === "resposta" && m.lancamentos.length > 0)?.id;

  return (
    <div className="mx-auto flex h-[calc(100dvh-var(--altura-abas))] w-full max-w-[75rem] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] lg:h-dvh">
      <Suspense fallback={null}>
        <FraseDaUrl onFrase={preencher} />
      </Suspense>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="border-b border-borda bg-superficie px-4 pt-[max(0.5rem,env(safe-area-inset-top))] pb-2 sm:px-6 lg:px-8 lg:pt-6 lg:pb-4">
          {/* Celular: um andar só (marca + saldo de hoje). O título fica para o leitor de tela. */}
          <div className="flex min-h-12 items-center justify-between gap-3 lg:hidden">
            <Marca />
            <Link
              href="/resumo"
              className="flex min-h-12 min-w-0 items-center gap-2 rounded-full border border-borda-forte px-3 transition-colors duration-150 hover:bg-fundo min-[360px]:px-4"
            >
              <IconeSaldo className="size-5 text-primaria max-[359px]:hidden" />
              {/* Valor muito grande em 320px: "Saldo hoje" quebra a linha, o valor nunca. */}
              <span className="text-right">
                Saldo hoje{" "}
                {resumo ? (
                  <Valor centavos={resumo.dia.saldo} className={`font-bold ${resumo.dia.saldo < 0 ? "text-saida" : ""}`} />
                ) : (
                  <strong>…</strong>
                )}
              </span>
            </Link>
          </div>
          <div className="sr-only lg:not-sr-only">
            <h1 className="text-3xl font-bold">Conversa</h1>
            <p className="text-texto-suave">Conte o que vendeu, gastou ou recebeu.</p>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto overscroll-contain px-4 py-5 sm:px-6 lg:px-8">
          {mostrarMarcos && <CartaoMarcos marcos={visao.perfil.marcos} onEsconder={esconderMarcos} />}
          {roteiroNaTela && visao && (
            <div className={temDia || visiveis.length > 0 ? "pb-5" : ""}>
              <RoteiroBoasVindas
                perfil={visao.perfil}
                fiadoLigado={fiadoLigado}
                respostaFiado={respostaFiado}
                respostaMei={respostaMei}
                cnpjDoCampo={cnpjDoCampo}
                ocupado={respondendoRoteiro}
                erro={erroRoteiro}
                onResponder={(entrada) => void responderRoteiro(entrada)}
                onCnpjConfirmado={(v, cnpj, ehMei) => {
                  setVisao(v);
                  setRespostaMei({ cnpj, ehMei });
                  if (ehMei) router.refresh();
                }}
                onExemplo={preencher}
              />
            </div>
          )}
          {vazio && <BoasVindas onEscolher={preencher} />}
          {temDia && (
            <ExtratoHoje
              lancamentos={dia}
              saldoDoDia={resumo?.dia.saldo ?? null}
              ocupado={desfazendo}
              onAbrir={setEscolhido}
              onRestaurar={(l) => void restaurar(l)}
            />
          )}
          {temDia && visiveis.length === 0 && !anotando && (
            <p className="pt-2 text-texto-suave">Conte a próxima venda, gasto ou recebimento.</p>
          )}
          {(visiveis.length > 0 || anotando) && (
            <div role="log" aria-label="Conversa" className={temDia ? "pt-5" : ""}>
              <ol className="flex flex-col gap-5">
                {visiveis.map((m) => (
                  <li key={m.id} className="flex animate-entrar">
                    <BolhaMensagem
                      mensagem={m}
                      desfazendo={desfazendo}
                      onDesfazer={desfazer}
                      anuladoNoDia={anuladoNoDia}
                      caixaAgora={m.id === ultimoComprovanteId ? (resumo?.dia.saldo ?? null) : null}
                      onResponderSugestao={responderCartao}
                      onFuncoesMudaram={funcoesMudaram}
                      onResponderPergunta={responderDoEstoque}
                    />
                  </li>
                ))}
                {anotando && (
                  <li className="flex animate-entrar">
                    <BolhaAnotando />
                  </li>
                )}
              </ol>
              {!anotando && (
                <button
                  type="button"
                  onClick={novaConversa}
                  disabled={desfazendo !== null}
                  className="mt-4 flex min-h-12 items-center gap-2 rounded-controle px-2 -ml-2 font-bold text-primaria transition-colors duration-150 hover:bg-primaria-suave disabled:opacity-60"
                >
                  <IconeNovaConversa className="size-5" />
                  Começar outra conversa
                </button>
              )}
            </div>
          )}
          {cnpjParaConferir && !anotando && (
            <div className="pt-5">
              <ConferirCnpj
                key={cnpjParaConferir.cnpj}
                empresa={cnpjParaConferir}
                onConfirmado={(v, emp) => {
                  setVisao(v);
                  setCnpjParaConferir(null);
                  const texto =
                    emp.meiOptante === true
                      ? "Pronto, guardei seu CNPJ e liguei o MEI em dia. O limite aparece no Resumo."
                      : "Pronto, guardei seu CNPJ. Você pode ver ou apagar em Mais > Meu MEI.";
                  adicionar({ id: novoId(), autor: "meiva", tipo: "resposta", texto, lancamentos: [], desfeitos: [] });
                  anotarNota(`Pela tela, a pessoa confirmou o CNPJ (${emp.meiOptante === true ? "é MEI" : "não é MEI agora"}).`);
                  router.refresh();
                }}
              />
            </div>
          )}
          {lembretes.length > 0 && !anotando && concluida && (
            <section aria-label="Contas para lembrar" className="flex flex-col gap-3 pt-5">
              {lembretes.map((l) => (
                <CartaoLembrete key={l.id} lembrete={l} onFeito={(d, lanc) => lembreteFeito(l.id, d, lanc)} />
              ))}
            </section>
          )}
          {/* key: a cada mensagem nova, a resposta ao convite dá lugar à conversa. */}
          <CartaoInstalar
            key={ultimaId ?? "sem-conversa"}
            primeiraVenda={concluida && Boolean(visao.perfil.marcos.primeira_venda)}
            calado={anotando || temPergunta || lembretes.length > 0 || cnpjParaConferir !== null}
          />
          <div ref={fimRef} />
        </main>

        <form
          onSubmit={enviar}
          aria-label="Escrever mensagem"
          className="relative border-t border-borda bg-superficie px-3 pt-3 pb-[var(--folga-campo)] sm:px-6 lg:px-8 lg:pb-6"
        >
          <AvisoDesfazer aviso={aviso} onFechar={() => setAviso(null)} />
          <label htmlFor="mensagem" className="sr-only">
            O que aconteceu no caixa?
          </label>
          <AvisoAcimaDoCampo fase={gravacao.fase} erro={gravacao.erro} onLiberar={() => setLiberando(true)} />
          <div className="flex items-end gap-2">
            <div className="min-w-0 flex-1">
              {statusNoCampo && (
                // Mesmo formato do campo: a gravação acontece "dentro" dele.
                <div className="flex min-h-12 items-center rounded-[1.5rem] border border-borda-forte bg-fundo px-4 py-2 animate-aparecer">
                  <StatusNoCampo fase={gravacao.fase} segundos={gravacao.segundos} />
                </div>
              )}
              {/* Fica montado enquanto grava (escondido): o texto já escrito não se perde. */}
              <textarea
                id="mensagem"
                ref={campoRef}
                hidden={statusNoCampo}
                value={texto}
                onChange={(e) => {
                  setTexto(e.target.value);
                  if (gravacao.erro) gravacao.limparErro();
                  if (erroRoteiro) setErroRoteiro(null);
                }}
                onKeyDown={aoTeclar}
                maxLength={MAX_CARACTERES}
                rows={1}
                enterKeyHint="enter"
                autoComplete="off"
                placeholder={placeholder}
                className="block max-h-[calc(3lh+3rem)] min-h-12 w-full resize-none overflow-y-auto rounded-[1.5rem] border border-borda-forte bg-fundo px-4 py-[calc((3rem-1lh-2px)/2)] text-base leading-normal text-texto placeholder:text-texto-suave"
              />
            </div>
            <BotaoDoCampo acao={acao} ocupado={ocupado} onGravarOuParar={gravacao.alternar} />
          </div>
          {texto.length >= MOSTRAR_CONTADOR_A_PARTIR_DE && !statusNoCampo && (
            <p className="mt-1 text-right text-texto-suave" aria-live="polite">
              {texto.length} de {MAX_CARACTERES} letras
            </p>
          )}
        </form>
      </div>

      <aside className="hidden w-80 shrink-0 overflow-y-auto border-l border-borda bg-superficie lg:block xl:w-96">
        <PainelCaixa resumo={resumo} erro={erroResumo} onTentarDeNovo={() => void recarregarResumo()} />
      </aside>

      <FolhaExplicarMicrofone
        aberta={gravacao.explicando}
        onContinuar={gravacao.continuar}
        onAgoraNao={gravacao.agoraNao}
      />
      <FolhaLiberarMicrofone aberta={liberando} onFechar={() => setLiberando(false)} />
      <FolhaAcoes
        lancamento={escolhido}
        onFechar={() => setEscolhido(null)}
        onAnular={anular}
        onRestaurar={(l) => restaurar(l)}
        onCorrigir={corrigir}
      />
    </div>
  );
}

/**
 * Preenche o campo com ?frase= (ex.: o botão "Registrar pagamento" dos Fiados
 * leva para "/?frase=Marta pagou "). Só preenche: quem envia é a pessoa.
 */
function FraseDaUrl({ onFrase }: { onFrase: (frase: string) => void }) {
  const frase = useSearchParams().get("frase");
  const aplicada = useRef<string | null>(null);
  useEffect(() => {
    if (!frase || aplicada.current === frase) return;
    aplicada.current = frase;
    onFrase(frase.slice(0, MAX_CARACTERES));
  }, [frase, onFrase]);
  return null;
}
