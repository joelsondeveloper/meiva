"use client";

import { BotaoDesenhado } from "@/components/entrada/botao-desenhado";
import { BotaoDaFolha, BotaoNeutroDaFolha, Folha, Passos } from "@/components/folha";
import { IconePontosEmPe } from "@/components/icones";
import { appInstalado, sistemaDaqui, type Sistema } from "@/lib/navegador";

/** Antes do pedido do sistema, uma vez só (lib/chat/permissao-microfone.ts). */
export function FolhaExplicarMicrofone({
  aberta,
  onContinuar,
  onAgoraNao,
}: {
  aberta: boolean;
  onContinuar: () => void;
  onAgoraNao: () => void;
}) {
  return (
    <Folha aberta={aberta} onFechar={onAgoraNao} titulo="Usar o microfone">
      {aberta && <TextoExplicarMicrofone sistema={sistemaDaqui()} />}
      <div className="flex flex-col gap-2 sm:flex-row-reverse">
        <BotaoDaFolha onClick={onContinuar}>Continuar</BotaoDaFolha>
        <BotaoNeutroDaFolha onClick={onAgoraNao}>Agora não</BotaoNeutroDaFolha>
      </div>
    </Folha>
  );
}

export function TextoExplicarMicrofone({ sistema }: { sistema: Sistema }) {
  return (
    <p>
      Para ouvir seu áudio, o {sistema === "outro" ? "navegador" : "celular"} vai pedir para usar o microfone. Toque em{" "}
      <strong>Permitir</strong>. Eu só escuto enquanto você grava.
    </p>
  );
}

/** Depois de negar: como liberar, com os passos do aparelho de quem está lendo. */
export function FolhaLiberarMicrofone({ aberta, onFechar }: { aberta: boolean; onFechar: () => void }) {
  return (
    <Folha aberta={aberta} onFechar={onFechar} titulo="Como liberar o microfone">
      {aberta && (
        <PassosLiberarMicrofone
          sistema={sistemaDaqui()}
          instalado={appInstalado()}
          chromeNoIphone={/CriOS/.test(navigator.userAgent)}
          endereco={window.location.host}
        />
      )}
      <p>Você também pode escrever.</p>
      <div className="flex">
        <BotaoDaFolha onClick={onFechar}>Entendi</BotaoDaFolha>
      </div>
    </Folha>
  );
}

/**
 * Nomes dos menus conferidos em 12/2026 na Ajuda do Chrome (Android e iPhone).
 * Eles mudam com as versões: por isso cada lista tem um segundo caminho.
 */
export function PassosLiberarMicrofone({
  sistema,
  instalado,
  chromeNoIphone,
  endereco,
}: {
  sistema: Sistema;
  instalado: boolean;
  chromeNoIphone: boolean;
  endereco: string;
}) {
  if (sistema === "android") {
    return (
      <>
        <Passos>
          {instalado && (
            <li>
              Abra o Chrome e entre em <strong className="break-words">{endereco}</strong>.
            </li>
          )}
          <li>
            Toque em <BotaoDesenhado Icone={IconePontosEmPe} nome="três pontinhos" />, no alto do Chrome.
          </li>
          <li>
            Toque em <strong>Controles do site</strong> e em <strong>Permissões</strong>.
          </li>
          <li>
            Toque em <strong>Microfone</strong> e escolha <strong>Permitir</strong>.
          </li>
          <li>Volte aqui e toque no microfone de novo.</li>
        </Passos>
        <p className="text-texto-suave">
          Não funcionou? Nas Configurações do celular, abra Apps, Chrome, Permissões e deixe o Microfone permitido.
        </p>
      </>
    );
  }
  if (sistema === "iphone") {
    const navegador = chromeNoIphone ? "Chrome" : "Safari";
    return (
      <>
        <Passos>
          <li>{instalado ? "Feche a MEIva e abra de novo pelo ícone." : "Recarregue a página, na seta em círculo ao lado do endereço."}</li>
          <li>Toque no microfone.</li>
          <li>
            Quando o iPhone perguntar, toque em <strong>Permitir</strong>.
          </li>
        </Passos>
        <p className="text-texto-suave">
          Não perguntou? Nos Ajustes do iPhone, abra Apps, {navegador} e{" "}
          {chromeNoIphone ? "ligue o Microfone." : "Microfone, e escolha Perguntar."} Em iPhone mais antigo, o {navegador}{" "}
          aparece direto nos Ajustes.
        </p>
      </>
    );
  }
  return (
    <Passos>
      <li>Clique no ícone ao lado do endereço, no alto do navegador.</li>
      <li>
        Em <strong>Microfone</strong>, escolha <strong>Permitir</strong>.
      </li>
      <li>Recarregue a página e clique no microfone de novo.</li>
    </Passos>
  );
}
