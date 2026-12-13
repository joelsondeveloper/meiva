import type { MetadataRoute } from "next";

/**
 * Manifesto do app (/manifest.webmanifest): permite "Adicionar à tela inicial"
 * e abre a MEIva sem a barra do navegador.
 *
 * As duas cores são as da tela de abertura que o Android monta com o ícone:
 * petróleo, o mesmo fundo do ícone, para o M aparecer solto no meio. Repetem
 * --cor-icone (o manifesto não lê CSS; tests/tema.test.ts avisa se divergirem).
 * Com a página aberta, quem manda na barra é o theme-color do layout.
 *
 * Os ícones ficam em public/ e o proxy os libera sem senha (src/proxy.ts),
 * porque o navegador busca o manifesto e os ícones sem credenciais.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "MEIva",
    short_name: "MEIva",
    description: "O caixa do seu negócio numa conversa.",
    lang: "pt-BR",
    id: "/",
    start_url: "/",
    scope: "/",
    display: "standalone",
    theme_color: "#0d5c57",
    background_color: "#0d5c57",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
