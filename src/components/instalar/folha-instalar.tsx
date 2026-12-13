"use client";

import { BotaoDesenhado } from "@/components/entrada/botao-desenhado";
import { BotaoDaFolha, Folha, Passos } from "@/components/folha";
import { IconeAdicionar, IconeCompartilhar, IconePontosDeitados, IconePontosEmPe } from "@/components/icones";
import type { EstadoInstalar } from "@/lib/instalar";

/** Passo a passo para colocar na tela inicial, no aparelho de quem está lendo. */
export function FolhaInstalar({
  aberta,
  estado,
  onFechar,
}: {
  aberta: boolean;
  estado: EstadoInstalar | null;
  onFechar: () => void;
}) {
  return (
    <Folha aberta={aberta} onFechar={onFechar} titulo="Colocar na tela inicial">
      {estado && <PassosInstalar {...estado} />}
      <div className="flex">
        <BotaoDaFolha onClick={onFechar}>Entendi</BotaoDaFolha>
      </div>
    </Folha>
  );
}

/**
 * Nomes dos menus conferidos em 12/2026 (Ajuda do Chrome, Manual do iPhone).
 * O Chrome trocou "Adicionar à tela inicial" por "Instalar e criar atalho":
 * os dois ficam escritos, porque muita gente usa versão antiga.
 */
export function PassosInstalar({ sistema, embutido }: Pick<EstadoInstalar, "sistema" | "embutido">) {
  if (embutido) {
    return (
      <>
        <p>Você abriu a MEIva dentro de outro app. Dali não dá para colocar na tela inicial.</p>
        <Passos>
          <li>
            Toque em{" "}
            <BotaoDesenhado
              Icone={sistema === "iphone" ? IconePontosDeitados : IconePontosEmPe}
              nome="três pontinhos"
            />
            , no canto da tela.
          </li>
          <li>
            Toque em <strong>Abrir no navegador</strong>.
          </li>
          <li>Lá, volte no menu Mais.</li>
        </Passos>
      </>
    );
  }
  if (sistema === "android") {
    return (
      <Passos>
        <li>
          Toque em <BotaoDesenhado Icone={IconePontosEmPe} nome="três pontinhos" />, no alto do navegador.
        </li>
        <li>
          Toque em <strong>Adicionar à tela inicial</strong> ou <strong>Instalar e criar atalho</strong>.
        </li>
        <li>
          Toque em <strong>Instalar</strong>.
        </li>
      </Passos>
    );
  }
  if (sistema === "iphone") {
    return (
      <>
        <Passos>
          <li>
            Toque em <BotaoDesenhado Icone={IconeCompartilhar} nome="Compartilhar" /> <strong>Compartilhar</strong>. Não
            achou? Ele pode estar dentro de <BotaoDesenhado Icone={IconePontosDeitados} nome="três pontinhos" />.
          </li>
          <li>
            Role a lista e toque em <BotaoDesenhado Icone={IconeAdicionar} nome="quadrado com um mais" />{" "}
            <strong>Adicionar à Tela de Início</strong>.
          </li>
          <li>
            Toque em <strong>Adicionar</strong>.
          </li>
        </Passos>
        <p className="text-texto-suave">Na primeira vez pelo ícone, pode ser preciso entrar com o Google de novo.</p>
      </>
    );
  }
  return (
    <>
      <p>No celular, abra a MEIva no navegador e volte nesta tela. Eu mostro o passo a passo.</p>
      <p className="text-texto-suave">
        No computador, com Chrome ou Edge, procure o ícone de instalar no fim da barra de endereço.
      </p>
    </>
  );
}
