import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { MeuMei } from "@/components/mei/meu-mei";
import { Carregando, Pagina } from "@/components/pagina";
import { contextoDaPagina } from "@/lib/auth/pagina";
import { formatarCnpj } from "@/lib/mei/cnpj";

export const metadata: Metadata = {
  title: "Meu MEI",
  description: "O seu CNPJ (opcional), o tipo de atividade e a função MEI em dia.",
};

/**
 * Mais > Meu MEI: ver, trocar e apagar o CNPJ. Abre mesmo com "MEI em dia"
 * desligado (é onde a pessoa decide). Mostra SÓ o que fica guardado.
 */
export default function PaginaMeuMei() {
  return (
    <Pagina titulo="Meu MEI" voltar={{ href: "/resumo", rotulo: "Voltar ao Resumo" }} descricao="CNPJ, tipo de atividade e o lembrete do DAS. Tudo opcional.">
      <Suspense fallback={<Carregando texto="Abrindo o seu MEI…" />}>
        <ConteudoMei />
      </Suspense>
    </Pagina>
  );
}

async function ConteudoMei() {
  await connection();
  const ctx = await contextoDaPagina();
  const [campos, ligado] = await Promise.all([ctx.mei.campos(), ctx.habilidades.ligada("mei")]);
  return (
    <MeuMei
      cnpj={campos.cnpj ? formatarCnpj(campos.cnpj) : null}
      meiOptante={campos.mei_optante}
      meiDesde={campos.mei_desde}
      dataAbertura={campos.data_abertura}
      atividade={campos.atividade_tipo}
      conferidoEm={campos.cnpj_conferido_em}
      ligado={ligado}
    />
  );
}
