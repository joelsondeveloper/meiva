import type { ReactNode, SVGProps } from "react";

/**
 * Ícones em SVG inline. Herdam a cor do texto (currentColor), então seguem os
 * design tokens. São decorativos (aria-hidden): o significado sempre está
 * também em texto ao lado.
 */
function Icone({ children, className = "size-6", ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={`shrink-0 ${className}`}
      {...props}
    >
      {children as ReactNode}
    </svg>
  );
}

type P = { className?: string };

/** Dinheiro entrando: seta para baixo e para a esquerda. */
export const IconeEntrada = (p: P) => (
  <Icone {...p}>
    <path d="M17 7 7 17" />
    <path d="M17 17H7V7" />
  </Icone>
);

/** Dinheiro saindo: seta para cima e para a direita. */
export const IconeSaida = (p: P) => (
  <Icone {...p}>
    <path d="M7 17 17 7" />
    <path d="M7 7h10v10" />
  </Icone>
);

/** Fiado / a receber: relógio. */
export const IconeFiado = (p: P) => (
  <Icone {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3 2" />
  </Icone>
);

/** Caixa inicial (aporte do dono): cofre com um "+". */
export const IconeAporte = (p: P) => (
  <Icone {...p}>
    <rect x="3" y="7" width="18" height="13" rx="2" />
    <path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
    <path d="M12 10.5v6" />
    <path d="M9 13.5h6" />
  </Icone>
);

/** Retirada pessoal: pessoa com uma seta saindo. */
export const IconeRetirada = (p: P) => (
  <Icone {...p}>
    <circle cx="9" cy="7" r="4" />
    <path d="M3 21v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2" />
    <path d="M17 11h5" />
    <path d="m20 8 3 3-3 3" />
  </Icone>
);

/** Aba Conversa: balão de fala. */
export const IconeConversa = (p: P) => (
  <Icone {...p}>
    <path d="M21 12a8 8 0 0 1-11.8 7L4 20.5l1.5-4.6A8 8 0 1 1 21 12z" />
  </Icone>
);

/** Aba Resumo: colunas de um gráfico simples. */
export const IconeResumo = (p: P) => (
  <Icone {...p}>
    <path d="M4 20h16" />
    <path d="M7 16v-5" />
    <path d="M12 16V6" />
    <path d="M17 16v-8" />
  </Icone>
);

/** Aba Fiados: duas pessoas. */
export const IconeFiados = (p: P) => (
  <Icone {...p}>
    <circle cx="9" cy="8" r="3.5" />
    <path d="M2.5 20v-1a5 5 0 0 1 5-5h3a5 5 0 0 1 5 5v1" />
    <path d="M16 4.5a3.5 3.5 0 0 1 0 7" />
    <path d="M18.5 14a5 5 0 0 1 3 4.6V20" />
  </Icone>
);

export const IconeVoltar = (p: P) => (
  <Icone {...p}>
    <path d="m15 18-6-6 6-6" />
  </Icone>
);

export const IconeAvancar = (p: P) => (
  <Icone {...p}>
    <path d="m9 18 6-6-6-6" />
  </Icone>
);

export const IconeSaldo = (p: P) => (
  <Icone {...p}>
    <rect x="3" y="6" width="18" height="13" rx="2" />
    <path d="M3 10h18" />
    <path d="M16 14.5h2" />
  </Icone>
);

export const IconeDesfazer = (p: P) => (
  <Icone {...p}>
    <path d="M9 14 4 9l5-5" />
    <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
  </Icone>
);

/** Começar outra conversa: balão com "+". */
export const IconeNovaConversa = (p: P) => (
  <Icone {...p}>
    <path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z" />
    <path d="M12 8v8" />
    <path d="M8 12h8" />
  </Icone>
);

export const IconeEnviar = (p: P) => (
  <Icone {...p}>
    <path d="m22 2-11 11" />
    <path d="M22 2 15 22l-4-9-9-4 20-7z" />
  </Icone>
);

export const IconeCerto = (p: P) => (
  <Icone {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="m8 12 3 3 5-6" />
  </Icone>
);

export const IconeAlerta = (p: P) => (
  <Icone {...p}>
    <path d="M10.3 3.9 2.4 17.5A2 2 0 0 0 4.1 20.5h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
    <path d="M12 9v4" />
    <path d="M12 17h.01" />
  </Icone>
);

export const IconeSeta = (p: P) => (
  <Icone {...p}>
    <path d="m6 9 6 6 6-6" />
  </Icone>
);

/** Gravar áudio. */
export const IconeMicrofone = (p: P) => (
  <Icone {...p}>
    <rect x="9" y="2" width="6" height="12" rx="3" />
    <path d="M19 10v1a7 7 0 0 1-14 0v-1" />
    <path d="M12 18v4" />
  </Icone>
);

/** Parar a gravação: quadrado cheio, o símbolo de "parar" de qualquer gravador. */
export const IconeParar = (p: P) => (
  <Icone {...p}>
    <rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" />
  </Icone>
);

/** Cobrar pelo WhatsApp: balão de mensagem genérico com linhas de texto (sem logo de mensageiro). */
export const IconeMensagem = (p: P) => (
  <Icone {...p}>
    <path d="M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9l-5 4V6a1 1 0 0 1 1-1z" />
    <path d="M8 9.5h8" />
    <path d="M8 13h5" />
  </Icone>
);

/** Copiar texto: duas folhas. */
export const IconeCopiar = (p: P) => (
  <Icone {...p}>
    <rect x="8" y="8" width="12" height="12" rx="2" />
    <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
  </Icone>
);

/** Abrir em outro app: seta saindo da caixa. */
export const IconeAbrirFora = (p: P) => (
  <Icone {...p}>
    <path d="M14 4h6v6" />
    <path d="M20 4 11 13" />
    <path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
  </Icone>
);

/** Mais ações (o "⋯" da linha do extrato). Preenchido: três pontos de traço sumiriam. */
export const IconeMaisAcoes = (p: P) => (
  <Icone {...p}>
    <circle cx="5" cy="12" r="1.25" fill="currentColor" />
    <circle cx="12" cy="12" r="1.25" fill="currentColor" />
    <circle cx="19" cy="12" r="1.25" fill="currentColor" />
  </Icone>
);

/** Corrigir: lápis. */
export const IconeCorrigir = (p: P) => (
  <Icone {...p}>
    <path d="M4 20h4L19 9a2.83 2.83 0 0 0-4-4L4 16v4Z" />
    <path d="m13.5 6.5 4 4" />
  </Icone>
);

/** Anular: círculo cortado (deixa de contar, mas não some). */
export const IconeAnular = (p: P) => (
  <Icone {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="m5.6 5.6 12.8 12.8" />
  </Icone>
);

/** Fechar. */
export const IconeFechar = (p: P) => (
  <Icone {...p}>
    <path d="M6 6l12 12" />
    <path d="M18 6 6 18" />
  </Icone>
);

/** Sair: porta com seta para fora. */
export const IconeSair = (p: P) => (
  <Icone {...p}>
    <path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4" />
    <path d="M9 16l-4-4 4-4" />
    <path d="M5 12h10" />
  </Icone>
);

/** E-mail: envelope (tela de entrar). */
export const IconeEmail = (p: P) => (
  <Icone {...p}>
    <rect x="3" y="5" width="18" height="14" rx="2" />
    <path d="m3.5 6.5 8.5 6.5 8.5-6.5" />
  </Icone>
);

/** "Mais": quatro quadrados (outras ferramentas), como o "mais" de apps de banco. */
export const IconeMais = (p: P) => (
  <Icone {...p}>
    <rect x="4" y="4" width="6.5" height="6.5" rx="1.5" />
    <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5" />
    <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5" />
    <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5" />
  </Icone>
);

/** Marcos: bandeira. */
export const IconeMarco = (p: P) => (
  <Icone {...p}>
    <path d="M5 21V4" />
    <path d="M5 4h11l-2 4 2 4H5" />
  </Icone>
);

/** Círculo vazio (marco ainda não feito). */
export const IconeCirculo = (p: P) => (
  <Icone {...p}>
    <circle cx="12" cy="12" r="8" />
  </Icone>
);

/** Lupa: procurar no extrato. */
export const IconeBuscar = (p: P) => (
  <Icone {...p}>
    <circle cx="11" cy="11" r="7" />
    <path d="m20 20-4-4" />
  </Icone>
);

/** Seta para baixo numa bandeja: baixar arquivo. */
export const IconeBaixar = (p: P) => (
  <Icone {...p}>
    <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />
  </Icone>
);

/** Impressora: imprimir ou salvar em PDF. */
export const IconeImprimir = (p: P) => (
  <Icone {...p}>
    <path d="M7 9V4h10v5M7 17H5a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-2" />
    <path d="M7 14h10v6H7z" />
  </Icone>
);

/** Folha com linhas: o extrato. */
export const IconeExtrato = (p: P) => (
  <Icone {...p}>
    <path d="M6 3h12v18l-3-2-3 2-3-2-3 2z" />
    <path d="M9 8h6M9 12h6M9 16h3" />
  </Icone>
);

/** Funil: filtros. */
export const IconeFiltro = (p: P) => (
  <Icone {...p}>
    <path d="M4 5h16l-6 7v6l-4 2v-8z" />
  </Icone>
);

/** Produtos: etiqueta de preço. */
export const IconeProdutos = (p: P) => (
  <Icone {...p}>
    <path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9z" />
    <path d="M7.5 7.5h.01" />
  </Icone>
);

/** Os três pontinhos do menu do celular: em pé no Android, deitados no iPhone. Para os passo a passo. */
export const IconePontosEmPe = (p: P) => (
  <Icone {...p} strokeWidth={3.5}>
    <path d="M12 5h.01M12 12h.01M12 19h.01" />
  </Icone>
);
export const IconePontosDeitados = (p: P) => (
  <Icone {...p} strokeWidth={3.5}>
    <path d="M5 12h.01M12 12h.01M19 12h.01" />
  </Icone>
);

/** Compartilhar do iPhone: quadrado com a seta para cima. Para o passo a passo de instalar. */
export const IconeCompartilhar = (p: P) => (
  <Icone {...p}>
    <path d="M12 15V3" />
    <path d="M8 6.5 12 3l4 3.5" />
    <path d="M8 10H6a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1h-2" />
  </Icone>
);

/** "Adicionar à Tela de Início" do iPhone: quadrado com "+". */
export const IconeAdicionar = (p: P) => (
  <Icone {...p}>
    <rect x="4" y="4" width="16" height="16" rx="4" />
    <path d="M12 8.5v7" />
    <path d="M8.5 12h7" />
  </Icone>
);

/** Celular com um ícone na tela. */
export const IconeCelular = (p: P) => (
  <Icone {...p}>
    <rect x="6" y="2.5" width="12" height="19" rx="2.5" />
    <rect x="9.5" y="6.5" width="5" height="5" rx="1.2" />
    <path d="M11 18.5h2" />
  </Icone>
);

/** Só o "v" de marcado, para caixas de marcar. */
export const IconeMarcado = (p: P) => (
  <Icone {...p} strokeWidth={3}>
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </Icone>
);

/** "G" do Google em traço, na cor do texto (sem as cores da marca Google). */
export const IconeGoogle = (p: P) => (
  <Icone {...p} strokeWidth={2.2}>
    <path d="M20 12.2h-7.5" />
    <path d="M20 12.2A8 8 0 1 1 17.3 6" />
  </Icone>
);
