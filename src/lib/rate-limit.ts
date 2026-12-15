import { hojeBR } from "@/lib/datas";

/**
 * Rate limits em memória.
 *
 * Limitação conhecida: em serverless cada instância tem seu próprio contador,
 * então o limite real pode ser maior. Para produção com várias instâncias,
 * trocar por um contador compartilhado (ex.: tabela no Supabase ou Upstash).
 */

export type Verificacao = { ok: boolean; tenteEmSegundos: number };

/**
 * Limite por chave (user_id, ou IP na tela de entrar), janela deslizante.
 * `consultar` não gasta cota; `registrar` gasta; `verificar` faz os dois
 * (só registra se estiver liberado).
 */
export function criarRateLimit({ limite, janelaMs }: { limite: number; janelaMs: number }) {
  const acessos = new Map<string, number[]>();

  const recentesDe = (chave: string, agora: number) => {
    const recentes = (acessos.get(chave) ?? []).filter((t) => agora - t < janelaMs);
    acessos.set(chave, recentes);
    return recentes;
  };

  const consultar = (chave: string, agora: number = Date.now()): Verificacao => {
    const recentes = recentesDe(chave, agora);
    return recentes.length >= limite
      ? { ok: false, tenteEmSegundos: Math.ceil((recentes[0] + janelaMs - agora) / 1000) }
      : { ok: true, tenteEmSegundos: 0 };
  };

  const registrar = (chave: string, agora: number = Date.now()) => {
    recentesDe(chave, agora).push(agora);
    // Faxina ocasional para o Map não crescer para sempre.
    if (acessos.size > 10_000) {
      for (const [k, ts] of acessos) if (ts.every((t) => agora - t >= janelaMs)) acessos.delete(k);
    }
  };

  return {
    consultar,
    registrar,
    verificar(chave: string, agora: number = Date.now()): Verificacao {
      const v = consultar(chave, agora);
      if (v.ok) registrar(chave, agora);
      return v;
    },
    limpar() {
      acessos.clear();
    },
  };
}

/** Segundos de `agora` até a próxima meia-noite de Brasília. */
export function segundosAteMeiaNoiteBR(agora: number = Date.now()): number {
  const [ano, mes, dia] = hojeBR(new Date(agora)).split("-").map(Number);
  // Brasília é UTC-3 o ano todo (sem horário de verão desde 2019): 00:00 BRT = 03:00 UTC.
  const meiaNoite = Date.UTC(ano, mes - 1, dia + 1, 3, 0, 0);
  return Math.max(1, Math.ceil((meiaNoite - agora) / 1000));
}

/** IP do cliente atrás de proxy (Vercel preenche x-forwarded-for). */
export function ipDaRequisicao(request: Request): string {
  const encaminhado = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return encaminhado || request.headers.get("x-real-ip")?.trim() || "desconhecido";
}

/*
 * Limites curtos (rajada), por PESSOA (user_id), não por IP: várias pessoas
 * podem dividir o mesmo IP (Wi-Fi da feira, operadora), e uma pessoa troca de
 * IP o tempo todo no celular. O limite do dia fica em cotas.ts (no banco).
 */

/** POST /api/interpret: 60 mensagens a cada 10 minutos por pessoa. */
export const rateLimitInterpret = criarRateLimit({ limite: 60, janelaMs: 10 * 60 * 1000 });

/** POST /api/transcrever: 60 áudios a cada 10 minutos por pessoa. */
export const rateLimitTranscrever = criarRateLimit({ limite: 60, janelaMs: 10 * 60 * 1000 });

/** POST /api/lancamentos/:id/desfazer: 30 a cada 10 minutos por pessoa. */
export const rateLimitDesfazer = criarRateLimit({ limite: 30, janelaMs: 10 * 60 * 1000 });

/** POST /api/lancamentos/:id/restaurar: 30 a cada 10 minutos por pessoa. */
export const rateLimitRestaurar = criarRateLimit({ limite: 30, janelaMs: 10 * 60 * 1000 });

/** POST /api/lancamentos/:id/corrigir: 30 a cada 10 minutos por pessoa. */
export const rateLimitCorrigir = criarRateLimit({ limite: 30, janelaMs: 10 * 60 * 1000 });

/**
 * Pedir código na tela /entrar: 8 pedidos a cada 10 minutos por IP (ainda não
 * há pessoa logada). Freia quem tenta descobrir quais e-mails estão na lista.
 */
export const rateLimitCodigo = criarRateLimit({ limite: 8, janelaMs: 10 * 60 * 1000 });

/** Tentativas de código na tela /convite: 10 a cada 10 minutos por pessoa. Freia quem tenta adivinhar códigos. */
export const rateLimitConvite = criarRateLimit({ limite: 10, janelaMs: 10 * 60 * 1000 });

/** Botões da tela Produtos e das perguntas de estoque no chat: 200 a cada 10 minutos por pessoa. */
export const rateLimitProdutos = criarRateLimit({ limite: 200, janelaMs: 10 * 60 * 1000 });

/*
 * "Começar do zero" e "Apagar minha conta": raros e sem volta, 3 por hora por
 * pessoa.
 */
export const rateLimitZerar = criarRateLimit({ limite: 3, janelaMs: 60 * 60 * 1000 });
export const rateLimitApagarConta = criarRateLimit({ limite: 3, janelaMs: 60 * 60 * 1000 });

const json429 = (mensagem: string, tenteEmSegundos: number) =>
  Response.json(
    { error: mensagem },
    { status: 429, headers: { "retry-after": String(tenteEmSegundos) } },
  );

/** 429 do limite curto, em português, com Retry-After. */
export function respostaLimiteExcedido(tenteEmSegundos: number, oQue = "requisições"): Response {
  const minutos = Math.max(1, Math.ceil(tenteEmSegundos / 60));
  return json429(
    `Muitas ${oQue} em pouco tempo. Espere ${minutos} minuto${minutos > 1 ? "s" : ""} e tente de novo.`,
    tenteEmSegundos,
  );
}

/**
 * Boas-vindas, ligar/desligar funções, responder sugestões e preferências:
 * 60 a cada 10 minutos por pessoa (toques de botão, nada caro).
 */
export const rateLimitHabilidades = criarRateLimit({ limite: 60, janelaMs: 10 * 60 * 1000 });

/**
 * POST /api/mei/cnpj (consulta pública do CNPJ): 10 a cada 10 minutos por
 * pessoa. Baixo de propósito: as APIs abertas são de graça e compartilhadas.
 */
export const rateLimitCnpj = criarRateLimit({ limite: 10, janelaMs: 10 * 60 * 1000 });
