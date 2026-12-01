"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { IconeEmail } from "@/components/icones";
import { limparConversa } from "@/lib/chat/conversa";
import { entrarComGoogle } from "./acoes";
import { ERROS_DA_URL, MENSAGENS, type ErroDaUrl, type ResultadoEntrar } from "./mensagens";

/** Espera para pedir outro código (o Supabase também só aceita 1 por minuto). */
const ESPERA_REENVIO_S = 60;

const CAMPO =
  "block min-h-14 w-full rounded-controle border border-borda-forte bg-fundo px-4 py-2 text-lg text-texto placeholder:text-texto-suave";
const BOTAO = "flex min-h-14 w-full items-center justify-center gap-2 rounded-controle px-4 text-lg font-bold max-[359px]:px-3 max-[359px]:text-base transition-[background-color,scale] duration-150 active:scale-[0.98] aria-busy:cursor-wait";
const BOTAO_PRINCIPAL = `${BOTAO} bg-acento text-sobre-acento hover:bg-acento-forte`;
const BOTAO_NEUTRO = `${BOTAO} border border-borda-forte bg-superficie text-texto hover:bg-fundo`;

type Passo = "email" | "codigo";

/** Chama /auth/codigo ou /auth/codigo/conferir e devolve o resultado na forma de ResultadoEntrar. */
async function postar(caminho: string, corpo: Record<string, string>): Promise<ResultadoEntrar> {
  try {
    const res = await fetch(caminho, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(corpo),
    });
    if (res.ok) return { ok: true };
    const { error } = (await res.json().catch(() => ({}))) as { error?: string };
    return { ok: false, motivo: "falha", mensagem: error ?? MENSAGENS.falhaEnvio };
  } catch {
    return { ok: false, motivo: "falha", mensagem: MENSAGENS.falhaEnvio };
  }
}

/**
 * Tela de entrar.
 *
 * `comEmail` desligado (padrão do beta, MEIVA_LOGIN_EMAIL): só "Continuar com
 * Google", como botão principal (âmbar), sem campo de e-mail.
 *
 * Ligado: dois passos, como nos apps de banco (e-mail, depois o código de
 * 6 dígitos que chegou por e-mail) e "Continuar com Google" embaixo, neutro
 * (o âmbar é só do botão principal da tela).
 */
export function FormEntrar({ comEmail }: { comEmail: boolean }) {
  const id = useId();
  const params = useSearchParams();
  const router = useRouter();
  const erroDaUrl = params.get("erro");
  const [passo, setPasso] = useState<Passo>("email");
  const [email, setEmail] = useState("");
  const [codigo, setCodigo] = useState("");
  const [erro, setErro] = useState<string | null>(
    erroDaUrl && Object.hasOwn(ERROS_DA_URL, erroDaUrl) ? ERROS_DA_URL[erroDaUrl as ErroDaUrl] : null,
  );
  const [aviso, setAviso] = useState<string | null>(null);
  const [esperaAte, setEsperaAte] = useState(0);
  const [agora, setAgora] = useState(() => Date.now());
  const [ocupado, iniciar] = useTransition();
  const [acao, setAcao] = useState<"codigo" | "conferir" | "google" | null>(null);
  const campoCodigo = useRef<HTMLInputElement>(null);
  const titulo = useRef<HTMLHeadingElement>(null);

  // Relógio do "Reenviar em 0:42": só roda enquanto há espera.
  useEffect(() => {
    if (esperaAte <= agora) return;
    const t = window.setInterval(() => setAgora(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [esperaAte, agora]);
  const faltam = Math.max(0, Math.ceil((esperaAte - agora) / 1000));

  // Ao trocar de passo, o foco vai para o título (o leitor de tela anuncia a mudança).
  const primeiraVez = useRef(true);
  useEffect(() => {
    if (primeiraVez.current) {
      primeiraVez.current = false;
      return;
    }
    if (passo === "codigo") campoCodigo.current?.focus();
    else titulo.current?.focus();
  }, [passo]);

  const tratar = (r: ResultadoEntrar | undefined) => {
    if (r && !r.ok) setErro(r.mensagem);
  };

  const enviar = (reenvio: boolean) => {
    setErro(null);
    setAviso(null);
    setAcao("codigo");
    iniciar(async () => {
      const r = await postar("/auth/codigo", { email });
      if (!r.ok) {
        setErro(r.mensagem);
        return;
      }
      setEsperaAte(Date.now() + ESPERA_REENVIO_S * 1000);
      setAgora(Date.now());
      setCodigo("");
      setPasso("codigo");
      setAviso(reenvio ? "Enviamos um código novo. Use o mais recente." : null);
    });
  };

  const conferir = (valor: string) => {
    if (valor.length !== 6) {
      setErro("O código tem 6 números. Confira no seu e-mail.");
      return;
    }
    setErro(null);
    setAviso(null);
    setAcao("conferir");
    iniciar(async () => {
      // Conversa de outra conta nesta aba não pode aparecer para quem entra.
      limparConversa();
      const r = await postar("/auth/codigo/conferir", { email, codigo: valor });
      if (r.ok) router.replace("/");
      else tratar(r);
    });
  };

  const google = () => {
    setErro(null);
    setAcao("google");
    iniciar(async () => {
      limparConversa();
      tratar(await entrarComGoogle());
    });
  };

  const mensagemErro = erro && (
    <p id={`${id}-erro`} role="alert" className="rounded-controle border border-erro bg-erro-suave px-4 py-3">
      {erro}
    </p>
  );

  if (passo === "codigo") {
    return (
      <form
        noValidate
        className="flex flex-col gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          conferir(codigo);
        }}
      >
        <div className="flex flex-col gap-2">
          <h1 ref={titulo} tabIndex={-1} className="text-3xl font-bold outline-none">
            Digite o código
          </h1>
          <p>
            {MENSAGENS.enviado}{" "}
            <span className="font-bold break-all">{email}</span>
          </p>
          <p className="text-texto-suave">Se não aparecer, olhe também no lixo eletrônico (spam).</p>
        </div>

        {aviso && (
          <p role="status" className="rounded-controle bg-primaria-suave px-4 py-3">
            {aviso}
          </p>
        )}

        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-codigo`} className="font-bold">
            Código de 6 números
          </label>
          <input
            ref={campoCodigo}
            id={`${id}-codigo`}
            name="codigo"
            value={codigo}
            onChange={(e) => {
              // Aceita colar "123 456" ou "Seu código: 123456": fica só com os números.
              const so = e.target.value.replace(/\D/g, "").slice(0, 6);
              setCodigo(so);
              if (erro) setErro(null);
              if (so.length === 6 && !ocupado) conferir(so);
            }}
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]*"
            maxLength={12}
            enterKeyHint="go"
            aria-invalid={erro ? true : undefined}
            aria-describedby={erro ? `${id}-erro` : undefined}
            className={`${CAMPO} valor text-center text-3xl tracking-[0.4em]`}
          />
        </div>

        {mensagemErro}

        <button type="submit" aria-busy={ocupado && acao === "conferir" ? true : undefined} className={BOTAO_PRINCIPAL}>
          {ocupado && acao === "conferir" ? "Conferindo…" : "Entrar"}
        </button>

        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={() => enviar(true)}
            disabled={faltam > 0 || ocupado}
            aria-busy={ocupado && acao === "codigo" ? true : undefined}
            className={`${BOTAO_NEUTRO} disabled:border-borda disabled:text-texto-suave disabled:active:scale-100 disabled:hover:bg-superficie`}
          >
            {faltam > 0 ? (
              <span>
                Pedir outro código em{" "}
                <span className="valor">
                  {Math.floor(faltam / 60)}:{String(faltam % 60).padStart(2, "0")}
                </span>
              </span>
            ) : (
              "Pedir outro código"
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              setPasso("email");
              setErro(null);
              setAviso(null);
            }}
            className="min-h-12 rounded-controle px-4 text-lg text-primaria underline underline-offset-4 hover:bg-fundo"
          >
            Trocar o e-mail
          </button>
        </div>
      </form>
    );
  }

  const botaoGoogle = (principal: boolean) => (
    <button
      type="button"
      onClick={google}
      aria-busy={ocupado && acao === "google" ? true : undefined}
      aria-describedby={erro ? `${id}-erro` : undefined}
      className={principal ? BOTAO_PRINCIPAL : BOTAO_NEUTRO}
    >
      <IconeGoogle />
      {ocupado && acao === "google" ? "Abrindo o Google…" : "Continuar com Google"}
    </button>
  );

  if (!comEmail) {
    return (
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-2">
          <h1 ref={titulo} tabIndex={-1} className="text-3xl font-bold outline-none">
            Entrar
          </h1>
          <p className="text-texto-suave">Use a sua conta Google. Não precisa criar senha.</p>
        </div>
        {mensagemErro}
        {botaoGoogle(true)}
        <p className="text-texto-suave">
          A MEIva está em teste fechado: só entra quem recebeu convite.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <h1 ref={titulo} tabIndex={-1} className="text-3xl font-bold outline-none">
          Entrar
        </h1>
        <p className="text-texto-suave">Vamos mandar um código para o seu e-mail. Não precisa de senha.</p>
      </div>

      <form
        noValidate
        className="flex flex-col gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          enviar(false);
        }}
      >
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-email`} className="font-bold">
            Seu e-mail
          </label>
          <div className="relative">
            <IconeEmail className="pointer-events-none absolute inset-y-0 left-4 my-auto size-6 text-texto-suave" />
            <input
              id={`${id}-email`}
              name="email"
              type="email"
              inputMode="email"
              autoComplete="email"
              autoCapitalize="none"
              spellCheck={false}
              enterKeyHint="send"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (erro) setErro(null);
              }}
              required
              aria-invalid={erro ? true : undefined}
              aria-describedby={erro ? `${id}-erro` : undefined}
              placeholder="maria@gmail.com"
              className={`${CAMPO} pl-13`}
            />
          </div>
        </div>

        {mensagemErro}

        <button type="submit" aria-busy={ocupado && acao === "codigo" ? true : undefined} className={BOTAO_PRINCIPAL}>
          {ocupado && acao === "codigo" ? "Enviando…" : "Receber código"}
        </button>
      </form>

      <div className="flex items-center gap-3 text-texto-suave" aria-hidden="true">
        <span className="h-px flex-1 bg-borda" />
        ou
        <span className="h-px flex-1 bg-borda" />
      </div>

      {botaoGoogle(false)}
    </div>
  );
}

/** "G" do Google em traço, na cor do texto (sem as cores da marca Google). */
function IconeGoogle() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" className="size-6 shrink-0" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round">
      <path d="M20 12.2h-7.5" />
      <path d="M20 12.2A8 8 0 1 1 17.3 6" />
    </svg>
  );
}
