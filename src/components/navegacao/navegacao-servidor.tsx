import { ErroDeAcesso } from "@/lib/auth/acesso";
import { contextoDaRequisicao } from "@/lib/auth/contexto";
import { abasDaPessoa } from "@/lib/habilidades/abas";
import { Navegacao } from "./navegacao";

/**
 * Lê no servidor quais funções a pessoa ligou e monta as abas já certas no
 * primeiro desenho (nada de aba aparecendo depois). Fica dentro de um
 * Suspense no layout; enquanto isso, a barra aparece vazia.
 * Ligar/desligar uma função chama router.refresh(), que refaz esta leitura.
 * Se o acesso não puder ser conferido, a barra fica só com o núcleo: quem
 * avisa do problema é a página (a barra não pode derrubar o layout inteiro).
 */
export async function NavegacaoServidor() {
  const ctx = await contextoDaRequisicao().catch((e: unknown) => {
    if (e instanceof ErroDeAcesso) return null;
    throw e;
  });
  const visao = ctx ? await ctx.habilidades.visao() : null;
  return <Navegacao abas={abasDaPessoa(visao)} />;
}
