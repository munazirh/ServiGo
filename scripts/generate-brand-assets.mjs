import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const logoDir = path.join(repoRoot, "design-assets", "logo");
const publicDir = path.join(repoRoot, "frontend", "public");

const require = createRequire(path.join(repoRoot, "frontend", "package.json"));
const { Resvg } = require("@resvg/resvg-js");
const sharp = require("sharp");
const pngToIcoMod = require("png-to-ico");
const pngToIco = pngToIcoMod.default || pngToIcoMod;

function readSvgInner(filePath) {
  const raw = fs.readFileSync(filePath, "utf8");
  const match = raw.match(/<svg[^>]*>([\s\S]*?)<\/svg>/i);
  if (!match) {
    throw new Error(`Invalid SVG markup in ${filePath}`);
  }
  return match[1].trim();
}

function renderSvgToRawPng(svgMarkup, width) {
  const resvg = new Resvg(svgMarkup, {
    fitTo: { mode: "width", value: width },
  });
  return resvg.render().asPng();
}

async function writeOptimizedPng(rawPng, outPath, { palette = true } = {}) {
  const outBuf = await sharp(rawPng)
    .png({
      compressionLevel: 9,
      effort: 10,
      palette,
    })
    .toBuffer();
  fs.writeFileSync(outPath, outBuf);
  return outBuf.byteLength;
}

function wrapBadgeSvg({ symbolInner, bgColor = "#073d35", radius = 0, scale = 0.88 }) {
  const offset = Number(((64 * (1 - scale)) / 2).toFixed(2));
  const rect = radius > 0
    ? `<rect width="64" height="64" rx="${radius}" fill="${bgColor}"/>`
    : `<rect width="64" height="64" fill="${bgColor}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">${rect}<g transform="translate(${offset} ${offset}) scale(${scale})">${symbolInner}</g></svg>`;
}

async function main() {
  fs.mkdirSync(publicDir, { recursive: true });

  // 1. Verify and copy vector favicons
  const faviconSrc = path.join(logoDir, "favicon.svg");
  const faviconSvgBuf = fs.readFileSync(faviconSrc);
  if (faviconSvgBuf.byteLength >= 2048) {
    throw new Error(`favicon.svg exceeds 2KB limit (${faviconSvgBuf.byteLength} bytes)`);
  }
  fs.copyFileSync(faviconSrc, path.join(publicDir, "favicon.svg"));
  fs.copyFileSync(
    path.join(logoDir, "safari-pinned-tab.svg"),
    path.join(publicDir, "safari-pinned-tab.svg")
  );

  // 2. Render multi-size favicons (16, 32, 48 -> favicon.ico + individual PNGs)
  const faviconSvg = faviconSvgBuf.toString("utf8");
  const raw16 = renderSvgToRawPng(faviconSvg, 16);
  const raw32 = renderSvgToRawPng(faviconSvg, 32);
  const raw48 = renderSvgToRawPng(faviconSvg, 48);

  const b16 = await writeOptimizedPng(raw16, path.join(publicDir, "favicon-16x16.png"));
  const b32 = await writeOptimizedPng(raw32, path.join(publicDir, "favicon-32x32.png"));
  const icoBuf = await pngToIco([raw16, raw32, raw48]);
  fs.writeFileSync(path.join(publicDir, "favicon.ico"), icoBuf);

  // 3. PWA & Apple touch icons from white-on-forest symbol source
  const whiteSymbolInner = readSvgInner(path.join(logoDir, "servigo-symbol-white.svg"));

  // Apple touch icon: 180x180, solid forest background, zero transparency, generous safe padding
  const appleSvg = wrapBadgeSvg({ symbolInner: whiteSymbolInner, radius: 0, scale: 0.76 });
  const bApple = await writeOptimizedPng(
    renderSvgToRawPng(appleSvg, 180),
    path.join(publicDir, "apple-touch-icon.png")
  );

  // Android Chrome 192 & 512 (squircle badge)
  const androidSvg = wrapBadgeSvg({ symbolInner: whiteSymbolInner, radius: 15, scale: 0.84 });
  const b192 = await writeOptimizedPng(
    renderSvgToRawPng(androidSvg, 192),
    path.join(publicDir, "android-chrome-192x192.png")
  );
  const b512 = await writeOptimizedPng(
    renderSvgToRawPng(androidSvg, 512),
    path.join(publicDir, "android-chrome-512x512.png")
  );

  // Maskable 512x512: solid full-bleed forest canvas, symbol scaled ~66% safely inside central 80% circle
  const maskableSvg = wrapBadgeSvg({ symbolInner: whiteSymbolInner, radius: 0, scale: 0.66 });
  const bMask = await writeOptimizedPng(
    renderSvgToRawPng(maskableSvg, 512),
    path.join(publicDir, "maskable-512x512.png")
  );

  // 4. Open Graph social card (1200x630)
  const ogSvg = fs.readFileSync(path.join(logoDir, "og-image.svg"), "utf8");
  const bOg = await writeOptimizedPng(
    renderSvgToRawPng(ogSvg, 1200),
    path.join(publicDir, "og-image.png"),
    { palette: false }
  );

  console.log("Generated web brand assets in frontend/public/:");
  console.log(`  favicon.svg              ${faviconSvgBuf.byteLength} B`);
  console.log(`  favicon.ico              ${icoBuf.byteLength} B`);
  console.log(`  favicon-16x16.png        ${b16} B`);
  console.log(`  favicon-32x32.png        ${b32} B`);
  console.log(`  apple-touch-icon.png     ${bApple} B`);
  console.log(`  android-chrome-192.png   ${b192} B`);
  console.log(`  android-chrome-512.png   ${b512} B`);
  console.log(`  maskable-512x512.png     ${bMask} B`);
  console.log(`  og-image.png             ${bOg} B`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
