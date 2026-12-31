const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const sharp = require("sharp");

async function main() {
  const root = path.resolve(__dirname, "..");
  const source = path.join(root, "assets", "turudrop-macos.svg");
  const iconset = path.join(root, "build", "TuruDrop.iconset");
  fs.mkdirSync(iconset, { recursive: true });
  const sizes = [16, 32, 64, 128, 256, 512];
  for (const size of sizes) {
    await sharp(source).resize(size, size).png().toFile(path.join(iconset, `icon_${size}x${size}.png`));
    await sharp(source).resize(size * 2, size * 2).png().toFile(path.join(iconset, `icon_${size}x${size}@2x.png`));
  }
  const output = path.join(root, "build", "icon.icns");
  if (fs.existsSync(output)) fs.unlinkSync(output);
  execFileSync("iconutil", ["-c", "icns", iconset, "-o", output], { stdio: "inherit" });
  fs.rmSync(iconset, { recursive: true, force: true });
  console.log("Generated TuruDrop macOS app icon:", output);
}
main().catch(error => { console.error(error); process.exit(1); });
