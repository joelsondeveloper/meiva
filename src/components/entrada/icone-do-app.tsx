/**
 * Ícone do app: o M claro com o traço do cursor, sobre petróleo. Curvas de
 * docs/marca/final/svg/icone/meiva-icone.svg; cores pelos tokens `icone`.
 * `piscando`: o traço acende e apaga como o cursor do sistema (só na abertura).
 * Decorativo: o nome "MEIva" sempre está escrito junto.
 */
export function IconeDoApp({ className = "size-16", piscando = false }: { className?: string; piscando?: boolean }) {
  return (
    <svg viewBox="0 0 1024 1024" aria-hidden="true" focusable="false" className={`shrink-0 ${className}`}>
      <rect width="1024" height="1024" rx="225" className="fill-icone" />
      <g transform="translate(293.8 647.2) scale(0.6)">
        <path
          className="fill-sobre-icone"
          d="M0 0L0 -700L202.5 -700L351 -442.8L499.5 -700L702 -700L702 0L537 0L537 -435L384 -170L318 -170L165 -435L165 0Z"
        />
        <path
          className={`fill-icone-cursor ${piscando ? "animate-cursor-da-marca" : ""}`}
          d="M0 100L702 100L702 265L0 265Z"
        />
      </g>
    </svg>
  );
}
