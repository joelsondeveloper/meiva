import { IconeMaisAcoes, IconeDesfazer } from "@/components/icones";
import { LinhaLancamento, SeloAnulado } from "@/components/lancamento/linha";
import { Valor } from "@/components/valor";
import { formatarCentavos } from "@/lib/formatacao";
import type { LancamentoSalvo } from "@/lib/lancamentos/tipos";

const hora = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });

export function horaDoLancamento(l: Pick<LancamentoSalvo, "created_at">): string | null {
  const data = new Date(l.created_at);
  return Number.isNaN(data.getTime()) ? null : hora.format(data);
}

/**
 * Do mais antigo para o mais novo, como um extrato. Um corrigido herda o
 * created_at do antigo: o anulado vem primeiro e o novo logo abaixo.
 */
export function ordenarDoDia(lancamentos: readonly LancamentoSalvo[]): LancamentoSalvo[] {
  return [...lancamentos].sort(
    (a, b) =>
      a.created_at.localeCompare(b.created_at) || Number(Boolean(b.anulado_em)) - Number(Boolean(a.anulado_em)),
  );
}

/** "pudim, R$ 50,00, às 09:12" — o nome do lançamento para leitor de tela. */
export function nomeDoLancamento(l: LancamentoSalvo): string {
  const h = horaDoLancamento(l);
  return `${l.descricao}, ${formatarCentavos(l.valor_centavos)}${h ? `, às ${h}` : ""}`;
}

type Props = {
  lancamentos: LancamentoSalvo[];
  /** Saldo de hoje (o que entrou menos o que saiu), ou null enquanto carrega. */
  saldoDoDia: number | null;
  /** Id com uma ação em andamento (bloqueia os botões dele). */
  ocupado: string | null;
  onAbrir: (l: LancamentoSalvo) => void;
  onRestaurar: (l: LancamentoSalvo) => void;
};

/**
 * Extrato de hoje, no topo da Conversa: separador "Hoje" (como num chat) e
 * as linhas do dia (como num extrato de banco), com hora, o que foi, como e o
 * valor com sinal e ícone. Tocar na linha ou no "⋯" abre as ações. Anulados
 * ficam riscados, em cinza, com "Restaurar".
 */
export function ExtratoHoje({ lancamentos, saldoDoDia, ocupado, onAbrir, onRestaurar }: Props) {
  const linhas = ordenarDoDia(lancamentos);
  const quantos = linhas.filter((l) => !l.anulado_em).length;

  return (
    <section aria-labelledby="extrato-hoje" className="flex flex-col">
      <Separador id="extrato-hoje">Hoje</Separador>
      <p className="sr-only">
        {quantos === 1 ? "1 anotação hoje." : `${quantos} anotações hoje.`} Toque numa linha para anular ou corrigir.
      </p>
      <ul className="divide-y divide-borda">
        {linhas.map((l) => (
          <LinhaComAcoes key={l.id} lancamento={l} ocupado={ocupado} onAbrir={onAbrir} onRestaurar={onRestaurar} />
        ))}
      </ul>
      {saldoDoDia !== null && (
        <p className="flex flex-wrap items-baseline justify-between gap-x-3 border-t border-dashed border-borda-forte py-3">
          <span className="text-texto-suave">Saldo do dia</span>
          <Valor centavos={saldoDoDia} className={`text-lg font-bold ${saldoDoDia < 0 ? "text-saida" : ""}`} />
        </p>
      )}
    </section>
  );
}

/**
 * Uma linha do extrato (de hoje e completo): tocar na linha ou no "⋯" abre a
 * folha de ações; anulada fica riscada com "Restaurar".
 */
export function LinhaComAcoes({
  lancamento: l,
  ocupado,
  onAbrir,
  onRestaurar,
}: {
  lancamento: LancamentoSalvo;
  ocupado: string | null;
  onAbrir: (l: LancamentoSalvo) => void;
  onRestaurar: (l: LancamentoSalvo) => void;
}) {
  const anulado = Boolean(l.anulado_em);
  const nome = nomeDoLancamento(l);
  return (
    <li
      // A linha toda abre as ações com um toque (atalho para o dedo e o mouse).
      // Quem usa teclado ou leitor de tela tem o botão "⋯" (ou "Restaurar"), que faz o mesmo.
      onClick={() => onAbrir(l)}
      className="-mx-2 cursor-pointer px-2 transition-colors duration-150 hover:bg-superficie"
    >
      <LinhaLancamento
        lancamento={l}
        hora={horaDoLancamento(l)}
        riscado={anulado}
        rotuloRiscado={<SeloAnulado />}
        // Embaixo do valor (e não numa coluna à direita): em 320px a descrição precisa da largura.
        acao={
          anulado ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onRestaurar(l);
              }}
              disabled={ocupado !== null}
              aria-label={`Restaurar: ${nome}`}
              className="-mr-2 -mb-2 flex min-h-12 items-center gap-1 rounded-controle px-2 font-bold text-primaria transition-colors duration-150 hover:bg-primaria-suave disabled:cursor-wait"
            >
              <IconeDesfazer className="size-5" />
              {ocupado === l.id ? "Restaurando…" : "Restaurar"}
            </button>
          ) : (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onAbrir(l);
              }}
              aria-haspopup="dialog"
              aria-label={`Ações: ${nome}`}
              className="-mr-3 -mb-2 flex size-12 items-center justify-center rounded-controle text-texto-suave transition-colors duration-150 hover:bg-primaria-suave hover:text-texto"
            >
              <IconeMaisAcoes />
            </button>
          )
        }
      />
    </li>
  );
}

/** Separador de data, como nos apps de conversa: rótulo centralizado entre dois traços. */
export function Separador({ id, children }: { id?: string; children: string }) {
  return (
    <h2 id={id} className="flex items-center gap-3 py-2 text-texto-suave">
      <span aria-hidden="true" className="h-px flex-1 bg-borda" />
      <span className="rounded-full border border-borda bg-superficie px-3 font-bold">{children}</span>
      <span aria-hidden="true" className="h-px flex-1 bg-borda" />
    </h2>
  );
}
