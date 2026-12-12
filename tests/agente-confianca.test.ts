import { beforeEach, describe, expect, test, vi } from "vitest";
import type OpenAI from "openai";
import { agente, ErroAgente } from "@/lib/agente/agente";
import { FRASE_SEGURA, INSTRUCAO_SEM_FERRAMENTA, ORCAMENTO_MS } from "@/lib/agente/confianca";
import { RepositorioMemoria } from "@/lib/agente/repositorio-memoria";
import { comEstoque } from "@/lib/estoque/com-estoque";
import { RepositorioEstoqueMemoria } from "@/lib/estoque/repositorio-memoria";
import { RepositorioHabilidadesMemoria } from "@/lib/habilidades/repositorio-memoria";
import { criarServicoHabilidades } from "@/lib/habilidades/servico";

/**
 * Confiança do agente: o que ele diz tem que bater com o que está gravado.
 * O modelo é falso e "se comporta mal" de propósito (esquece a ferramenta,
 * afirma sem gravar), com as frases do caso real.
 */

type Resposta = OpenAI.Chat.Completions.ChatCompletion;
type Params = OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming;

const texto = (content: string): Resposta =>
  ({ choices: [{ message: { role: "assistant", content }, finish_reason: "stop" }] }) as unknown as Resposta;
const chamar = (nome: string, args: unknown): Resposta =>
  ({
    choices: [
      {
        message: {
          role: "assistant",
          content: null,
          tool_calls: [{ id: "c1", type: "function", function: { name: nome, arguments: JSON.stringify(args) } }],
        },
        finish_reason: "tool_calls",
      },
    ],
  }) as unknown as Resposta;

const HOJE = "2026-03-10";
const venda = (valor: number) => ({
  lancamentos: [{ natureza: "venda", valor_centavos: valor, descricao: "3 blusas", forma_pagamento: "pix", data: HOJE }],
});

function falso(...respostas: (Resposta | Error)[]) {
  const create = vi.fn(async (params: Params, opcoes?: unknown) => {
    void params;
    void opcoes;
    const r = respostas.shift();
    if (!r) throw new Error("sem mais respostas");
    if (r instanceof Error) throw r;
    return r;
  });
  return { client: { chat: { completions: { create } } } as unknown as Pick<OpenAI, "chat">, create };
}

const valores = (repo: RepositorioMemoria) => repo.todos().filter((l) => !l.anulado_em).map((l) => l.valor_centavos);

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

/** Estado do caso real: a venda de "3 blusas por 50 reais" gravou R$ 50,00. */
async function comVendaDe50() {
  const repositorio = new RepositorioMemoria();
  const { client } = falso(chamar("registrar_lancamentos", venda(5000)), texto("Anotei: 3 blusas, R$ 50,00 no pix."));
  const primeira = await agente({
    mensagens: [{ role: "user", content: "vendi 3 blusas por 50 reais" }],
    dataReferencia: HOJE,
    repositorio,
    client,
    model: "m",
  });
  expect(valores(repositorio)).toEqual([5000]);
  return { repositorio, id: primeira.lancamentosCriados[0].id };
}

const historico = [
  { role: "user" as const, content: "vendi 3 blusas por 50 reais" },
  { role: "assistant" as const, content: "Anotei: 3 blusas, R$ 50,00 no pix." },
  { role: "assistant" as const, content: "Gravado: venda 3 blusas R$ 50,00 no pix (id 00000001)" },
  { role: "user" as const, content: "cada blusa era 50" },
];

describe("BUG 1: afirmar sem gravar", () => {
  test("'cada blusa era 50': o modelo esquece a ferramenta, a trava chama de novo e a correção é gravada", async () => {
    const { repositorio, id } = await comVendaDe50();
    const { client, create } = falso(
      texto("Corrigi: cada blusa era R$ 50,00, total R$ 150,00."), // afirma sem chamar
      chamar("corrigir_lancamento", { id, valor_centavos: 15000 }), // depois da trava, chama
      texto("Corrigi: 3 blusas, R$ 150,00 no total."),
    );
    const saida = await agente({ mensagens: historico, dataReferencia: HOJE, repositorio, client, model: "m" });

    expect(valores(repositorio)).toEqual([15000]);
    expect(saida.resposta).toBe("Corrigi: 3 blusas, R$ 150,00 no total.");
    expect(saida.chamadas.map((c) => c.nome)).toEqual(["corrigir_lancamento"]);
    expect(saida.gravado).toHaveLength(1);
    expect(saida.gravado![0]).toMatch(/^Gravado: correção de 3 blusas: de R\$\s50,00 para R\$\s150,00/);

    // A segunda chamada leva a frase errada do modelo e a instrução exata da trava.
    const msgs = create.mock.calls[1][0].messages;
    const i = msgs.findIndex((m) => m.content === INSTRUCAO_SEM_FERRAMENTA);
    expect(msgs[i - 1]).toEqual({ role: "assistant", content: "Corrigi: cada blusa era R$ 50,00, total R$ 150,00." });
    expect(msgs[i]).toEqual({ role: "user", content: INSTRUCAO_SEM_FERRAMENTA });
    expect(INSTRUCAO_SEM_FERRAMENTA).toBe("Você afirmou uma mudança sem chamar ferramenta. Chame a ferramenta certa agora ou diga que não conseguiu.");
    // A volta de reparo deixa as ferramentas livres.
    expect(create.mock.calls[1][0].tool_choice).toBe("auto");
  });

  test("insiste em afirmar sem gravar: responde a frase segura e o caixa não muda", async () => {
    const { repositorio } = await comVendaDe50();
    const { client, create } = falso(
      texto("Corrigi: total R$ 150,00."),
      texto("Corrigi sim, o total agora é R$ 150,00."),
    );
    const saida = await agente({ mensagens: historico, dataReferencia: HOJE, repositorio, client, model: "m" });

    expect(create).toHaveBeenCalledTimes(2); // UMA nova chamada, não um laço
    expect(saida.resposta).toBe(FRASE_SEGURA);
    expect(saida.resposta).toBe("Não consegui fazer essa mudança. Toque na anotação na lista Hoje e use Corrigir, ou me diga de novo com o valor.");
    expect(saida.gravado).toEqual([]);
    expect(valores(repositorio)).toEqual([5000]);
    expect(console.warn).toHaveBeenCalled();
  });

  test("insistiu: 'Já está no caixa, não vou anotar de novo' sem conferir o banco é barrado", async () => {
    const { repositorio } = await comVendaDe50();
    const { client } = falso(
      texto("Já está no caixa, não vou anotar de novo."),
      texto("Já está no caixa, não vou anotar de novo."),
    );
    const saida = await agente({
      mensagens: [...historico, { role: "assistant", content: "Corrigi: total R$ 150,00." }, { role: "user", content: "não corrigiu, eram 150" }],
      dataReferencia: HOJE,
      repositorio,
      client,
      model: "m",
    });
    expect(saida.resposta).toBe(FRASE_SEGURA);
    expect(valores(repositorio)).toEqual([5000]);
  });

  test("depois da trava, o modelo confere com listar_ultimos e corrige: valor certo e sem mentira", async () => {
    const { repositorio, id } = await comVendaDe50();
    const { client } = falso(
      texto("Já está no caixa, não vou anotar de novo."),
      chamar("listar_ultimos", {}),
      chamar("corrigir_lancamento", { id, valor_centavos: 15000 }),
      texto("O que estava gravado era R$ 50,00. Corrigi para R$ 150,00."),
    );
    const saida = await agente({ mensagens: historico, dataReferencia: HOJE, repositorio, client, model: "m" });
    expect(valores(repositorio)).toEqual([15000]);
    expect(saida.resposta).toContain("R$ 150,00");
  });

  test("falha forçada da ferramenta: dizer que corrigiu é barrado e a nota 'Gravado' não existe", async () => {
    const { repositorio } = await comVendaDe50();
    const { client } = falso(
      chamar("corrigir_lancamento", { id: "00000000-0000-4000-8000-0000000000ff", valor_centavos: 15000 }), // id que não existe
      texto("Corrigi: total R$ 150,00."),
      texto("Corrigi, total R$ 150,00."),
    );
    const saida = await agente({ mensagens: historico, dataReferencia: HOJE, repositorio, client, model: "m" });

    expect(saida.chamadas[0].resultado).toMatchObject({ erro: expect.stringContaining("não existe") });
    expect(saida.resposta).toBe(FRASE_SEGURA);
    expect(saida.gravado).toEqual([]);
    expect(valores(repositorio)).toEqual([5000]);
  });

  test("ferramenta que falha e o modelo admite: resposta honesta passa, sem nota de sucesso", async () => {
    const { repositorio } = await comVendaDe50();
    const { client } = falso(
      chamar("corrigir_lancamento", { id: "00000000-0000-4000-8000-0000000000ff", valor_centavos: 15000 }),
      texto("Não consegui corrigir. Toque na venda na lista Hoje e use Corrigir."),
    );
    const saida = await agente({ mensagens: historico, dataReferencia: HOJE, repositorio, client, model: "m" });
    expect(saida.resposta).toMatch(/^Não consegui corrigir/);
    expect(saida.gravado).toEqual([]);
  });

  test("resposta de quem só conversa (sem afirmar nada) passa direto, sem chamada extra", async () => {
    const { client, create } = falso(texto("Por quanto foi a saia e como o cliente pagou?"));
    const saida = await agente({ mensagens: [{ role: "user", content: "vendi uma saia" }], repositorio: new RepositorioMemoria(), client, model: "m" });
    expect(create).toHaveBeenCalledTimes(1);
    expect(saida.resposta).toBe("Por quanto foi a saia e como o cliente pagou?");
  });

  test("venda normal: nota 'Gravado' com o que foi mesmo gravado", async () => {
    const repositorio = new RepositorioMemoria();
    const { client } = falso(chamar("registrar_lancamentos", venda(5000)), texto("Anotei: 3 blusas, R$ 50,00 no pix."));
    const saida = await agente({ mensagens: [{ role: "user", content: "vendi 3 blusas por 50 reais" }], dataReferencia: HOJE, repositorio, client, model: "m" });
    expect(saida.gravado).toEqual([expect.stringMatching(/^Gravado: venda 3 blusas R\$\s50,00 no pix \(id 00000001\)$/)]);
  });

  test("'já anotei a venda da calça?' com o valor certo (do banco) passa sem chamada extra", async () => {
    const repositorio = new RepositorioMemoria([
      { tipo: "entrada", natureza: "venda", valor_centavos: 12000, descricao: "calça", forma_pagamento: "pix", pessoa: null, data: HOJE },
    ]);
    const { client, create } = falso(texto("Sim, a venda da calça já está no caixa: R$ 120,00 no pix."));
    const saida = await agente({ mensagens: [{ role: "user", content: "já anotei a venda da calça?" }], dataReferencia: HOJE, repositorio, client, model: "m" });
    expect(create).toHaveBeenCalledTimes(1);
    expect(saida.resposta).toContain("R$ 120,00");
  });

  test("'já anotei a venda da calça?' com valor que NÃO bate com o banco é barrado", async () => {
    const repositorio = new RepositorioMemoria([
      { tipo: "entrada", natureza: "venda", valor_centavos: 12000, descricao: "calça", forma_pagamento: "pix", pessoa: null, data: HOJE },
    ]);
    const { client } = falso(texto("Sim, já está no caixa: R$ 150,00."), texto("Já está no caixa: R$ 150,00."));
    const saida = await agente({ mensagens: [{ role: "user", content: "já anotei a venda da calça?" }], dataReferencia: HOJE, repositorio, client, model: "m" });
    expect(saida.resposta).toBe(FRASE_SEGURA);
  });
});

describe("a verdade do banco no contexto", () => {
  test("a cada mensagem vai o bloco com os últimos registros (anulados marcados) e a regra", async () => {
    const repositorio = new RepositorioMemoria([
      { tipo: "entrada", natureza: "venda", valor_centavos: 5000, descricao: "3 blusas", forma_pagamento: "pix", pessoa: null, data: HOJE },
      { tipo: "saida", natureza: "despesa", valor_centavos: 8000, descricao: "gasolina", forma_pagamento: null, pessoa: null, data: HOJE },
    ]);
    await repositorio.anular(repositorio.todos()[1].id);
    const { client, create } = falso(texto("ok"));
    await agente({ mensagens: [{ role: "user", content: "oi" }], dataReferencia: HOJE, repositorio, client, model: "m" });

    const contexto = String(create.mock.calls[0][0].messages[1].content);
    expect(contexto).toContain("Últimos registros gravados (fonte: banco");
    expect(contexto).toMatch(/3 blusas · R\$\s50,00 · pix · ativo/);
    expect(contexto).toMatch(/gasolina · R\$\s80,00 · sem forma · ANULADO/);
    expect(contexto).toContain("listar_ultimos");
  });

  test("no máximo 8 registros", async () => {
    const repositorio = new RepositorioMemoria(
      Array.from({ length: 12 }, (_, i) => ({ tipo: "entrada" as const, natureza: "venda" as const, valor_centavos: 1000 + i, descricao: `item${i}`, forma_pagamento: "pix" as const, pessoa: null, data: HOJE })),
    );
    const { client, create } = falso(texto("ok"));
    await agente({ mensagens: [{ role: "user", content: "oi" }], dataReferencia: HOJE, repositorio, client, model: "m" });
    const contexto = String(create.mock.calls[0][0].messages[1].content);
    expect(contexto.split("\n").filter((l) => l.startsWith("- ")).length).toBe(8);
  });

  test("o prompt manda conferir o bloco e trata 'cada X era Y' como correção da venda", async () => {
    const { SYSTEM_PROMPT_AGENTE: p } = await import("@/lib/agente/prompt");
    expect(p).toContain("fonte: banco");
    expect(p).toMatch(/cada blusa era 50/);
    expect(p).toMatch(/cada um é 30 e não o total/);
    expect(p).toMatch(/eram 4 e não 3/);
    expect(p).toMatch(/corrigir_lancamento com o novo total/);
  });
});

describe("orçamento de tempo", () => {
  test("passou de ~40 s: não chama mais o modelo e diz só o que foi gravado", async () => {
    let agora = 1_000_000;
    const repositorio = new RepositorioMemoria();
    const { client, create } = falso(
      chamar("registrar_lancamentos", venda(5000)),
      texto("Anotei, e corrigi o valor."), // nunca é pedida
    );
    // O relógio salta depois da primeira chamada ao modelo.
    const original = create.getMockImplementation()!;
    create.mockImplementation(async (p, o) => {
      const r = await original(p, o);
      agora += ORCAMENTO_MS + 1_000;
      return r;
    });
    const saida = await agente({
      mensagens: [{ role: "user", content: "vendi 3 blusas por 50" }],
      dataReferencia: HOJE,
      repositorio,
      client,
      model: "m",
      agora: () => agora,
    });

    expect(create).toHaveBeenCalledTimes(1);
    expect(valores(repositorio)).toEqual([5000]);
    expect(saida.resposta).toMatch(/^Fiz isto, mas não consegui terminar: venda 3 blusas R\$\s50,00 no pix/);
    expect(saida.resposta).not.toMatch(/corrigi/i);
    expect(saida.gravado).toHaveLength(1);
  });

  test("estourou o tempo sem gravar nada: não afirma nada", async () => {
    let agora = 0;
    const { client, create } = falso(chamar("listar_ultimos", {}), texto("x"));
    const original = create.getMockImplementation()!;
    create.mockImplementation(async (p, o) => {
      const r = await original(p, o);
      agora += ORCAMENTO_MS + 1;
      return r;
    });
    const saida = await agente({ mensagens: [{ role: "user", content: "oi" }], repositorio: new RepositorioMemoria(), client, model: "m", agora: () => agora });
    expect(saida.resposta).toBe("Demorei demais e não gravei nada. Pode mandar de novo?");
    expect(saida.gravado).toEqual([]);
  });

  test("dentro do orçamento segue normal", async () => {
    const { client, create } = falso(chamar("registrar_lancamentos", venda(5000)), texto("Anotei: R$ 50,00."));
    await agente({ mensagens: [{ role: "user", content: "x" }], dataReferencia: HOJE, repositorio: new RepositorioMemoria(), client, model: "m", agora: () => 5 });
    expect(create).toHaveBeenCalledTimes(2);
  });
});

describe("falha do modelo depois de gravar algo que não é lançamento novo", () => {
  test("entrada de estoque gravada e a IA cai: ErroAgente diz o que foi gravado", async () => {
    const base = new RepositorioMemoria();
    const estoque = new RepositorioEstoqueMemoria(base);
    const habilidades = new RepositorioHabilidadesMemoria("u1");
    const servico = criarServicoHabilidades(habilidades);
    await habilidades.salvarPerfil({ boas_vindas_concluida_em: "2026-03-01T12:00:00.000Z" });
    await servico.ligar("produtos", "pedido");
    await servico.ligar("estoque", "pedido");

    const { client } = falso(
      chamar("registrar_entrada_estoque", { data: HOJE, itens: [{ produto: "blusa", tamanho: "M", quantidade: 10 }] }),
      new Error("timeout do modelo"),
    );
    const erro = await agente({
      mensagens: [{ role: "user", content: "chegaram 10 blusas M" }],
      dataReferencia: HOJE,
      repositorio: comEstoque(base, estoque),
      estoque,
      habilidades: servico,
      client,
      model: "m",
    }).catch((e) => e);

    expect(erro).toBeInstanceOf(ErroAgente);
    expect(erro.lancamentosCriados).toEqual([]);
    expect(erro.escreveu).toBe(true);
    expect(erro.gravado).toEqual([expect.stringMatching(/^Gravado: entrada no estoque/)]);
  });

  test("falha depois de só ler: nada gravado", async () => {
    const { client } = falso(chamar("listar_ultimos", {}), new Error("caiu"));
    const erro = await agente({ mensagens: [{ role: "user", content: "oi" }], repositorio: new RepositorioMemoria(), client, model: "m" }).catch((e) => e);
    expect(erro).toBeInstanceOf(ErroAgente);
    expect(erro.escreveu).toBe(false);
  });
});
