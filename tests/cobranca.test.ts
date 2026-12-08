import { describe, expect, test } from "vitest";
import {
  contaDaPessoa,
  contaEmAberto,
  dataCurta,
  dataLonga,
  linkCabe,
  linkWhatsApp,
  MAX_TAMANHO_LINK,
  montarMensagemCobranca,
  primeiroNome,
  reais,
  type LancamentoDoFiado,
} from "@/lib/fiados/cobranca";

const HOJE = "2026-11-29";

const compra = (data: string, valor: number, descricao = "bolo de pote"): LancamentoDoFiado => ({
  natureza: "venda",
  forma_pagamento: "fiado",
  valor_centavos: valor,
  descricao,
  data,
});

const pagamento = (data: string, valor: number): LancamentoDoFiado => ({
  natureza: "recebimento_fiado",
  forma_pagamento: "pix",
  valor_centavos: valor,
  descricao: "pagou",
  data,
});

const mensagem = (historico: LancamentoDoFiado[], extra: { pessoa?: string; chavePix?: string } = {}) =>
  montarMensagemCobranca({
    pessoa: extra.pessoa ?? "Marta Souza",
    conta: contaDaPessoa(historico),
    hoje: HOJE,
    chavePix: extra.chavePix,
  });

describe("formatação", () => {
  test("valor em reais no formato R$ 145,00, com espaço comum", () => {
    expect(reais(14500)).toBe("R$ 145,00");
    expect(reais(123456)).toBe("R$ 1.234,56");
    expect(reais(5)).toBe("R$ 0,05");
  });

  test("data curta e longa em pt-BR; o ano só aparece se for outro", () => {
    expect(dataCurta("2026-11-05", HOJE)).toBe("05/11");
    expect(dataCurta("2025-12-20", HOJE)).toBe("20/12/2025");
    expect(dataLonga("2026-11-05", HOJE)).toBe("5 de novembro");
    expect(dataLonga("2025-12-20", HOJE)).toBe("20 de dezembro de 2025");
  });
});

describe("primeiro nome", () => {
  test.each([
    ["Marta Souza", "Marta"],
    ["  maria das graças ", "Maria"],
    ["Dona Cida", "Dona Cida"],
    ["seu antônio silva", "Seu Antônio"],
    ["Dona", "Dona"],
    ["Élida", "Élida"],
  ])("%s -> %s", (nome, esperado) => {
    expect(primeiroNome(nome)).toBe(esperado);
  });

  test("fiado sem nome não inventa nome", () => {
    expect(primeiroNome("Sem nome")).toBeNull();
    expect(mensagem([compra("2026-11-20", 1000)], { pessoa: "Sem nome" })).toMatch(/^Oi! Tudo bem\?\n/);
  });
});

describe("mensagem padrão", () => {
  test("cumprimenta, diz o total, desde quando, lista as compras e pergunta quando acerta", () => {
    const texto = mensagem([compra("2026-11-10", 4500, "torta de limão"), compra("2026-11-25", 10000, "encomenda")]);
    expect(texto).toBe(
      [
        "Oi, Marta! Tudo bem?",
        "",
        "Passando para lembrar do fiado: ficou R$ 145,00 em aberto, de 2 compras, desde 10 de novembro.",
        "",
        "• 25/11 · Encomenda · R$ 100,00",
        "• 10/11 · Torta de limão · R$ 45,00",
        "",
        "Quando fica bom para você acertar? Um abraço!",
      ].join("\n"),
    );
  });

  test("singular: uma compra só", () => {
    const texto = mensagem([compra("2026-11-10", 4500)]);
    expect(texto).toContain("ficou R$ 45,00 em aberto, da compra de 10 de novembro.");
    expect(texto).not.toContain("compras");
  });

  test("no máximo um emoji (aqui, nenhum) e nada agressivo", () => {
    const texto = mensagem([compra("2026-11-10", 4500)]);
    expect(texto.match(/\p{Extended_Pictographic}/gu) ?? []).toHaveLength(0);
    expect(texto).not.toMatch(/urgente|atrasad|dívida|cobrança/i);
  });

  test("corta em 5 compras e diz quantas faltam (plural)", () => {
    const sete = Array.from({ length: 7 }, (_, i) => compra(`2026-11-${String(10 + i).padStart(2, "0")}`, 500, `item ${i + 1}`));
    const texto = mensagem(sete);
    expect(texto.match(/^• /gm)).toHaveLength(5);
    expect(texto).toContain("• 16/11 · Item 7 · R$ 5,00");
    expect(texto).not.toContain("Item 2 ");
    expect(texto).toContain("e mais 2 compras");
    expect(texto).toContain("de 7 compras, desde 10 de novembro");
  });

  test("com 6 compras: \"e mais 1 compra\" (singular)", () => {
    const seis = Array.from({ length: 6 }, (_, i) => compra(`2026-11-${10 + i}`, 500));
    expect(mensagem(seis)).toContain("e mais 1 compra\n");
  });

  test("com 5 compras não aparece \"e mais\"", () => {
    const cinco = Array.from({ length: 5 }, (_, i) => compra(`2026-11-${10 + i}`, 500));
    expect(mensagem(cinco)).not.toContain("e mais");
  });

  test("descrição longa é encurtada", () => {
    const texto = mensagem([compra("2026-11-10", 500, "a".repeat(80))]);
    expect(texto).toContain(`• 10/11 · A${"a".repeat(38)}… · R$ 5,00`);
  });
});

describe("pagamentos", () => {
  test("quitam primeiro as compras mais antigas; desde quando é a mais antiga em aberto", () => {
    const historico = [compra("2026-11-01", 3000, "antiga"), compra("2026-11-20", 4000, "nova"), pagamento("2026-11-21", 3000)];
    const conta = contaEmAberto(historico);
    expect(conta.total).toBe(4000);
    expect(conta.compras.map((c) => c.descricao)).toEqual(["nova"]);
    const texto = mensagem(historico);
    expect(texto).toContain("da compra de 20 de novembro");
    expect(texto).not.toContain("Antiga");
    expect(texto).not.toContain("Já descontei");
  });

  test("pagamento parcial aparece como desconto", () => {
    const historico = [compra("2026-11-01", 6000), compra("2026-11-20", 4000), pagamento("2026-11-21", 2000)];
    expect(contaEmAberto(historico)).toMatchObject({ total: 8000, abatido: 2000 });
    const texto = mensagem(historico);
    expect(texto).toContain("ficou R$ 80,00 em aberto, de 2 compras, desde 1 de novembro");
    expect(texto).toContain("Já descontei R$ 20,00 que você pagou.");
  });

  test("lançamento desfeito não conta", () => {
    const historico = [compra("2026-11-01", 6000), { ...compra("2026-11-02", 9900), anulado_em: "2026-11-02T10:00:00Z" }];
    expect(contaEmAberto(historico).total).toBe(6000);
  });
});

describe("chave Pix", () => {
  test("sem chave, não há linha de Pix", () => {
    expect(mensagem([compra("2026-11-10", 4500)])).not.toContain("Pix");
    expect(mensagem([compra("2026-11-10", 4500)], { chavePix: "   " })).not.toContain("Pix");
  });

  test("com chave, a linha vem antes da despedida", () => {
    const texto = mensagem([compra("2026-11-10", 4500)], { chavePix: " doceria@exemplo.com " });
    expect(texto).toContain("\n\nPode pagar por Pix: doceria@exemplo.com\n\nQuando fica bom para você acertar?");
  });
});

describe("link do WhatsApp", () => {
  test("codifica acentos e quebras de linha", () => {
    const link = linkWhatsApp("Oi, Antônia!\nQuando fica bom?");
    expect(link).toBe("https://wa.me/?text=Oi%2C%20Ant%C3%B4nia!%0AQuando%20fica%20bom%3F");
    expect(decodeURIComponent(link.split("text=")[1])).toBe("Oi, Antônia!\nQuando fica bom?");
  });

  test("codifica R$, ·, • e … sem perder nada", () => {
    const texto = mensagem([compra("2026-11-10", 4500, "pão de açúcar")], { chavePix: "+55 11 91234-5678" });
    const link = linkWhatsApp(texto);
    expect(link).not.toMatch(/[\s\n•·…çã]/);
    expect(decodeURIComponent(new URL(link).searchParams.get("text") ?? "")).toBe(texto);
  });

  test("o link nunca passa do teto: corta a lista de compras se precisar", () => {
    const longas = Array.from({ length: 7 }, (_, i) =>
      compra(`2026-11-${10 + i}`, 123456, "ção ".repeat(30)),
    );
    const texto = montarMensagemCobranca({
      pessoa: "Ângela",
      conta: contaDaPessoa(longas),
      hoje: HOJE,
      chavePix: "çãõéí".repeat(15),
      maxTamanhoLink: 1500,
    });
    expect(linkWhatsApp(texto).length).toBeLessThanOrEqual(1500);
    expect(linkCabe(texto, 1500)).toBe(true);
    const listadas = texto.match(/^• /gm)?.length ?? 0;
    expect(listadas).toBeLessThan(5);
    expect(texto).toContain(`e mais ${7 - listadas} compras`);
    expect(texto).toContain("Quando fica bom para você acertar?");
  });

  test("no teto padrão, 5 compras com descrição no limite e chave Pix longa cabem", () => {
    const longas = Array.from({ length: 7 }, (_, i) => compra(`2026-11-${10 + i}`, 123456, "ção ".repeat(30)));
    const texto = montarMensagemCobranca({ pessoa: "Ângela", conta: contaDaPessoa(longas), hoje: HOJE, chavePix: "ç".repeat(77) });
    expect(texto.match(/^• /gm)).toHaveLength(5);
    expect(linkWhatsApp(texto).length).toBeLessThanOrEqual(MAX_TAMANHO_LINK);
  });

  test("texto editado à mão grande demais não cabe", () => {
    expect(linkCabe("á".repeat(400))).toBe(false);
    expect(linkCabe("Oi")).toBe(true);
  });
});
