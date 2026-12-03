import { contextoDaRequisicao } from "@/lib/auth/contexto";
import { abasDaPessoa } from "@/lib/habilidades/abas";
import { Navegacao } from "./navegacao";

/**
 * Lê no servidor quais funções a pessoa ligou e monta as abas já certas no
 * primeiro desenho (nada de aba aparecendo depois). Fica dentro de um
 * Suspense no layout; enquanto isso, a barra aparece vazia.
 * Ligar/desligar uma função chama router.refresh(), que refaz esta leitura.
 */
export async function NavegacaoServidor() {
  const ctx = await contextoDaRequisicao();
  const visao = ctx ? await ctx.habilidades.visao() : null;
  return <Navegacao abas={abasDaPessoa(visao)} />;
}
