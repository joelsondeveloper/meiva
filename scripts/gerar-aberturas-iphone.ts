/**
 * Gera public/abertura-*.png, as telas de abertura do iPhone: fundo petróleo
 * com o símbolo no meio, igual ao primeiro quadro de components/entrada/abertura.tsx.
 *
 *   npx tsx scripts/gerar-aberturas-iphone.ts
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { ABERTURAS_IPHONE } from "../src/lib/marca/aberturas-iphone";

const raiz = path.resolve(__dirname, "..");
const icone = readFileSync(path.join(raiz, "docs/marca/final/svg/icone/meiva-icone.svg"));
const PETROLEO = "#0d5c57";
/** O mesmo tamanho da abertura na página: size-44 (176 px). */
const LADO = 176;

// Com vários núcleos o libvips travou no Windows ao compor as imagens grandes. São poucas: uma por vez basta.
sharp.concurrency(1);

async function gerar() {
  for (const { url, largura, altura, densidade } of ABERTURAS_IPHONE) {
    const lado = LADO * densidade;
    const simbolo = await sharp(icone, { density: (72 * lado) / 1024 }).resize(lado, lado).png().toBuffer();
    await sharp({ create: { width: largura, height: altura, channels: 3, background: PETROLEO } })
      .composite([{ input: simbolo, gravity: "centre" }])
      .png({ palette: true, colours: 32, compressionLevel: 9 })
      .toFile(path.join(raiz, "public", url));
    console.log(url);
  }
}

void gerar();
