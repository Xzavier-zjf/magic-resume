import sharp from "sharp";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const source = resolve(root, "public/icon.png");
const buildDir = resolve(root, "build");
await mkdir(buildDir, { recursive: true });

const png256 = await sharp(source)
  .resize(256, 256, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
  .png()
  .toBuffer();

// Modern Windows accepts PNG-compressed images inside ICO containers.
const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(1, 4);

const entry = Buffer.alloc(16);
entry.writeUInt8(0, 0); // 0 means 256 pixels
entry.writeUInt8(0, 1);
entry.writeUInt8(0, 2);
entry.writeUInt8(0, 3);
entry.writeUInt16LE(1, 4);
entry.writeUInt16LE(32, 6);
entry.writeUInt32LE(png256.length, 8);
entry.writeUInt32LE(header.length + entry.length, 12);

await writeFile(resolve(buildDir, "icon.ico"), Buffer.concat([header, entry, png256]));
await sharp(source).resize(512, 512).png().toFile(resolve(buildDir, "icon.png"));
console.log("Generated build/icon.ico and build/icon.png");
