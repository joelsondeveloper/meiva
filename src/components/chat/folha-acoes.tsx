"use client";

import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { IconeAnular, IconeCorrigir, IconeDesfazer, IconeFechar } from "@/components/icones";
import { LinhaLancamento, SeloAnulado } from "@/components/lancamento/linha";
import { TextoComNumeros } from "@/components/texto-com-numeros";
import { textoDoErro } from "@/lib/chat/api";
import { centavosParaCampo, formatarCentavos, lerValorEmCentavos } from "@/lib/formatacao";
import type { FormaPagamento } from "@/lib/interpreter/schema";
import type { Correcao } from "@/lib/lancamentos/acoes";
import type { LancamentoSalvo } from "@/lib/lancamentos/tipos";
import { horaDoLancamento } from "./extrato-hoje";

type Props = {
  /** Lançamento escolhido; null fecha a folha. */
  lancamento: LancamentoSalvo | null;
  onFechar: () => void;
  /** Cada ação fecha a folha quando dá certo; se lançar, a folha mostra o erro. */
  onAnular: (l: LancamentoSalvo) => Promise<void>;
  onRestaurar: (l: LancamentoSalvo) => Promise<void>;
  onCorrigir: (l: LancamentoSalvo, correcao: Correcao) => Promise<void>;
};

/**
 * Folha de ações de uma linha do extrato: no celular sobe de baixo (como as
 * folhas de ação do sistema), no computador abre no meio. É um <dialog>
 * modal nativo: prende o foco, fecha com Esc e devolve o foco ao botão que abriu.
 */
export function FolhaAcoes({ lancamento, onFechar, ...acoes }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  // Guarda o último para o conteúdo não sumir no quadro em que a folha fecha.
  const [ultimo, setUltimo] = useState(lancamento);
  if (lancamento && lancamento !== ultimo) setUltimo(lancamento);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (lancamento && !d.open) d.showModal();
    if (!lancamento && d.open) d.close();
  }, [lancamento]);

  const mostrado = lancamento ?? ultimo;

  return (
    <dialog
      ref={ref}
      onClose={onFechar}
      // Toque no véu (fora da folha) fecha.
      onClick={(e) => e.target === ref.current && ref.current?.close()}
      aria-labelledby="folha-titulo"
      className="m-0 mt-auto max-h-[92dvh] w-full max-w-none overflow-y-auto rounded-t-bloco border border-borda bg-superficie p-0 text-texto backdrop:bg-veu/50 open:animate-subir-folha sm:m-auto sm:max-w-md sm:rounded-bloco"
    >
      {mostrado && <Conteudo key={mostrado.id} lancamento={mostrado} fechar={() => ref.current?.close()} {...acoes} />}
    </dialog>
  );
}

type Passo = "acoes" | "confirmar" | "corrigir";

function Conteudo({
  lancamento: l,
  fechar,
  onAnular,
  onRestaurar,
  onCorrigir,
}: Omit<Props, "lancamento" | "onFechar"> & { lancamento: LancamentoSalvo; fechar: () => void }) {
  const [passo, setPasso] = useState<Passo>("acoes");
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const tituloRef = useRef<HTMLHeadingElement>(null);
  const anulado = Boolean(l.anulado_em);

  // Ao trocar de passo, o foco vai para o título novo (o leitor de tela lê onde está).
  const primeiroPasso = useRef(true);
  useEffect(() => {
    if (primeiroPasso.current) {
      primeiroPasso.current = false;
      return;
    }
    tituloRef.current?.focus();
  }, [passo]);

  function irPara(p: Passo) {
    setErro(null);
    setPasso(p);
  }

  async function executar(acao: () => Promise<void>) {
    setEnviando(true);
    setErro(null);
    try {
      await acao();
      fechar();
    } catch (e) {
      setErro(textoDoErro(e));
    } finally {
      setEnviando(false);
    }
  }

  const hora = horaDoLancamento(l);
  const titulo =
    passo === "confirmar" ? "Anular esta anotação?" : passo === "corrigir" ? "Corrigir anotação" : hora ? `Anotado às ${hora}` : "Anotação";

  return (
    <div className="flex flex-col gap-4 px-5 pt-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:px-6 sm:pb-6">
      <div className="flex items-start justify-between gap-3">
        <h2 id="folha-titulo" ref={tituloRef} tabIndex={-1} className="pt-2 text-xl font-bold">
          <TextoComNumeros>{titulo}</TextoComNumeros>
        </h2>
        <button
          type="button"
          onClick={fechar}
          aria-label="Fechar"
          className="-mt-1 -mr-2 flex size-12 shrink-0 items-center justify-center rounded-controle text-texto-suave transition-colors duration-150 hover:bg-fundo hover:text-texto"
        >
          <IconeFechar />
        </button>
      </div>

      {passo !== "corrigir" && (
        <div className="rounded-apoio border border-borda px-4">
          <LinhaLancamento lancamento={l} riscado={anulado} rotuloRiscado={<SeloAnulado />} />
        </div>
      )}

      {passo === "acoes" &&
        (anulado ? (
          <>
            <p className="text-texto-suave">Esta anotação foi anulada e não conta no caixa.</p>
            <Botao Icone={IconeDesfazer} onClick={() => void executar(() => onRestaurar(l))} ocupado={enviando}>
              {enviando ? "Restaurando…" : "Restaurar"}
            </Botao>
          </>
        ) : (
          <div className="flex flex-col gap-2">
            <Botao Icone={IconeCorrigir} onClick={() => irPara("corrigir")}>
              Corrigir
            </Botao>
            <Botao Icone={IconeAnular} onClick={() => irPara("confirmar")} perigo>
              Anular
            </Botao>
          </div>
        ))}

      {passo === "confirmar" && (
        <>
          <p>
            Ela deixa de contar no caixa{l.forma_pagamento === "fiado" || l.natureza === "recebimento_fiado" ? " e nos fiados" : ""}.
            Fica na lista, riscada, e dá para restaurar depois.
          </p>
          <div className="flex flex-col gap-2 sm:flex-row-reverse">
            <button
              type="button"
              onClick={() => void executar(() => onAnular(l))}
              aria-busy={enviando}
              disabled={enviando}
              className="flex min-h-14 flex-1 items-center justify-center gap-2 rounded-controle bg-saida px-4 text-lg font-bold text-superficie transition-[background-color,scale] duration-150 active:scale-[0.98] disabled:cursor-wait"
            >
              <IconeAnular className="size-5" />
              {enviando ? "Anulando…" : "Sim, anular"}
            </button>
            <BotaoVoltar onClick={() => irPara("acoes")} />
          </div>
        </>
      )}

      {passo === "corrigir" && (
        <FormCorrigir
          lancamento={l}
          enviando={enviando}
          onVoltar={() => irPara("acoes")}
          onSalvar={(c) => void executar(() => onCorrigir(l, c))}
          onErro={setErro}
        />
      )}

      {erro && (
        <p role="alert" className="rounded-controle border border-erro bg-erro-suave px-4 py-3">
          {erro}
        </p>
      )}
    </div>
  );
}

function Botao({
  Icone,
  onClick,
  perigo = false,
  ocupado = false,
  children,
}: {
  Icone: typeof IconeCorrigir;
  onClick: () => void;
  perigo?: boolean;
  ocupado?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={ocupado}
      aria-busy={ocupado}
      className={`flex min-h-14 items-center gap-3 rounded-controle border border-borda-forte px-4 text-lg font-bold transition-[background-color,scale] duration-150 hover:bg-fundo active:scale-[0.98] disabled:cursor-wait ${perigo ? "text-saida" : ""}`}
    >
      <Icone />
      {children}
    </button>
  );
}

function BotaoVoltar({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-14 flex-1 items-center justify-center rounded-controle border border-borda-forte px-4 text-lg font-bold transition-colors duration-150 hover:bg-fundo"
    >
      Voltar
    </button>
  );
}

type OpcaoForma = { valor: NonNullable<FormaPagamento>; rotulo: string };

/** Formas que fazem sentido para cada natureza (as mesmas regras do servidor). */
function formasPara(l: LancamentoSalvo): OpcaoForma[] {
  const base: OpcaoForma[] = [
    { valor: "pix", rotulo: "Pix" },
    { valor: "dinheiro", rotulo: "Dinheiro" },
    { valor: "cartao", rotulo: "Cartão" },
  ];
  if (l.natureza === "venda") base.push({ valor: "fiado", rotulo: "Fiado" });
  if (l.natureza === "despesa") base.push({ valor: "fiado", rotulo: "A prazo" });
  base.push({ valor: "outro", rotulo: "Outro" });
  return base;
}

/**
 * Corrigir: valor, descrição e forma de pagamento já preenchidos. A forma é
 * escolhida em botões (sem menu suspenso, que é difícil no toque). Quando a
 * venda vira fiado, ou é um pagamento de fiado, aparece o campo da pessoa.
 */
function FormCorrigir({
  lancamento: l,
  enviando,
  onVoltar,
  onSalvar,
  onErro,
}: {
  lancamento: LancamentoSalvo;
  enviando: boolean;
  onVoltar: () => void;
  onSalvar: (c: Correcao) => void;
  onErro: (mensagem: string | null) => void;
}) {
  const id = useId();
  const [valor, setValor] = useState(centavosParaCampo(l.valor_centavos));
  const [descricao, setDescricao] = useState(l.descricao);
  const [forma, setForma] = useState<FormaPagamento>(l.forma_pagamento);
  const [pessoa, setPessoa] = useState(l.pessoa ?? "");
  const [valorInvalido, setValorInvalido] = useState(false);

  const pedePessoa = l.natureza === "recebimento_fiado" || (l.natureza === "venda" && forma === "fiado");
  const formas = formasPara(l);
  const rotuloForma = l.tipo === "saida" ? "Como pagou" : "Como recebeu";

  function salvar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const centavos = lerValorEmCentavos(valor);
    if (centavos === null) {
      setValorInvalido(true);
      onErro("Escreva o valor em reais, por exemplo 49,90.");
      return;
    }
    if (!descricao.trim()) {
      onErro("Diga o que foi, por exemplo “pudim”.");
      return;
    }
    if (pedePessoa && !pessoa.trim()) {
      onErro(l.natureza === "recebimento_fiado" ? "Diga quem pagou." : "Para vender fiado, diga para quem.");
      return;
    }
    setValorInvalido(false);
    onErro(null);
    onSalvar({
      valor_centavos: centavos,
      descricao: descricao.trim(),
      forma_pagamento: forma,
      ...(pedePessoa ? { pessoa: pessoa.trim() } : {}),
    });
  }

  const CAMPO =
    "block min-h-12 w-full rounded-controle border border-borda-forte bg-fundo px-4 py-2 text-base text-texto placeholder:text-texto-suave";

  return (
    <form onSubmit={salvar} noValidate className="flex flex-col gap-4">
      <p className="text-texto-suave">
        <TextoComNumeros>
          {`A anotação de ${formatarCentavos(l.valor_centavos)} fica riscada na lista, e a corrigida passa a contar.`}
        </TextoComNumeros>
      </p>

      <div className="flex flex-col gap-1">
        <label htmlFor={`${id}-valor`} className="font-bold">
          Valor
        </label>
        <div className="relative">
          <span aria-hidden="true" className="valor pointer-events-none absolute inset-y-0 left-4 flex items-center text-texto-suave">
            R$
          </span>
          <input
            id={`${id}-valor`}
            value={valor}
            onChange={(e) => setValor(e.target.value)}
            inputMode="decimal"
            autoComplete="off"
            aria-invalid={valorInvalido}
            className={`${CAMPO} valor pl-12 text-lg`}
          />
        </div>
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor={`${id}-descricao`} className="font-bold">
          O que foi
        </label>
        <input
          id={`${id}-descricao`}
          value={descricao}
          onChange={(e) => setDescricao(e.target.value)}
          maxLength={120}
          autoComplete="off"
          className={CAMPO}
        />
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 font-bold">{rotuloForma}</legend>
        <div className="flex flex-wrap gap-2">
          {formas.map((f) => (
            <label
              key={f.valor}
              className="flex min-h-12 cursor-pointer items-center gap-2 rounded-controle border border-borda-forte px-4 transition-colors duration-150 has-checked:border-primaria has-checked:bg-primaria-suave has-checked:font-bold has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-foco"
            >
              <input
                type="radio"
                name={`${id}-forma`}
                value={f.valor}
                checked={forma === f.valor}
                onChange={() => setForma(f.valor)}
                className="size-5"
              />
              {f.rotulo}
            </label>
          ))}
        </div>
      </fieldset>

      {pedePessoa && (
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-pessoa`} className="font-bold">
            {l.natureza === "recebimento_fiado" ? "Quem pagou" : "Para quem"}
          </label>
          <input
            id={`${id}-pessoa`}
            value={pessoa}
            onChange={(e) => setPessoa(e.target.value)}
            maxLength={80}
            autoComplete="off"
            className={CAMPO}
          />
        </div>
      )}

      <div className="flex flex-col gap-2 sm:flex-row-reverse">
        <button
          type="submit"
          disabled={enviando}
          aria-busy={enviando}
          className="flex min-h-14 flex-1 items-center justify-center gap-2 rounded-controle bg-acento px-4 text-lg font-bold text-sobre-acento transition-[background-color,scale] duration-150 hover:bg-acento-forte active:scale-[0.98] disabled:cursor-wait"
        >
          {enviando ? "Salvando…" : "Salvar correção"}
        </button>
        <BotaoVoltar onClick={onVoltar} />
      </div>
    </form>
  );
}
