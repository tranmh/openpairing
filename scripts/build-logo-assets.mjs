#!/usr/bin/env node
// Renders every raster of the logo from public/icons/logo.svg, the one source
// of the artwork (colours: public/icons/logo.md).
//
//   node scripts/build-logo-assets.mjs
//
// Writes the app icons (public/icons/*.png), the favicon and the Next.js icon
// files (src/app/favicon.ico, icon.svg, apple-icon.png). logo-wide.svg / .png
// (icon + wordmark, for partner pages) are drawn by hand and not written here.
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const at = (...p) => path.join(root, ...p);

const GREEN = "#2E5E3A";
const DARK = "#1A1A1A";
const CREAM = "#E9E3D6";

// The artwork sits in a 200 × 200 box and spans x 13..187, y 15..149.
const ART_CENTER = { x: 100, y: 82 };

const source = await readFile(at("public/icons/logo.svg"), "utf8");
const art = source
  .replace(/^[\s\S]*?<svg[^>]*>/, "")
  .replace(/<\/svg>\s*$/, "")
  .replace(/<title>[\s\S]*?<\/title>/, "")
  .replace(/<!--[\s\S]*?-->/g, "")
  .replace(/\s+/g, " ")
  .trim();
for (const color of [GREEN, DARK, CREAM]) {
  if (!art.includes(color)) throw new Error(`logo.svg no longer uses ${color}`);
}

/** The artwork centred in the 200 × 200 box, scaled about its own centre. */
function centred(markup, scale) {
  const tx = 100 - ART_CENTER.x * scale;
  const ty = 100 - ART_CENTER.y * scale;
  return `<g transform="translate(${tx} ${ty}) scale(${scale})">${markup}</g>`;
}

const svg = (body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200">${body}</svg>\n`;

/** The icon on a cream tile; `radius` 0 = a full square. */
function tile({ scale, radius }) {
  return svg(
    `<rect width="200" height="200" rx="${radius}" fill="${CREAM}"/>${centred(art, scale)}`,
  );
}

/** White silhouette on transparent: what a notification badge may be. */
function silhouette(scale) {
  const mask = art
    .replaceAll(GREEN, "#fff")
    .replaceAll(DARK, "#fff")
    .replaceAll(CREAM, "#000");
  return svg(
    `<mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="200" height="200">` +
      `<rect width="200" height="200" fill="#000"/>${centred(mask, scale)}</mask>` +
      `<rect width="200" height="200" fill="#fff" mask="url(#m)"/>`,
  );
}

const png = (markup, size) =>
  sharp(Buffer.from(markup), { density: (72 * size) / 200 * 4 })
    .resize(size, size)
    .png({ compressionLevel: 9 })
    .toBuffer();

/** An .ico holding PNG entries (every current browser reads these). */
function ico(entries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(entries.length, 4);
  let offset = 6 + 16 * entries.length;
  const dir = entries.map(({ size, data }) => {
    const e = Buffer.alloc(16);
    e.writeUInt8(size, 0);
    e.writeUInt8(size, 1);
    e.writeUInt16LE(1, 4);
    e.writeUInt16LE(32, 6);
    e.writeUInt32LE(data.length, 8);
    e.writeUInt32LE(offset, 12);
    offset += data.length;
    return e;
  });
  return Buffer.concat([header, ...dir, ...entries.map((e) => e.data)]);
}

const appTile = tile({ scale: 0.82, radius: 44 });
// A favicon is shown at 16 px: the artwork fills the tile.
const smallTile = tile({ scale: 0.94, radius: 36 });
// Maskable: full bleed, the artwork inside the 80 % safe circle.
const maskable = tile({ scale: 0.7, radius: 0 });

const out = [
  ["public/icons/logo.png", await png(svg(centred(art, 1)), 512)],
  ["public/icons/icon-192.png", await png(appTile, 192)],
  ["public/icons/icon-512.png", await png(appTile, 512)],
  ["public/icons/icon-512-maskable.png", await png(maskable, 512)],
  ["public/icons/badge-96.png", await png(silhouette(1.05), 96)],
  ["src/app/apple-icon.png", await png(tile({ scale: 0.82, radius: 0 }), 180)],
  ["src/app/icon.svg", Buffer.from(smallTile)],
  [
    "src/app/favicon.ico",
    ico(
      await Promise.all(
        [16, 32, 48].map(async (size) => ({ size, data: await png(smallTile, size) })),
      ),
    ),
  ],
];

for (const [file, data] of out) {
  await writeFile(at(file), data);
  console.log(`${file}  ${data.length} bytes`);
}
