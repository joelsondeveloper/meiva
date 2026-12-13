import Link from "next/link";
import { PAGINA_PRIVACIDADE, PAGINA_TERMOS } from "@/lib/auth/rotas";

const LINK = "inline-flex min-h-12 items-center rounded-controle px-3 text-texto-suave underline underline-offset-4 hover:bg-superficie hover:text-texto";

/** Termos e Privacidade no pé das telas de antes de entrar. `de`: para onde o "Voltar" de lá leva. */
export function RodapeLegal({ de }: { de?: "entrar" }) {
  const origem = de ? `?de=${de}` : "";
  return (
    <footer>
      <nav aria-label="Textos legais" className="flex flex-wrap justify-center gap-x-2">
        <Link href={`${PAGINA_TERMOS}${origem}`} className={LINK}>
          Termos de uso
        </Link>
        <Link href={`${PAGINA_PRIVACIDADE}${origem}`} className={LINK}>
          Privacidade
        </Link>
      </nav>
    </footer>
  );
}
