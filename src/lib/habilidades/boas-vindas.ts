import { z } from "zod";
import type { Perfil } from "./tipos";

/**
 * Boas-vindas do primeiro acesso: roteiro fixo do app (não é gerado pela IA:
 * previsível e sem custo), dentro da Conversa, com botões grandes de resposta
 * e o campo de escrita/voz onde faz sentido. Pode parar e continuar depois
 * (boas_vindas_passo) e tem "Pular" sempre à vista. Depois de concluída,
 * nunca mais aparece.
 *
 * Passos (boas_vindas_passo):
 *   1. apresentação ............................ [Entendi]
 *   2. "Como você se chama?" ................... campo (texto ou voz)
 *   3. "O que você vende?" ..................... campo + [Roupas] [Comida] [Outra coisa]
 *   4. "Você costuma vender fiado?" ............ [Sim] [Às vezes] [Não]
 *   5. "Você tem MEI? ... o CNPJ" ............... [Informar CNPJ] [Não tenho MEI] [Depois]
 *      (opcional; a consulta é do servidor e nada dela vai para a IA)
 *   6. "Vamos testar? Me conta uma venda..." ... daqui em diante é o agente normal;
 *      a primeira anotação confirmada conclui as boas-vindas.
 */

export const PASSO_FINAL = 6;
/** Passo do CNPJ (opcional). */
export const PASSO_MEI = 5;

export const ROTEIRO = {
  apresentacao: [
    "Oi! Eu sou a MEIva. Eu anoto o que entra e sai do seu negócio.",
    "Eu não mexo no seu dinheiro, só anoto. Pode falar comigo escrevendo ou por áudio.",
  ],
  nome: "Como você se chama?",
  segmento: (primeiro: string | null) => (primeiro ? `Prazer, ${primeiro}! O que você vende?` : "O que você vende?"),
  fiado: "Você costuma vender fiado, pra pessoa pagar depois?",
  fiadoLigado: "Pronto, liguei os Fiados para você.",
  /** Serve para celular (barra embaixo) e computador (barra ao lado). */
  fiadoLigadoAba: "A aba Fiados apareceu junto com as outras abas.",
  fiadoDesligado: "Tudo bem. Se um dia precisar, é só me pedir.",
  teste: "Vamos testar? Me conta uma venda de hoje, do jeito que você falaria.",
  exemploTeste: "vendi 2 blusas a 40 no pix",
  naoEntendiFiado: "Toque em Sim, Às vezes ou Não.",
  mei: "Você tem MEI? Se quiser, me diga o CNPJ para eu acompanhar o limite de faturamento e o DAS. É opcional.",
  meiDepois: "Tudo bem. Se quiser, me diga o CNPJ depois, em Mais > Meu MEI ou aqui na conversa.",
  meiNaoTem: "Tudo bem. Se um dia abrir o MEI, é só me contar.",
  naoEntendiMei: "Escreva os 14 números do CNPJ, ou toque em Não tenho MEI ou Depois.",
} as const;

export const ATALHOS_SEGMENTO = ["Roupas", "Comida", "Outra coisa"] as const;

export const RESPOSTAS_FIADO = [
  { valor: "sim", rotulo: "Sim" },
  { valor: "as_vezes", rotulo: "Às vezes" },
  { valor: "nao", rotulo: "Não" },
] as const;
export type RespostaFiado = (typeof RESPOSTAS_FIADO)[number]["valor"];

/** Respostas do passo do CNPJ que seguem sem CNPJ (o CNPJ confirmado segue por /api/mei/cnpj/confirmar). */
export const RESPOSTAS_MEI = [
  { valor: "nao_tenho", rotulo: "Não tenho MEI" },
  { valor: "depois", rotulo: "Depois" },
] as const;
export type RespostaMei = (typeof RESPOSTAS_MEI)[number]["valor"];

const Texto = z.string().trim().min(1, "Escreva pelo menos uma letra.").max(200);

export const EntradaBoasVindas = z.discriminatedUnion("acao", [
  z.object({ acao: z.literal("entendi") }),
  z.object({ acao: z.literal("nome"), nome: Texto }),
  z.object({ acao: z.literal("segmento"), segmento: Texto }),
  z.object({ acao: z.literal("fiado"), resposta: z.enum(["sim", "as_vezes", "nao"]) }),
  z.object({ acao: z.literal("mei"), resposta: z.enum(["nao_tenho", "depois"]) }),
  z.object({ acao: z.literal("pular") }),
]);
export type EntradaBoasVindas = z.infer<typeof EntradaBoasVindas>;

/** Passo que cada ação responde. */
const PASSO_DA_ACAO: Record<Exclude<EntradaBoasVindas["acao"], "pular">, number> = {
  entendi: 1,
  nome: 2,
  segmento: 3,
  fiado: 4,
  mei: 5,
};

export const boasVindasConcluidas = (perfil: Perfil) => perfil.boas_vindas_concluida_em !== null;

/** Mostrar as boas-vindas? Só para quem nunca concluiu. */
export const mostrarBoasVindas = (perfil: Perfil) => !boasVindasConcluidas(perfil);

const limpar = (s: string) =>
  s
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[\s"'“”.,!?;:-]+|[\s"'“”.,!?;:-]+$/g, "");

/**
 * Nome a partir do que a pessoa escreveu ou falou: "Meu nome é Ana Paula."
 * vira "Ana Paula". Primeira letra de cada palavra em maiúscula (o áudio
 * costuma vir em minúsculas).
 */
export function limparNome(bruto: string): string {
  let s = limpar(bruto);
  s = s.replace(/^(oi|olá|ola|bom dia|boa tarde|boa noite)[,!.\s]+/i, "");
  s = s.replace(/^(meu nome (é|e)|me chamo|pode me chamar de|eu sou (a|o)|eu sou|sou (a|o)|sou|é|e)\s+/i, "");
  s = limpar(s).slice(0, 80);
  return s
    .split(" ")
    .map((p, i) =>
      i > 0 && /^(da|de|do|das|dos|e)$/i.test(p) ? p.toLowerCase() : p.charAt(0).toUpperCase() + p.slice(1),
    )
    .join(" ");
}

export const primeiroNome = (nome: string | null) => (nome ? (nome.split(" ")[0] ?? null) : null);

/** "Eu vendo roupa feminina" → "roupa feminina". */
export function limparSegmento(bruto: string): string {
  let s = limpar(bruto);
  s = s.replace(/^(eu\s+)?(vendo|trabalho com|mexo com|faço|faco)\s+/i, "");
  s = limpar(s).slice(0, 80);
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** "não tenho", "depois" escritos no passo do CNPJ (null = não entendi). */
export function lerRespostaMei(bruto: string): RespostaMei | null {
  const s = limpar(bruto)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  if (/\b(depois|agora nao|mais tarde|outra hora|pular)\b/.test(s)) return "depois";
  if (/\b(nao tenho|nao sou|nunca tive|sem mei|nao)\b/.test(s)) return "nao_tenho";
  return null;
}

/** Resposta escrita ou falada ao "Você costuma vender fiado?" (null = não deu para entender). */
export function lerRespostaFiado(bruto: string): RespostaFiado | null {
  const s = limpar(bruto)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
  if (/\b(as vezes|de vez em quando|raramente|pouco|depende|algumas vezes)\b/.test(s)) return "as_vezes";
  if (/^(nao|n|nunca|jamais)\b|\bnao (vendo|costumo|uso|faco)\b|\bnunca\b/.test(s)) return "nao";
  if (/^(sim|s|claro|costumo|vendo|uhum|aham|isso|com certeza|bastante|muito)\b|\bvendo sim\b/.test(s)) return "sim";
  return null;
}

export type ResultadoBoasVindas = {
  /** Campos do perfil a gravar (vazio = nada muda). */
  campos: Partial<Perfil>;
  /** Ligar os Fiados (origem boas_vindas). */
  ligarFiado: boolean;
};

/**
 * Próximo estado das boas-vindas. Ação de um passo que já passou (ex.: toque
 * duplo no botão) não muda nada; ação de um passo futuro é recusada. Depois de
 * concluídas, nada muda: elas nunca se repetem.
 */
export function avancarBoasVindas(
  perfil: Perfil,
  entrada: EntradaBoasVindas,
  agora: string,
): ResultadoBoasVindas | { erro: string } {
  const nada = { campos: {}, ligarFiado: false };
  if (boasVindasConcluidas(perfil)) return nada;
  if (entrada.acao === "pular") {
    return { campos: { boas_vindas_concluida_em: agora, boas_vindas_passo: PASSO_FINAL }, ligarFiado: false };
  }

  const passo = PASSO_DA_ACAO[entrada.acao];
  if (passo < perfil.boas_vindas_passo) return nada;
  if (passo > perfil.boas_vindas_passo) return { erro: "Responda a pergunta de agora primeiro." };

  switch (entrada.acao) {
    case "entendi":
      return { campos: { boas_vindas_passo: 2 }, ligarFiado: false };
    case "nome": {
      const nome = limparNome(entrada.nome);
      if (!nome) return { erro: "Escreva o seu nome." };
      return { campos: { nome, boas_vindas_passo: 3 }, ligarFiado: false };
    }
    case "segmento": {
      const segmento = limparSegmento(entrada.segmento);
      if (!segmento) return { erro: "Escreva o que você vende." };
      return { campos: { segmento, boas_vindas_passo: 4 }, ligarFiado: false };
    }
    case "fiado":
      return { campos: { boas_vindas_passo: 5 }, ligarFiado: entrada.resposta !== "nao" };
    case "mei":
      // Com CNPJ confirmado, quem avança é a rota /api/mei/cnpj/confirmar.
      return { campos: { boas_vindas_passo: 6 }, ligarFiado: false };
  }
}

/** A primeira anotação confirmada no passo de teste (ou depois) conclui as boas-vindas. */
export function concluirPelaAnotacao(perfil: Perfil, anotou: boolean, agora: string): Partial<Perfil> | null {
  if (boasVindasConcluidas(perfil) || !anotou) return null;
  return { boas_vindas_concluida_em: agora, boas_vindas_passo: PASSO_FINAL };
}
