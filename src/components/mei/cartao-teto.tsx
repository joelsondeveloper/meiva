import { BotaoSecundario } from "@/components/pagina";
import { formatarCentavos } from "@/lib/formatacao";
import { dataCurta, PGMEI, PORTAL_EMPREENDEDOR, TEXTO_SEM_PARAMETROS } from "@/lib/mei/parametros";
import type { SituacaoMei } from "@/lib/mei/servico";
import { textoDaFaixa, type Faixa } from "@/lib/mei/teto";

const COR_DA_BARRA: Record<Faixa, string> = {
  normal: "bg-primaria",
  atencao: "bg-acento",
  passou: "bg-saida",
  passou_muito: "bg-saida",
};

const LINK =
  "-ml-2 inline-flex min-h-12 items-center gap-1 rounded-controle px-2 font-bold text-primaria underline underline-offset-4 transition-colors duration-150 hover:bg-primaria-suave";

/** "R$ 38.200" quando não há centavos; senão "R$ 38.200,50". */
const reais = (c: number) => formatarCentavos(c).replace(/,00$/, "");

/**
 * Limite do MEI no Resumo: ESTIMATIVA pelo que a pessoa anotou. Todos os
 * números vêm dos parâmetros do ano (banco). Sem eles, nenhum número: só
 * "Confira o valor no Portal do Empreendedor". A faixa está sempre escrita
 * (a cor da barra só ajuda).
 */
export function CartaoTeto({ situacao: s }: { situacao: SituacaoMei }) {
  if (s.naoEhMei) {
    return (
      <section aria-labelledby="teto-titulo" className="rounded-apoio border border-borda-forte px-5 py-5">
        <h2 id="teto-titulo" className="text-xl font-bold">
          Limite do MEI
        </h2>
        <p className="mt-2">Pelo cadastro público, o seu CNPJ não está como MEI agora. Por isso não mostro limite nem DAS de MEI.</p>
<div className="mt-4 flex">
          <BotaoSecundario href="/mei">Meu MEI</BotaoSecundario>
        </div>
      </section>
    );
  }

  if (!s.parametros) {
    return (
      <section aria-labelledby="teto-titulo" className="rounded-apoio border border-borda-forte px-5 py-5">
        <h2 id="teto-titulo" className="text-xl font-bold">
          Limite do MEI em {s.ano}
        </h2>
        <p className="mt-2 text-lg">Ainda não tenho os valores oficiais de {s.ano}.</p>
        <a href={PORTAL_EMPREENDEDOR} target="_blank" rel="noopener noreferrer" className={`mt-1 ${LINK}`}>
          {TEXTO_SEM_PARAMETROS}
          <span className="sr-only"> (abre em outra aba)</span>
        </a>
        <div className="mt-4 flex">
          <BotaoSecundario href="/mei">Meu MEI</BotaoSecundario>
        </div>
      </section>
    );
  }

  const p = s.parametros;
  const t = s.teto;
  if (!t) return null;
  const largura = Math.min(100, Math.max(0, t.percentual));
  const alerta = t.faixa !== "normal";

  return (
    <section aria-labelledby="teto-titulo" className="rounded-apoio border border-borda-forte px-5 py-5">
      <h2 id="teto-titulo" className="text-xl font-bold">
        Limite do MEI em {t.ano}
      </h2>
      <p className="mt-2 text-lg">
        <strong className="text-2xl">{reais(t.faturamento)}</strong> de {reais(t.limite)} <strong>({t.percentual}%)</strong>
      </p>
      <div
        className="mt-3 h-3 overflow-hidden rounded-full bg-borda"
        role="img"
        aria-label={`${t.percentual}% do limite`}
      >
        <div className={`h-full rounded-full ${COR_DA_BARRA[t.faixa]}`} style={{ width: `${largura}%` }} />
      </div>
      <p className={`mt-3 ${alerta ? "rounded-apoio bg-fundo px-4 py-3 text-lg font-bold" : ""}`} role={alerta ? "status" : undefined}>
        {textoDaFaixa(t)}
      </p>
      <p className="mt-2 text-texto-suave">
        Estimativa pelo que você anotou.
        {t.proporcional ? ` Limite proporcional: ${t.meses} ${t.meses === 1 ? "mês" : "meses"} de atividade neste ano.` : ""}
        {t.faixa === "normal" && t.falta > 0 ? ` Faltam ${reais(t.falta)}.` : ""}
      </p>
      {s.das !== null && (
        <p className="mt-3">
          DAS do mês: <strong>{formatarCentavos(s.das)}</strong>, vence dia {p.das_dia_vencimento}.{" "}
          <a href={PGMEI} target="_blank" rel="noopener noreferrer" className="font-bold text-primaria underline underline-offset-4">
            Valor exato no PGMEI
            <span className="sr-only"> (abre em outra aba)</span>
          </a>
        </p>
      )}
      <p className="mt-3 text-texto-suave">
        Valores de {p.ano} conferidos em {dataCurta(p.conferido_em)}.{" "}
        <a href={p.fonte_url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">
          Fonte oficial
          <span className="sr-only"> (abre em outra aba)</span>
        </a>
        . Não substitui um contador.
      </p>
      <div className="mt-4 flex">
        <BotaoSecundario href="/mei">Meu MEI</BotaoSecundario>
      </div>
    </section>
  );
}
