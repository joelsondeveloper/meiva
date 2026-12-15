"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { BOTAO_CHEIO, BOTAO_CONTORNO } from "@/components/habilidades/botao-ligar";
import { IconeCerto } from "@/components/icones";
import { desfazerLancamento, ErroApi, textoDoErro } from "@/lib/chat/api";
import { lerReais, pagarContaApi } from "@/lib/contas/cliente";
import type { EstadoOcorrencia } from "@/lib/contas/servico";
import { FORMAS_CONTA, ROTULO_FORMA, type FormaConta } from "@/lib/contas/tipos";
import { formatarCentavos } from "@/lib/formatacao";
import { PGMEI, PORTAL_EMPREENDEDOR } from "@/lib/mei/parametros";

export type ItemConta = {
  contaId: string;
  nome: string;
  tipo: "conta" | "das";
  competencia: string;
  /** "dia 5 de dezembro" */
  vence: string;
  valor: number | null;
  estado: EstadoOcorrencia;
  semParametros: boolean;
  precisaForma: boolean;
  variavel: boolean;
};

const CAMPO =
  "block min-h-12 w-40 rounded-controle border border-borda-forte bg-fundo px-4 py-2 text-lg text-texto placeholder:text-texto-suave";

const ESTADO: Record<EstadoOcorrencia, string> = {
  atrasada: "Atrasada",
  hoje: "Vence hoje",
  amanha: "Vence amanhã",
  proxima: "Próxima",
  paga: "Paga",
};

export function ListaContas({ atrasadas, proximas, pagas }: { atrasadas: ItemConta[]; proximas: ItemConta[]; pagas: ItemConta[] }) {
  const router = useRouter();
  const [aviso, setAviso] = useState<{ texto: string; lancamentoId: string | null } | null>(null);

  async function desfazer(id: string) {
    try {
      await desfazerLancamento(id);
      setAviso({ texto: "Pagamento desfeito. A saída não conta mais no caixa.", lancamentoId: null });
      router.refresh();
    } catch (e) {
      setAviso({ texto: textoDoErro(e), lancamentoId: null });
    }
  }

  const grupo = (titulo: string, itens: ItemConta[], vazio: string) => (
    <section aria-labelledby={`grupo-${titulo}`} className="flex flex-col gap-3">
      <h2 id={`grupo-${titulo}`} className="text-xl font-bold">
        {titulo}
      </h2>
      {itens.length === 0 ? (
        <p className="text-texto-suave">{vazio}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {itens.map((i) => (
            <li key={`${i.contaId}-${i.competencia}`}>
              <LinhaConta
                item={i}
                onPago={(texto, lancamentoId) => {
                  setAviso({ texto, lancamentoId });
                  router.refresh();
                }}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );

  return (
    <div className="flex flex-col gap-8">
      {aviso && (
        <div role="status" className="flex flex-wrap items-center gap-3 rounded-apoio border border-borda-forte bg-superficie px-4 py-3">
          <IconeCerto className="size-5 shrink-0 text-primaria" />
          <span className="min-w-0 flex-1">{aviso.texto}</span>
          {aviso.lancamentoId && (
            <button type="button" className={BOTAO_CONTORNO} onClick={() => void desfazer(aviso.lancamentoId!)}>
              Desfazer
            </button>
          )}
        </div>
      )}
      {atrasadas.length > 0 && grupo("Atrasadas", atrasadas, "")}
      {grupo("Próximas", proximas, "Nenhuma conta para vencer.")}
      {grupo("Pagas neste mês", pagas, "Nenhuma conta paga ainda neste mês.")}
      <p className="text-texto-suave">
        Para anotar, mudar o valor ou parar de lembrar de uma conta, fale na Conversa: “o aluguel agora é 900” ou “não pago mais a
        internet”. As contas pagas entram no caixa como saída.
      </p>
    </div>
  );
}

function LinhaConta({ item: i, onPago }: { item: ItemConta; onPago: (texto: string, lancamentoId: string | null) => void }) {
  const [etapa, setEtapa] = useState<"botao" | "valor" | "forma">("botao");
  const [textoValor, setTextoValor] = useState("");
  const [valor, setValor] = useState<number | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const das = i.tipo === "das";

  async function pagar(extra: { valor?: number; forma?: FormaConta } = {}) {
    setOcupado(true);
    setErro(null);
    try {
      const r = await pagarContaApi(i.contaId, { competencia: i.competencia, ...extra });
      setEtapa("botao");
      onPago(r.mensagem, r.lancamento?.id ?? null);
    } catch (e) {
      const falta = e instanceof ErroApi && typeof e.corpo === "object" && e.corpo !== null ? (e.corpo as { falta?: string }).falta : undefined;
      if (falta === "forma") setEtapa("forma");
      else if (falta === "valor" || falta === "portal") setEtapa("valor");
      else setErro(textoDoErro(e));
    } finally {
      setOcupado(false);
    }
  }

  function comecar() {
    if (i.valor === null) return setEtapa("valor");
    if (i.precisaForma) return setEtapa("forma");
    void pagar();
  }

  function salvarValor(e: FormEvent) {
    e.preventDefault();
    const c = lerReais(textoValor);
    if (!c) return setErro("Escreva o valor, por exemplo 800 ou 99,90.");
    setValor(c);
    if (i.precisaForma) return setEtapa("forma");
    void pagar({ valor: c });
  }

  const atrasada = i.estado === "atrasada";
  return (
    <div className={`flex flex-col gap-3 rounded-apoio border bg-superficie px-4 py-4 sm:px-5 ${atrasada ? "border-saida" : "border-borda-forte"}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 className="text-lg font-bold break-words">{i.nome}</h3>
        <p className="text-lg font-bold">
          {i.valor !== null ? formatarCentavos(i.valor) : i.semParametros ? "Valor no portal" : "Valor muda"}
        </p>
      </div>
      <p className={atrasada ? "font-bold text-saida" : "text-texto-suave"}>
        {i.estado === "hoje" || i.estado === "amanha"
          ? ESTADO[i.estado]
          : i.estado === "proxima"
            ? `Vence ${i.vence}`
            : `${ESTADO[i.estado]} · ${i.estado === "paga" ? `vencia ${i.vence}` : `venceu ${i.vence}`}`}
      </p>
      {i.semParametros && (
        <p>
          Ainda não tenho o valor oficial do ano.{" "}
          <a href={PORTAL_EMPREENDEDOR} target="_blank" rel="noopener noreferrer" className="font-bold text-primaria underline underline-offset-4">
            Confira o valor no Portal do Empreendedor
            <span className="sr-only"> (abre em outra aba)</span>
          </a>
        </p>
      )}
      {i.estado !== "paga" && etapa === "botao" && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className={BOTAO_CHEIO} disabled={ocupado} aria-busy={ocupado || undefined} onClick={comecar}>
            {ocupado ? "Anotando…" : das ? "Já paguei" : "Paguei"}
          </button>
          {das && (
            <a href={PGMEI} target="_blank" rel="noopener noreferrer" className={BOTAO_CONTORNO}>
              Abrir o portal para pagar
              <span className="sr-only"> (abre em outra aba)</span>
            </a>
          )}
        </div>
      )}
      {etapa === "valor" && (
        <form onSubmit={salvarValor} className="flex flex-col gap-2" noValidate>
          <label htmlFor={`valor-${i.contaId}-${i.competencia}`} className="font-bold">
            Quanto você pagou?
          </label>
          <div className="flex flex-wrap gap-2">
            <input
              id={`valor-${i.contaId}-${i.competencia}`}
              className={CAMPO}
              inputMode="decimal"
              autoComplete="off"
              placeholder="R$"
              autoFocus
              value={textoValor}
              onChange={(e) => setTextoValor(e.target.value)}
            />
            <button type="submit" className={BOTAO_CHEIO} disabled={ocupado}>
              Anotar
            </button>
            <button type="button" className={BOTAO_CONTORNO} disabled={ocupado} onClick={() => setEtapa("botao")}>
              Voltar
            </button>
          </div>
        </form>
      )}
      {etapa === "forma" && (
        <div className="flex flex-col gap-2">
          <p className="font-bold">Como você pagou?</p>
          <div className="flex flex-wrap gap-2">
            {FORMAS_CONTA.map((f) => (
              <button
                key={f}
                type="button"
                className={BOTAO_CONTORNO}
                disabled={ocupado}
                onClick={() => void pagar({ forma: f, ...(valor ? { valor } : {}) })}
              >
                {ROTULO_FORMA[f]}
              </button>
            ))}
          </div>
        </div>
      )}
      {erro && (
        <p role="alert" className="text-erro">
          {erro}
        </p>
      )}
    </div>
  );
}
