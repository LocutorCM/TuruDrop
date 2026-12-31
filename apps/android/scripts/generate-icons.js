const fs = require("node:fs");
const path = require("node:path");
const sharp = require("sharp");

async function main() {
  const root = path.resolve(__dirname, "..");
  const source = path.join(root, "assets", "turudrop-android.svg");
  const res = path.join(root, "android", "app", "src", "main", "res");
  const densities = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };
  for (const [density, size] of Object.entries(densities)) {
    const dir = path.join(res, `mipmap-${density}`);
    fs.mkdirSync(dir, { recursive: true });
    const png = await sharp(source).resize(size, size).png().toBuffer();
    fs.writeFileSync(path.join(dir, "ic_launcher.png"), png);
    fs.writeFileSync(path.join(dir, "ic_launcher_round.png"), png);
  }
  const anydpi = path.join(res, "mipmap-anydpi-v26");
  if (fs.existsSync(anydpi)) {
    for (const name of ["ic_launcher.xml", "ic_launcher_round.xml"]) {
      const file = path.join(anydpi, name);
      if (fs.existsSync(file)) fs.unlinkSync(file);
    }
  }
  console.log("Generated TuruDrop Android launcher icons.");
}
main().catch(error => { console.error(error); process.exit(1); });
