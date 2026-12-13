/**
 * Telas de abertura do iPhone (apple-touch-startup-image): o que aparece entre
 * tocar no ícone e o app carregar. O iOS só usa a imagem com o tamanho exato do
 * aparelho; sem ela, mostra uma tela branca. O Android monta a dele sozinho,
 * com a cor e o ícone do manifesto (src/app/manifest.ts).
 *
 * Modelo novo de iPhone? Acrescente a linha aqui e rode:
 *   npx tsx scripts/gerar-aberturas-iphone.ts
 */
const TAMANHOS: readonly (readonly [largura: number, altura: number, densidade: 2 | 3])[] = [
  [320, 568, 2], // SE (1ª geração)
  [375, 667, 2], // 6, 7, 8, SE (2ª e 3ª)
  [414, 896, 2], // XR, 11
  [414, 736, 3], // 6, 7 e 8 Plus
  [375, 812, 3], // X, XS, 11 Pro, 12 e 13 mini
  [414, 896, 3], // XS Max, 11 Pro Max
  [390, 844, 3], // 12, 13, 14, 16e
  [428, 926, 3], // 12 e 13 Pro Max, 14 Plus
  [393, 852, 3], // 14 Pro, 15, 16
  [430, 932, 3], // 14 Pro Max, 15 Plus e Pro Max, 16 Plus
  [402, 874, 3], // 16 Pro, 17
  [420, 912, 3], // Air
  [440, 956, 3], // 16 e 17 Pro Max
];

export const ABERTURAS_IPHONE = TAMANHOS.map(([largura, altura, densidade]) => ({
  url: `/abertura-${largura * densidade}x${altura * densidade}.png`,
  largura: largura * densidade,
  altura: altura * densidade,
  densidade,
  media: `(device-width: ${largura}px) and (device-height: ${altura}px) and (-webkit-device-pixel-ratio: ${densidade}) and (orientation: portrait)`,
}));
