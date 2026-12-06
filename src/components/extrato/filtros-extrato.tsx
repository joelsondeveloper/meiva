"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useId,
  useState,
  useTransition,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  IconeBuscar,
  IconeCerto,
  IconeFiltro,
  IconeSeta,
} from "@/components/icones";
import {
  alternarForma,
  FORMAS_EXTRATO,
  linkDoExtrato,
  PERIODO_PADRAO,
  PERIODOS_EXTRATO,
  temFiltro,
  TIPOS_EXTRATO,
  type FiltrosExtrato,
} from "@/lib/extrato/filtros";

/** Botão de filtro: grande, com o estado escrito (aria-pressed) e um ✓ quando escolhido (nunca só cor). */
function BotaoFiltro({
  escolhido,
  onClick,
  children,
  disabled,
  expandido,
}: {
  escolhido: boolean;
  /** Só no "Escolher datas": abre os campos de data. */
  expandido?: boolean;
  onClick: () => void;
  children: ReactNode;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      aria-pressed={escolhido}
      aria-expanded={expandido}
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex min-h-12 items-center gap-1.5 rounded-controle border px-4 text-lg transition-[background-color,border-color,scale] duration-150 active:scale-[0.98] disabled:cursor-wait ${
        escolhido
          ? "border-primaria bg-primaria-suave font-bold text-primaria"
          : "border-borda-forte bg-superficie hover:bg-primaria-suave"
      }`}
    >
      {escolhido && <IconeCerto className="size-5" />}
      {children}
    </button>
  );
}

function Grupo({
  titulo,
  dica,
  children,
}: {
  titulo: string;
  dica?: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <div role="group" aria-labelledby={id} className="flex flex-col gap-2">
      <p id={id} className="font-bold">
        {titulo}
        {dica && <span className="font-normal text-texto-suave"> {dica}</span>}
      </p>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  );
}

/**
 * Filtros do Extrato completo: botões grandes (nada de menu suspenso) e o
 * estado na URL. Cada toque troca a URL e o servidor manda a lista nova.
 */
export function FiltrosDoExtrato({ filtros }: { filtros: FiltrosExtrato }) {
  const router = useRouter();
  const [pendente, iniciar] = useTransition();
  const [escolhendoDatas, setEscolhendoDatas] = useState(
    filtros.periodo === "datas",
  );
  const [de, setDe] = useState(filtros.de);
  const [ate, setAte] = useState(filtros.ate);
  const [busca, setBusca] = useState(filtros.busca);
  const idDe = useId();
  const idAte = useId();
  const idBusca = useId();
  const [aberto, setAberto] = useState(false);
  const idPainel = useId();
  const marcados =
    (filtros.periodo !== PERIODO_PADRAO ? 1 : 0) +
    (filtros.tipo !== "tudo" ? 1 : 0) +
    filtros.formas.length;

  function ir(novo: Partial<FiltrosExtrato>) {
    const f = { ...filtros, ...novo };
    iniciar(() => router.push(linkDoExtrato(f), { scroll: false }));
  }

  function aplicarDatas(e: FormEvent) {
    e.preventDefault();
    if (!de || !ate) return;
    ir({ periodo: "datas", de, ate });
  }

  function procurar(e: FormEvent) {
    e.preventDefault();
    ir({ busca: busca.trim() });
  }

  return (
    <section
      aria-label="Filtros"
      aria-busy={pendente || undefined}
      className="flex flex-col gap-4"
      data-sem-impressao
    >
      <form role="search" onSubmit={procurar} className="flex flex-col gap-2">
        <label htmlFor={idBusca} className="font-bold">
          Procurar
        </label>
        <div className="flex gap-2">
          <input
            id={idBusca}
            type="search"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            maxLength={60}
            placeholder="Ex.: pudim, Marta, gás"
            enterKeyHint="search"
            className="min-h-12 min-w-0 flex-1 rounded-controle border border-borda-forte bg-superficie px-4 text-lg placeholder:text-texto-suave"
          />
          <button
            type="submit"
            className="inline-flex min-h-12 shrink-0 items-center gap-2 rounded-controle border border-borda-forte bg-superficie px-4 text-lg font-bold transition-[background-color,scale] duration-150 hover:bg-primaria-suave active:scale-[0.98]"
          >
            <IconeBuscar className="size-5" />
            <span className="max-[359px]:sr-only">Procurar</span>
          </button>
        </div>
      </form>

      {/* Celular: os filtros ficam atrás de um botão, como nos apps de banco; a lista aparece logo. */}
      <button
        type="button"
        aria-expanded={aberto}
        aria-controls={idPainel}
        onClick={() => setAberto((v) => !v)}
        className="inline-flex min-h-12 items-center justify-between gap-2 rounded-controle border border-borda-forte bg-superficie px-4 text-lg font-bold transition-colors duration-150 hover:bg-primaria-suave lg:hidden"
      >
        <span className="flex items-center gap-2">
          <IconeFiltro className="size-5" />
          Filtros
          {marcados > 0 && (
            <span className="font-normal text-texto-suave">
              ({marcados === 1 ? "1 marcado" : `${marcados} marcados`})
            </span>
          )}
        </span>
        <IconeSeta
          className={`size-5 transition-transform duration-150 ${aberto ? "rotate-180" : ""}`}
        />
      </button>
      <p className="text-texto-suave lg:hidden">{resumoDosFiltros(filtros)}</p>

      <div
        id={idPainel}
        className={`${aberto ? "flex" : "hidden"} flex-col gap-5 lg:flex`}
      >
        <Grupo titulo="Período">
          {PERIODOS_EXTRATO.map((p) =>
            p.id === "datas" ? (
              <BotaoFiltro
                key={p.id}
                escolhido={filtros.periodo === "datas" || escolhendoDatas}
                expandido={escolhendoDatas}
                onClick={() => setEscolhendoDatas((v) => !v)}
              >
                {p.rotulo}
              </BotaoFiltro>
            ) : (
              <BotaoFiltro
                key={p.id}
                escolhido={filtros.periodo === p.id && !escolhendoDatas}
                onClick={() => {
                  setEscolhendoDatas(false);
                  ir({ periodo: p.id });
                }}
              >
                {p.rotulo}
              </BotaoFiltro>
            ),
          )}
        </Grupo>

        {escolhendoDatas && (
          <form
            onSubmit={aplicarDatas}
            className="flex flex-wrap items-end gap-3 animate-entrar"
          >
            <label htmlFor={idDe} className="flex flex-col gap-1">
              De
              <input
                id={idDe}
                type="date"
                required
                value={de}
                onChange={(e) => setDe(e.target.value)}
                className="min-h-12 rounded-controle border border-borda-forte bg-superficie px-3 text-lg"
              />
            </label>
            <label htmlFor={idAte} className="flex flex-col gap-1">
              Até
              <input
                id={idAte}
                type="date"
                required
                value={ate}
                onChange={(e) => setAte(e.target.value)}
                className="min-h-12 rounded-controle border border-borda-forte bg-superficie px-3 text-lg"
              />
            </label>
            <button
              type="submit"
              className="inline-flex min-h-12 items-center rounded-controle bg-primaria px-5 text-lg font-bold text-sobre-primaria transition-[background-color,scale] duration-150 hover:bg-primaria-forte active:scale-[0.98]"
            >
              Ver estas datas
            </button>
          </form>
        )}

        <Grupo titulo="Tipo">
          {TIPOS_EXTRATO.map((t) => (
            <BotaoFiltro
              key={t.id}
              escolhido={filtros.tipo === t.id}
              onClick={() => ir({ tipo: t.id })}
            >
              {t.rotulo}
            </BotaoFiltro>
          ))}
        </Grupo>

        <Grupo titulo="Forma" dica="(pode marcar mais de uma)">
          {FORMAS_EXTRATO.map((f) => (
            <BotaoFiltro
              key={f.id}
              escolhido={filtros.formas.includes(f.id)}
              onClick={() =>
                ir({ formas: alternarForma(filtros.formas, f.id) })
              }
            >
              {f.rotulo}
            </BotaoFiltro>
          ))}
        </Grupo>
      </div>

      {temFiltro(filtros) && (
        <Link
          href="/extrato"
          scroll={false}
          onClick={() => {
            setEscolhendoDatas(false);
            setBusca("");
          }}
          className="-ml-2 inline-flex min-h-12 items-center self-start rounded-controle px-2 font-bold text-primaria underline underline-offset-4 transition-colors duration-150 hover:bg-primaria-suave"
        >
          Limpar filtros
        </Link>
      )}
    </section>
  );
}

/** "Este mês · Tudo · Todas as formas": o que está valendo, em uma linha (celular, com os filtros fechados). */
function resumoDosFiltros(f: FiltrosExtrato): string {
  const periodo =
    f.periodo === "datas"
      ? "Datas escolhidas"
      : PERIODOS_EXTRATO.find((p) => p.id === f.periodo)!.rotulo;
  const tipo = TIPOS_EXTRATO.find((t) => t.id === f.tipo)!.rotulo;
  const formas =
    f.formas.length === 0
      ? "Todas as formas"
      : f.formas
          .map((id) => FORMAS_EXTRATO.find((x) => x.id === id)!.rotulo)
          .join(", ");
  return `${periodo} · ${tipo} · ${formas}`;
}
