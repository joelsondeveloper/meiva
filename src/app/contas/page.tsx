import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { ListaContas, type ItemConta } from "@/components/contas/lista-contas";
import { HabilidadeDesligada } from "@/components/habilidades/habilidade-desligada";
import { BotaoSecundario, Carregando, Pagina, Vazio } from "@/components/pagina";
import { contextoDaPagina } from "@/lib/auth/pagina";
import { diaPorExtenso, mesDe } from "@/lib/contas/datas";
import type { Ocorrencia } from "@/lib/contas/servico";
import { hojeBR } from "@/lib/datas";

export const metadata: Metadata = {
  title: "Contas do mês",
  description: "As contas que se repetem todo mês: o que vence, o que está atrasado e o que já foi pago.",
};

/**
 * Contas do mês (Mais > Contas do mês). Não é aba própria: as abas têm ordem
 * fixa e pouco espaço no celular, e o que importa no dia (o lembrete) já
 * aparece na Conversa. Aqui é para conferir e pagar com um toque.
 */
export default function PaginaContas() {
  return (
    <Pagina titulo="Contas do mês" voltar={{ href: "/resumo", rotulo: "Voltar ao Resumo" }} descricao="O que vence, o que está atrasado e o que já foi pago.">
      <Suspense fallback={<Carregando texto="Conferindo as suas contas…" />}>
        <ConteudoContas />
      </Suspense>
    </Pagina>
  );
}

const paraTela = (o: Ocorrencia): ItemConta => ({
  contaId: o.conta.id,
  nome: o.conta.nome,
  tipo: o.conta.tipo,
  competencia: o.competencia,
  vence: diaPorExtenso(o.vence),
  valor: o.valor,
  estado: o.estado,
  semParametros: o.semParametros,
  precisaForma: !o.conta.forma_pagamento,
  variavel: o.conta.tipo === "conta" && o.conta.valor_centavos === null,
});

async function ConteudoContas() {
  await connection();
  const ctx = await contextoDaPagina();
  const [contasLigada, meiLigado] = await Promise.all([ctx.habilidades.ligada("contas"), ctx.habilidades.ligada("mei")]);
  if (!contasLigada && !meiLigado) return <HabilidadeDesligada id="contas" />;

  const hoje = hojeBR();
  const mes = mesDe(hoje);
  const todas = (await ctx.contas.ocorrencias(hoje)).filter((o) => (o.conta.tipo === "das" ? meiLigado : contasLigada));
  if (todas.length === 0) {
    return (
      <Vazio
        titulo="Nenhuma conta anotada"
        texto="Conte na Conversa uma conta que se repete, por exemplo: aluguel de 800 todo dia 5. Eu lembro no dia."
        acao={<BotaoSecundario href="/conversa?frase=Todo mês eu pago ">Anotar uma conta</BotaoSecundario>}
      />
    );
  }

  const atrasadas = todas.filter((o) => o.estado === "atrasada");
  // Próxima de cada conta (uma só por conta: a mais perto).
  const vistas = new Set<string>();
  const proximas = todas.filter((o) => {
    if (o.estado === "paga" || o.estado === "atrasada" || vistas.has(o.conta.id)) return false;
    vistas.add(o.conta.id);
    return true;
  });
  const pagas = todas.filter((o) => o.estado === "paga" && mesDe(o.vence) === mes);

  return (
    <ListaContas
      atrasadas={atrasadas.map(paraTela)}
      proximas={proximas.map(paraTela)}
      pagas={pagas.map(paraTela)}
    />
  );
}
