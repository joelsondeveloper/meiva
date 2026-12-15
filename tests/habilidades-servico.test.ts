import { beforeEach, describe, expect, test, vi } from "vitest";
import { RepositorioMemoria } from "@/lib/agente/repositorio-memoria";
import { executarFerramenta, type ContextoFerramentas } from "@/lib/agente/ferramentas";
import { RepositorioHabilidadesMemoria } from "@/lib/habilidades/repositorio-memoria";
import { somarDiasISO } from "@/lib/habilidades/regras";
import { criarServicoHabilidades } from "@/lib/habilidades/servico";
import type { RepositorioHabilidades } from "@/lib/habilidades/tipos";
import { fingirNaoPronta } from "./helpers/catalogo";

const T0 = "2026-03-10T18:00:00.000Z"; // 15h em Brasília
let agora = T0;
let repo: RepositorioHabilidadesMemoria;
let servico: ReturnType<typeof criarServicoHabilidades>;

const avancar = (dias: number) => {
  agora = somarDiasISO(agora, dias);
};
const minutos = (n: number) => {
  agora = new Date(Date.parse(agora) + n * 60_000).toISOString();
};

beforeEach(() => {
  agora = T0;
  repo = new RepositorioHabilidadesMemoria("u1");
  servico = criarServicoHabilidades(repo, { agora: () => new Date(agora) });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

/** Uma "resposta do agente": cada uma pode sugerir no máximo uma vez. */
async function respostaComSugestao(motivo = "falou do fiado da Marta agora") {
  return servico.sugerir("fiado", motivo, false);
}
/** A pessoa manda outra mensagem: o que estava pendente antes vira "ignorou". */
async function proximaMensagem() {
  minutos(1);
  return servico.fecharIgnoradas(agora);
}

describe("serviço de habilidades", () => {
  test("conta nova: perfil novo, nada ligado, sem selo", async () => {
    const v = await servico.visao();
    expect(v.legado).toBe(false);
    expect(v.perfil).toMatchObject({ boas_vindas_concluida_em: null, boas_vindas_passo: 1, sugestoes_ligadas: true });
    expect(v.habilidades).toEqual([
      expect.objectContaining({ id: "fiado", ligada: false, novo: false, aba: { href: "/fiados", rotulo: "Fiados" } }),
      // Sem aba própria: nunca ganha o selo "Novo".
      expect.objectContaining({ id: "extrato_completo", ligada: false, novo: false, aba: null }),
      expect.objectContaining({ id: "produtos", ligada: false, novo: false, aba: { href: "/produtos", rotulo: "Produtos" } }),
      expect.objectContaining({ id: "estoque", ligada: false, novo: false, aba: null }),
      expect.objectContaining({ id: "contas", ligada: false, novo: false, aba: null }),
      expect.objectContaining({ id: "mei", ligada: false, novo: false, aba: null }),
    ]);
  });

  test("sugerir só registra (nunca liga) e grava ultima_sugestao_em e o log", async () => {
    const r = await respostaComSugestao();
    expect(r).toMatchObject({ ok: true, sugestao: { habilidade: "fiado", resposta: null } });
    expect(await servico.ligada("fiado")).toBe(false);
    expect((await repo.listar())[0]).toMatchObject({ ultima_sugestao_em: T0 });
    expect(repo.registro()).toHaveLength(1);
  });

  test("aceitar pelo botão liga com origem sugestao e mostra o selo Novo até abrir a aba", async () => {
    await respostaComSugestao();
    await servico.responder("fiado", true);
    expect((await repo.listar())[0]).toMatchObject({ ligada: true, origem: "sugestao" });
    expect(repo.registro()[0]).toMatchObject({ resposta: "aceitou" });
    expect((await servico.visao()).habilidades[0]).toMatchObject({ ligada: true, novo: true });
    await servico.marcarAbaAberta("fiado");
    expect((await servico.visao()).habilidades[0]).toMatchObject({ novo: false });
  });

  test("sem teto diário: depois de responder, pode sugerir de novo no mesmo dia", async () => {
    await respostaComSugestao();
    await servico.responder("fiado", false);
    await proximaMensagem();
    // Recusada: só com motivo concreto, uma vez.
    expect(await respostaComSugestao()).toMatchObject({ ok: true });
  });

  test("no máximo 1 sugestão por resposta", async () => {
    expect(await servico.sugerir("fiado", "motivo concreto da conversa", true)).toMatchObject({ ok: false });
  });

  test("2 ignoradas seguidas pausam até o fim do dia; no dia seguinte voltam", async () => {
    await respostaComSugestao();
    expect(await proximaMensagem()).toBe(1);
    expect(repo.registro()[0]).toMatchObject({ resposta: "ignorou" });
    expect(await respostaComSugestao()).toMatchObject({ ok: true });
    expect(await proximaMensagem()).toBe(1);
    expect((await servico.visao()).perfil).toMatchObject({ ignoradas_seguidas: 2, sugestoes_pausadas_em: "2026-03-10" });
    expect(await respostaComSugestao()).toMatchObject({ ok: false, motivo: expect.stringContaining("até amanhã") });
    expect(await servico.contextoParaAgente()).toMatchObject({ bloco: expect.stringContaining("pausadas até amanhã") });

    avancar(1);
    expect(await respostaComSugestao()).toMatchObject({ ok: true });
  });

  test("responder no meio quebra a sequência de ignoradas", async () => {
    await respostaComSugestao();
    await proximaMensagem();
    await respostaComSugestao();
    await servico.responder("fiado", false); // respondeu em texto
    await proximaMensagem();
    expect((await servico.visao()).perfil).toMatchObject({ ignoradas_seguidas: 0, sugestoes_pausadas_em: null });
  });

  test("sugestão feita nesta mensagem não é marcada como ignorada no fim dela", async () => {
    const inicio = agora;
    minutos(0.5);
    await respostaComSugestao();
    expect(await servico.fecharIgnoradas(inicio)).toBe(0);
  });

  test("2ª recusa bloqueia 60 dias; pedido explícito liga mesmo assim", async () => {
    await respostaComSugestao();
    await servico.responder("fiado", false);
    avancar(2);
    await respostaComSugestao("anotou fiado do João e perguntou quem deve");
    await servico.responder("fiado", false);
    avancar(1);
    expect(await respostaComSugestao("motivo bem concreto da conversa")).toMatchObject({
      ok: false,
      motivo: expect.stringContaining("recusou esta sugestão 2 vezes"),
    });
    avancar(59); // dia 62: 60 dias depois da 2ª recusa (dia 2)
    expect(await respostaComSugestao()).toMatchObject({ ok: true });
    await servico.responder("fiado", false);
    // Bloqueio é só para sugerir.
    expect(await servico.ligar("fiado", "pedido")).toEqual({ jaEstava: false, junto: [] });
    expect((await repo.listar())[0]).toMatchObject({ ligada: true, origem: "pedido" });
  });

  test("sugestões desligadas: nenhuma sugestão; religar tira a pausa", async () => {
    await servico.definirSugestoes(false);
    expect(await respostaComSugestao()).toMatchObject({ ok: false, motivo: expect.stringContaining("desligou") });
    await servico.definirSugestoes(true);
    expect(await respostaComSugestao()).toMatchObject({ ok: true });
  });

  test("desligar só esconde: a linha fica, com origem e data", async () => {
    await servico.ligar("fiado", "menu");
    await servico.desligar("fiado");
    expect((await repo.listar())[0]).toMatchObject({ ligada: false, origem: "menu", ligada_em: T0 });
    expect(await servico.desligar("fiado")).toEqual({ jaEstava: true, junto: [] });
  });

  test("modo de segurança: sem as tabelas, tudo pronto ligado, sem boas-vindas, sem gravar", async () => {
    const quebrado: RepositorioHabilidades = {
      ...repo,
      lerPerfil: async () => {
        throw new Error('relation "perfil_usuario" does not exist');
      },
      listar: async () => [],
      pendentes: async () => [],
    } as unknown as RepositorioHabilidades;
    const s = criarServicoHabilidades(quebrado);
    const v = await s.visao();
    expect(v.legado).toBe(true);
    expect(v.perfil.boas_vindas_concluida_em).not.toBeNull();
    expect(v.perfil.sugestoes_ligadas).toBe(false);
    // Só o que já existia antes das habilidades: as funções novas dependem das tabelas.
    expect(v.habilidades.filter((h) => h.ligada).map((h) => h.id)).toEqual(["fiado", "extrato_completo"]);
    expect(v.habilidades.some((h) => h.novo)).toBe(false);
    await expect(s.ligar("fiado", "menu")).rejects.toThrow("ainda não estão disponíveis");
    expect(await s.fecharIgnoradas(T0)).toBe(0);
  });
});

describe("ferramentas de habilidade do agente", () => {
  const ctx = (sugeriu = false): ContextoFerramentas => ({
    repo: new RepositorioMemoria(),
    hoje: "2026-03-10",
    habilidades: { servico, resposta: { sugeriu } },
  });
  const exec = (nome: string, args: unknown, c = ctx()) => executarFerramenta(nome, JSON.stringify(args), c);

  test("sugerir_habilidade devolve o cartão; a segunda na mesma resposta é recusada", async () => {
    const c = ctx();
    const r1 = await exec("sugerir_habilidade", { habilidade: "fiado", motivo: "anotou o fiado da Marta" }, c);
    expect(r1.resultado).toMatchObject({ sugerido: true });
    expect(r1.efeitos.cartao).toMatchObject({ tipo: "sugestao", habilidade: "fiado", nome: "Fiados", resposta: null });
    expect(c.habilidades?.resposta.sugeriu).toBe(true);
    const r2 = await exec("sugerir_habilidade", { habilidade: "fiado", motivo: "anotou o fiado da Marta" }, c);
    expect(r2.resultado).toMatchObject({ sugerido: false, motivo: expect.stringContaining("uma por resposta") });
    expect(r2.efeitos.cartao).toBeUndefined();
  });

  test("habilidade que não está pronta nem aparece como opção", async () => {
    const desfazer = fingirNaoPronta("extrato_completo");
    try {
      const r = await exec("sugerir_habilidade", { habilidade: "extrato_completo", motivo: "quer ver o mês" });
      // Recusa (o schema real nem lista a função; aqui o serviço barra): nada sugerido, nada registrado.
      expect(r.resultado).toMatchObject({ erro: expect.any(String) });
      expect(r.efeitos.cartao).toBeUndefined();
      expect(repo.registro()).toHaveLength(0);
    } finally {
      desfazer();
    }
  });

  test("responder_sugestao (texto/voz) usa a mesma lógica dos botões", async () => {
    await exec("sugerir_habilidade", { habilidade: "fiado", motivo: "anotou o fiado da Marta" });
    const r = await exec("responder_sugestao", { habilidade: "fiado", aceitou: true });
    expect(r.resultado).toMatchObject({ ligada: true, onde: "na aba Fiados" });
    expect(r.efeitos).toMatchObject({ habilidadesMudaram: true, respondida: { habilidade: "fiado", aceitou: true } });
    expect((await repo.listar())[0]).toMatchObject({ ligada: true, origem: "sugestao" });
  });

  test("ligar_habilidade: pedido explícito liga em qualquer estado, com origem pedido", async () => {
    await servico.definirSugestoes(false);
    const r = await exec("ligar_habilidade", { habilidade: "fiado" });
    expect(r.resultado).toMatchObject({ ligada: true, ja_estava: false, onde: "na aba Fiados" });
    expect(r.efeitos.habilidadesMudaram).toBe(true);
    expect((await repo.listar())[0]).toMatchObject({ origem: "pedido" });
  });

  test("desligar_habilidade pede confirmação antes", async () => {
    await servico.ligar("fiado", "menu");
    const pergunta = await exec("desligar_habilidade", { habilidade: "fiado", confirmado: false });
    expect(pergunta.resultado).toMatchObject({
      desligada: false,
      pergunte: "Vou esconder os Fiados. Os registros ficam guardados. Confirma?",
    });
    expect(await servico.ligada("fiado")).toBe(true);
    const feito = await exec("desligar_habilidade", { habilidade: "fiado", confirmado: true });
    expect(feito.resultado).toMatchObject({ desligada: true });
    expect(await servico.ligada("fiado")).toBe(false);
  });

  test("parar_sugestoes e voltar_sugestoes", async () => {
    await exec("parar_sugestoes", {});
    expect((await servico.visao()).perfil.sugestoes_ligadas).toBe(false);
    await exec("voltar_sugestoes", {});
    expect((await servico.visao()).perfil.sugestoes_ligadas).toBe(true);
  });

  test("mostrar_habilidades funciona com sugestões desligadas e com função bloqueada", async () => {
    await respostaComSugestao();
    await servico.responder("fiado", false);
    await respostaComSugestao("motivo concreto da conversa");
    await servico.responder("fiado", false);
    await servico.definirSugestoes(false);
    const r = await exec("mostrar_habilidades", {});
    expect(r.efeitos.cartao).toEqual({
      tipo: "habilidades",
      itens: [
        { id: "fiado", nome: "Fiados", frase: expect.any(String), ligada: false },
        { id: "extrato_completo", nome: "Extrato completo", frase: expect.any(String), ligada: false },
        { id: "produtos", nome: "Produtos e preços", frase: expect.any(String), ligada: false },
        { id: "estoque", nome: "Estoque", frase: expect.any(String), ligada: false, precisa: "precisa de Produtos e preços" },
        { id: "contas", nome: "Contas do mês", frase: expect.any(String), ligada: false },
        { id: "mei", nome: "MEI em dia", frase: expect.any(String), ligada: false },
      ],
    });
    // Não conta como sugestão.
    expect(repo.registro()).toHaveLength(2);
  });

  test("sem contexto de habilidades (comparador de modelos): erro curto, sem derrubar", async () => {
    const r = await executarFerramenta("mostrar_habilidades", "{}", { repo: new RepositorioMemoria(), hoje: "2026-03-10" });
    expect(r.resultado).toMatchObject({ erro: expect.stringContaining("não estão disponíveis") });
  });
});
