import { beforeEach, describe, expect, test, vi } from "vitest";
import type OpenAI from "openai";
import { agente } from "@/lib/agente/agente";
import { RepositorioMemoria } from "@/lib/agente/repositorio-memoria";
import { RepositorioHabilidadesMemoria } from "@/lib/habilidades/repositorio-memoria";
import { criarServicoHabilidades } from "@/lib/habilidades/servico";

type Resposta = OpenAI.Chat.Completions.ChatCompletion;
type Params = OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming;

const texto = (content: string): Resposta =>
  ({ choices: [{ message: { role: "assistant", content }, finish_reason: "stop" }] }) as unknown as Resposta;
const chamar = (...calls: [string, unknown][]): Resposta =>
  ({
    choices: [
      {
        message: {
          role: "assistant",
          content: null,
          tool_calls: calls.map(([name, args], i) => ({
            id: `call_${i}`,
            type: "function",
            function: { name, arguments: JSON.stringify(args) },
          })),
        },
        finish_reason: "tool_calls",
      },
    ],
  }) as unknown as Resposta;

function clienteFalso(...respostas: Resposta[]) {
  const create = vi.fn(async (params: Params) => {
    void params;
    const r = respostas.shift();
    if (!r) throw new Error("sem mais respostas");
    return r;
  });
  return { client: { chat: { completions: { create } } } as unknown as Pick<OpenAI, "chat">, create };
}

const HOJE = "2026-03-10";
const fiadoMarta = {
  lancamentos: [
    { natureza: "venda", valor_centavos: 8000, descricao: "2 blusas", forma_pagamento: "fiado", pessoa: "Marta", data: HOJE },
  ],
};

let habRepo: RepositorioHabilidadesMemoria;
let servico: ReturnType<typeof criarServicoHabilidades>;

beforeEach(async () => {
  habRepo = new RepositorioHabilidadesMemoria("u1");
  servico = criarServicoHabilidades(habRepo, { agora: () => new Date("2026-03-10T18:00:00.000Z") });
  await habRepo.salvarPerfil({ nome: "Ana Paula", segmento: "Roupas", boas_vindas_concluida_em: "2026-03-01T12:00:00.000Z" });
});

describe("agente com habilidades", () => {
  test("o estado das habilidades e o nome vão no contexto de cada mensagem", async () => {
    const { client, create } = clienteFalso(texto("Oi, Ana!"));
    await agente({ mensagens: [{ role: "user", content: "oi" }], dataReferencia: HOJE, repositorio: new RepositorioMemoria(), client, model: "m", habilidades: servico });
    const contexto = String(create.mock.calls[0][0].messages[1].content);
    expect(contexto).toContain(HOJE);
    expect(contexto).toContain("A pessoa se chama Ana");
    expect(contexto).toContain("Ela vende: Roupas.");
    expect(contexto).toContain("## Habilidades da pessoa");
    expect(contexto).toContain("fiado (Fiados): desligada, disponível para sugerir");
  });

  test("sem habilidades (comparador): contexto antigo, só a data", async () => {
    const { client, create } = clienteFalso(texto("ok"));
    await agente({ mensagens: [{ role: "user", content: "oi" }], dataReferencia: HOJE, repositorio: new RepositorioMemoria(), client, model: "m" });
    // A data, e depois o bloco do que está gravado no banco (vazio aqui).
    expect(create.mock.calls[0][0].messages[1].content).toMatch(
      new RegExp(`^Data de referência \\(hoje\\): ${HOJE}\\. Valores sempre em centavos nas ferramentas\\.\\n\\nÚltimos registros gravados \\(fonte: banco`),
    );
    expect(create.mock.calls[0][0].messages[1].content).not.toContain("A pessoa se chama");
  });

  test("fiado desligado: registra o fiado normalmente e sugere a aba depois (cartão, nunca liga)", async () => {
    const repositorio = new RepositorioMemoria();
    const { client } = clienteFalso(
      chamar(["registrar_lancamentos", fiadoMarta]),
      chamar(["sugerir_habilidade", { habilidade: "fiado", motivo: "acabou de anotar o fiado da Marta" }]),
      // Tentativa de empilhar outra sugestão na mesma resposta: o servidor recusa.
      chamar(["sugerir_habilidade", { habilidade: "fiado", motivo: "acabou de anotar o fiado da Marta" }]),
      texto("Anotei o fiado da Marta, R$ 80,00. Quer que eu mostre a aba Fiados para acompanhar quem deve?"),
    );
    const saida = await agente({
      mensagens: [{ role: "user", content: "a marta levou 2 blusas fiado, 80" }],
      dataReferencia: HOJE,
      repositorio,
      client,
      model: "m",
      habilidades: servico,
    });
    expect(repositorio.todos()).toEqual([expect.objectContaining({ forma_pagamento: "fiado", pessoa: "Marta" })]);
    expect(saida.cartao).toMatchObject({ tipo: "sugestao", habilidade: "fiado", resposta: null });
    expect(saida.chamadas[2].resultado).toMatchObject({ sugerido: false });
    expect(await servico.ligada("fiado")).toBe(false);
    expect(habRepo.registro()).toHaveLength(1);
  });

  test("pedido explícito liga e avisa a tela para atualizar as abas", async () => {
    const { client } = clienteFalso(chamar(["ligar_habilidade", { habilidade: "fiado" }]), texto("Pronto, a aba Fiados apareceu."));
    const saida = await agente({ mensagens: [{ role: "user", content: "liga o fiado" }], dataReferencia: HOJE, repositorio: new RepositorioMemoria(), client, model: "m", habilidades: servico });
    expect(saida.habilidadesMudaram).toBe(true);
    expect(await servico.ligada("fiado")).toBe(true);
  });

  test("resposta em texto a uma sugestão vai em respondidas", async () => {
    await servico.sugerir("fiado", "anotou o fiado da Marta", false);
    const { client } = clienteFalso(chamar(["responder_sugestao", { habilidade: "fiado", aceitou: false }]), texto("Tudo bem!"));
    const saida = await agente({ mensagens: [{ role: "user", content: "não precisa" }], dataReferencia: HOJE, repositorio: new RepositorioMemoria(), client, model: "m", habilidades: servico });
    expect(saida.respondidas).toEqual([{ habilidade: "fiado", aceitou: false }]);
    expect(habRepo.registro()[0]).toMatchObject({ resposta: "recusou" });
  });
});
