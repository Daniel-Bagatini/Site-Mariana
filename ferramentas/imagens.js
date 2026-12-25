// Faz as cópias leves das imagens, que são as que o site mostra: npm run imagens
//
// Os originais (assets/fotos/ e assets/fundo/) nunca são alterados. Rode de novo sempre que entrar
// uma foto nova; no index.html, ela é chamada por assets/leves/NOME.webp.
import { mkdir, readdir, rm } from "node:fs/promises";
import { parse } from "node:path";
import sharp from "sharp";

const FOTOS = "assets/fotos";
const LEVES = "assets/leves";

// A foto aparece com até 310 px de largura, em 3:4. O dobro disso basta para telas de celular.
const LARGURA = 640;
const ALTURA = 853;

await rm(LEVES, { recursive: true, force: true });
await mkdir(LEVES, { recursive: true });

async function salvar(imagem, nome) {
  const { width, height, size } = await imagem.toFile(`${LEVES}/${nome}`);
  console.log(`${nome}: ${width}x${height}, ${Math.round(size / 1024)} KB`);
}

for (const arquivo of await readdir(FOTOS)) {
  // "outside": o lado menor chega à medida e nada é cortado; o corte continua sendo do CSS (--foco)
  const foto = sharp(`${FOTOS}/${arquivo}`).autoOrient()
    .resize(LARGURA, ALTURA, { fit: "outside", withoutEnlargement: true });
  await salvar(foto.webp({ quality: 80, effort: 6 }), `${parse(arquivo).name}.webp`);
}

await salvar(sharp("assets/fundo/folhagem.webp").resize(1920).webp({ quality: 60, effort: 6 }), "folhagem.webp");
await salvar(sharp("assets/fundo/folhagem-celular.webp").resize(800).webp({ quality: 60, effort: 6 }), "folhagem-celular.webp");

// ---- Prévia que o WhatsApp mostra quando alguém envia o link ----
// 1200x630 é o tamanho padrão. O nome fica no meio porque alguns aplicativos cortam em quadrado.
const PREVIA = { width: 1200, height: 630 };

/** Uma foto com a moldura branca e a inclinação do carrossel. */
async function polaroide(nome, angulo, position = "centre") {
  const foto = await sharp(`${FOTOS}/${nome}`).autoOrient().resize(300, 400, { position })
    .extend({ top: 22, left: 21, right: 21, bottom: 69, background: "#fbfbfa" }).png().toBuffer();
  return sharp(foto).rotate(angulo, { background: "#0000" }).png().toBuffer();
}

const sombra = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
  <radialGradient id="g"><stop offset=".3" stop-color="#041409" stop-opacity=".75"/><stop offset="1" stop-color="#041409" stop-opacity=".15"/></radialGradient>
  <rect width="1200" height="630" fill="url(#g)"/></svg>`);

const fundo = await sharp("assets/fundo/folhagem.webp").resize({ ...PREVIA, fit: "cover" }).toBuffer();
await salvar(sharp(fundo).composite([
  { input: sombra },
  { input: await polaroide("francesinha-brilho.jpg", -8), left: -70, top: 50 },
  { input: await polaroide("coral-sol.jpg", 9), left: 850, top: 40 },
  { input: "assets/fundo/nome.svg", left: 300, top: 130 },
]).jpeg({ quality: 82, mozjpeg: true }), "previa.jpg");
