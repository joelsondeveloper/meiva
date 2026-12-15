import { BotaoSecundario } from "@/components/pagina";
import { diaPorExtenso } from "@/lib/contas/datas";
import type { ResumoContas } from "@/lib/contas/resumo";
import { formatarCentavos } from "@/lib/formatacao";

export const DICA_SEM_CONTAS = "Diga na Conversa: pago aluguel de 500 todo dia 10";

const valorDa = (r: ResumoContas) => {
  const o = r.proxima!;
  if (o.valor !== null) return formatarCentavos(o.valor);
  return o.semParametros ? "confira no Portal" : "valor muda";
};

/**
 * Resumo > "Contas do mês": a próxima conta e quantas faltam pagar, com o
 * caminho grande para a tela de contas (público 60+: nada escondido no Mais).
 * Só aparece com a função Contas do mês ligada.
 */
export function CartaoContasMes({ resumo }: { resumo: ResumoContas }) {
  const r = resumo;
  return (
    <section aria-labelledby="contas-mes-titulo" className="rounded-apoio border border-borda-forte px-5 py-5">
      <h2 id="contas-mes-titulo" className="text-xl font-bold">
        Contas do mês
      </h2>
      {r.vazio ? (
        <p className="mt-2 text-lg">{DICA_SEM_CONTAS}</p>
      ) : (
        <>
          {r.proxima ? (
            <p className="mt-2 text-lg">
              Próxima: <strong>{r.proxima.conta.nome}</strong>, {diaPorExtenso(r.proxima.vence)}, <strong>{valorDa(r)}</strong>.
            </p>
          ) : (
            <p className="mt-2 text-lg">Nenhuma conta para vencer.</p>
          )}
          <p className="mt-2 text-texto-suave">
            {r.faltamNoMes === 0
              ? "Tudo pago neste mês."
              : `${r.faltamNoMes} ${r.faltamNoMes === 1 ? "falta" : "faltam"} pagar neste mês.`}
          </p>
          {r.atrasadas > 0 && (
            <p className="mt-2 font-bold text-saida">
              {r.atrasadas} {r.atrasadas === 1 ? "conta atrasada" : "contas atrasadas"}.
            </p>
          )}
        </>
      )}
      <div className="mt-4 flex">
        <BotaoSecundario href="/contas">Ver contas</BotaoSecundario>
      </div>
    </section>
  );
}
