import Link from "next/link";
import type { ReactNode } from "react";

/** Link de texto com área de toque de 48 px. */
export function LinkTexto({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="inline-flex min-h-12 items-center rounded-controle text-primaria underline underline-offset-4"
    >
      {children}
    </Link>
  );
}
