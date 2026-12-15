import { describe, expect, test } from "vitest";
import {
  blocoDeEstado,
  comIgnoradas,
  comLigada,
  comRecusa,
  comResposta,
  comSugestao,
  estadoDaHabilidade,
  normalizarLinha,
  podeSugerir,
  somarDiasISO,
} from "@/lib/habilidades/regras";
import { linhaNova, PERFIL_NOVO, type Perfil, type RegistroSugestao } from "@/lib/habilidades/tipos";
import { fingirNaoPronta } from "./helpers/catalogo";

// 10/03/2026, 15h em Brasília.
const T0 = "2026-03-10T18:00:00.000Z";
const dias = (n: number, base = T0) => somarDiasISO(base, n);
const perfil = (p: Partial<Perfil> = {}): Perfil => ({ ...PERFIL_NOVO, ...p });
const pedido = (motivo = "ela falou do fiado da Marta agora", extra: Partial<Parameters<typeof podeSugerir>[3]> = {}) => ({
  motivo,
  jaSugeriuNestaResposta: false,
  pendentes: [] as RegistroSugestao[],
  ...extra,
});

describe("estados de uma habilidade", () => {
  test("nova: disponível; ligada: ligada (mesmo com sugestões desligadas)", () => {
    expect(estadoDaHabilidade(perfil(), linhaNova("fiado"), T0)).toEqual({ estado: "disponivel" });
    const ligada = comLigada(linhaNova("fiado"), "menu", T0);
    expect(estadoDaHabilidade(perfil({ sugestoes_ligadas: false }), ligada, T0)).toEqual({ estado: "ligada" });
  });

  test("sugestões desligadas pela pessoa: indisponível", () => {
    expect(estadoDaHabilidade(perfil({ sugestoes_ligadas: false }), linhaNova("fiado"), T0)).toEqual({ estado: "indisponivel" });
  });

  test("1ª recusa: recusada_1 com os dias; pode oferecer de novo uma vez", () => {
    const recusada = comRecusa(comSugestao(linhaNova("fiado"), T0), T0);
    expect(estadoDaHabilidade(perfil(), recusada, dias(5))).toEqual({
      estado: "recusada_1",
      diasDesdeRecusa: 5,
      podeOferecerDeNovo: true,
    });
    const oferecidaDeNovo = comSugestao(recusada, dias(6));
    expect(estadoDaHabilidade(perfil(), oferecidaDeNovo, dias(7))).toMatchObject({ podeOferecerDeNovo: false });
  });

  test("1ª recusa vence em 30 dias: volta a disponível e zera as recusas", () => {
    const recusada = comRecusa(linhaNova("fiado"), T0);
    expect(estadoDaHabilidade(perfil(), recusada, dias(29))).toMatchObject({ estado: "recusada_1" });
    expect(estadoDaHabilidade(perfil(), recusada, dias(30))).toEqual({ estado: "disponivel" });
    expect(normalizarLinha(recusada, dias(30))).toMatchObject({ recusas: 0, ultima_recusa_em: null });
  });

  test("2ª recusa: bloqueada por 60 dias, depois disponível e zerada", () => {
    const uma = comRecusa(linhaNova("fiado"), T0);
    const duas = comRecusa(comSugestao(uma, dias(3)), dias(3));
    expect(duas.recusas).toBe(2);
    expect(duas.bloqueada_ate).toBe(dias(63));
    expect(estadoDaHabilidade(perfil(), duas, dias(62))).toEqual({ estado: "bloqueada", ate: dias(63) });
    // Passou dos 30 dias da recusa, mas o bloqueio de 60 manda.
    expect(estadoDaHabilidade(perfil(), duas, dias(40))).toMatchObject({ estado: "bloqueada" });
    expect(estadoDaHabilidade(perfil(), duas, dias(63))).toEqual({ estado: "disponivel" });
    expect(normalizarLinha(duas, dias(63))).toMatchObject({ recusas: 0, bloqueada_ate: null, ultima_recusa_em: null });
  });

  test("recusa depois de vencida recomeça do zero (não bloqueia direto)", () => {
    const uma = comRecusa(linhaNova("fiado"), T0);
    const outra = comRecusa(uma, dias(31));
    expect(outra).toMatchObject({ recusas: 1, bloqueada_ate: null, ultima_recusa_em: dias(31) });
  });
});

describe("pode sugerir?", () => {
  test("disponível: pode", () => {
    expect(podeSugerir(perfil(), linhaNova("fiado"), T0, pedido())).toEqual({ ok: true });
  });

  test("sem teto diário: várias sugestões no mesmo dia, em respostas diferentes", () => {
    const linha = comSugestao(linhaNova("fiado"), T0);
    // A anterior já foi respondida (aceita/recusada em outra habilidade); nada pendente.
    expect(podeSugerir(perfil(), linhaNova("fiado"), dias(0.01), pedido())).toEqual({ ok: true });
    expect(linha.ultima_sugestao_em).toBe(T0);
  });

  test("no máximo 1 por resposta do agente", () => {
    const r = podeSugerir(perfil(), linhaNova("fiado"), T0, pedido(undefined, { jaSugeriuNestaResposta: true }));
    expect(r).toMatchObject({ ok: false, motivo: expect.stringContaining("uma por resposta") });
  });

  test("com sugestão ainda sem resposta, não sugere outra", () => {
    const pendente: RegistroSugestao = { id: "x", habilidade: "fiado", sugerida_em: T0, resposta: null, respondida_em: null };
    expect(podeSugerir(perfil(), linhaNova("fiado"), T0, pedido(undefined, { pendentes: [pendente] }))).toMatchObject({ ok: false });
  });

  test("ligada, desligadas, pausada e bloqueada: não pode, com motivo para o agente", () => {
    expect(podeSugerir(perfil(), comLigada(linhaNova("fiado"), "menu", T0), T0, pedido())).toMatchObject({ ok: false });
    expect(podeSugerir(perfil({ sugestoes_ligadas: false }), linhaNova("fiado"), T0, pedido())).toMatchObject({
      ok: false,
      motivo: expect.stringContaining("desligou as sugestões"),
    });
    expect(podeSugerir(perfil({ sugestoes_pausadas_em: "2026-03-10" }), linhaNova("fiado"), T0, pedido())).toMatchObject({
      ok: false,
      motivo: expect.stringContaining("até amanhã"),
    });
    const bloqueada = comRecusa(comRecusa(linhaNova("fiado"), T0), T0);
    expect(podeSugerir(perfil(), bloqueada, dias(1), pedido())).toMatchObject({
      ok: false,
      motivo: expect.stringContaining("Bloqueada até 09/05/2026"),
    });
  });

  test("recusada_1: só com motivo concreto, e só uma vez", () => {
    const recusada = comRecusa(comSugestao(linhaNova("fiado"), T0), T0);
    expect(podeSugerir(perfil(), recusada, dias(5), pedido("ajuda"))).toMatchObject({
      ok: false,
      motivo: expect.stringContaining("recusou há 5 dia(s)"),
    });
    expect(podeSugerir(perfil(), recusada, dias(5), pedido())).toEqual({ ok: true });
    const deNovo = comSugestao(recusada, dias(5));
    expect(podeSugerir(perfil(), deNovo, dias(6), pedido())).toMatchObject({
      ok: false,
      motivo: expect.stringContaining("já ofereceu de novo"),
    });
    // Passados 30 dias sem 2ª recusa: disponível de novo.
    expect(podeSugerir(perfil(), deNovo, dias(30), pedido("ajuda"))).toEqual({ ok: true });
  });

  test("habilidade que ainda não está pronta nunca é sugerida", () => {
    const desfazer = fingirNaoPronta("extrato_completo");
    try {
      expect(podeSugerir(perfil(), linhaNova("extrato_completo"), T0, pedido())).toMatchObject({ ok: false });
    } finally {
      desfazer();
    }
  });
});

describe("ignoradas e pausa do dia", () => {
  test("2 ignoradas seguidas pausam até o fim do dia em Brasília", () => {
    const uma = comIgnoradas(perfil(), 1, T0);
    expect(uma).toMatchObject({ ignoradas_seguidas: 1, sugestoes_pausadas_em: null });
    const duas = comIgnoradas(uma, 1, T0);
    expect(duas).toMatchObject({ ignoradas_seguidas: 2, sugestoes_pausadas_em: "2026-03-10" });
    expect(estadoDaHabilidade(duas, linhaNova("fiado"), T0)).toEqual({ estado: "pausada_hoje" });
    // 23h59 em Brasília (02h59 UTC do dia 11): ainda pausada.
    expect(estadoDaHabilidade(duas, linhaNova("fiado"), "2026-03-11T02:59:00.000Z")).toEqual({ estado: "pausada_hoje" });
    // 00h01 em Brasília: volta.
    expect(estadoDaHabilidade(duas, linhaNova("fiado"), "2026-03-11T03:01:00.000Z")).toEqual({ estado: "disponivel" });
  });

  test("responder zera a sequência; no dia seguinte a contagem recomeça", () => {
    const uma = comIgnoradas(perfil(), 1, T0);
    expect(comIgnoradas(comResposta(uma), 1, T0)).toMatchObject({ ignoradas_seguidas: 1, sugestoes_pausadas_em: null });
    const pausada = comIgnoradas(uma, 1, T0);
    const amanha = comIgnoradas(pausada, 1, dias(1));
    expect(amanha).toMatchObject({ ignoradas_seguidas: 1, sugestoes_pausadas_em: "2026-03-10" });
    expect(estadoDaHabilidade(amanha, linhaNova("fiado"), dias(1))).toEqual({ estado: "disponivel" });
  });
});

describe("bloco de estado para o agente", () => {
  const linhas = (fiado = linhaNova("fiado")) =>
    new Map([
      ["fiado" as const, fiado],
      ["extrato_completo" as const, linhaNova("extrato_completo")],
      ["produtos" as const, linhaNova("produtos")],
      ["estoque" as const, linhaNova("estoque")],
      ["contas" as const, linhaNova("contas")],
      ["mei" as const, linhaNova("mei")],
    ]);

  test("disponível, com quando ajuda", () => {
    const bloco = blocoDeEstado(perfil(), linhas(), T0, []);
    expect(bloco).toContain("Sugestões: ligadas (no máximo 1 por resposta).");
    expect(bloco).toContain("fiado (Fiados): desligada, disponível para sugerir");
    expect(bloco).toContain("extrato_completo (Extrato completo): desligada");
    const desfazer = fingirNaoPronta("extrato_completo");
    try {
      // Função que não está pronta não aparece para o agente.
      expect(blocoDeEstado(perfil(), linhas(), T0, [])).not.toContain("extrato_completo");
    } finally {
      desfazer();
    }
  });

  test("recusada há N dias, ligada, desligadas e pendente", () => {
    expect(blocoDeEstado(perfil(), linhas(comRecusa(linhaNova("fiado"), T0)), dias(5), [])).toContain(
      "a pessoa recusou há 5 dia(s). Pode oferecer de novo só 1 vez",
    );
    expect(blocoDeEstado(perfil(), linhas(comLigada(linhaNova("fiado"), "menu", T0)), T0, [])).toContain(
      "fiado (Fiados): ligada; aparece na aba Fiados.",
    );
    expect(blocoDeEstado(perfil({ sugestoes_ligadas: false }), linhas(), T0, [])).toContain("desligadas pela pessoa");
    expect(
      blocoDeEstado(perfil(), linhas(), T0, [{ id: "1", habilidade: "fiado", sugerida_em: T0, resposta: null, respondida_em: null }]),
    ).toContain("Sugestão sem resposta: fiado");
  });
});
