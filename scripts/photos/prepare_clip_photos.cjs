// Run from any directory with Node.js and Python Pillow installed.
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const vm = require("node:vm");
const ts = require("typescript");

const root = path.resolve(__dirname, "../..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

function moduleExports(source) {
  const context = { exports: {} };
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  vm.runInNewContext(outputText, context);
  return context.exports;
}

const { dishPhotoCatalog } = moduleExports(read("shared/dishPhotoCatalog.ts"));
const { menuAnchors, corrections } = moduleExports(
  read("src/lib/laPetitFrance.ts") + "\nexport { menuAnchors, corrections };",
);
const component = read("src/components/GeneratedDishPhoto.tsx");
const photoPaths = new Map();
const illustrated = Object.fromEntries(
  Array.from(component.matchAll(/\["([^"]+)", require\("\.\.\/\.\.\/(assets\/generated-dishes\/([^"]+)\.jpg)"\)\]/g),
    ([, name, file, asset]) => {
      photoPaths.set(asset, file);
      return [name, asset];
    }),
);
const names = (value) => value.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
  .replace(/[’']/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const references = dishPhotoCatalog.filter((photo) => photo.approved).map((photo) => {
  const asset = `reference-${photo.id}`;
  photoPaths.set(asset, `assets/dishes/${photo.asset}`);
  return {
    asset, author: photo.author, license: photo.license, licenseUrl: photo.licenseUrl, sourceUrl: photo.sourceUrl,
    names: [...new Set([photo.name, ...photo.aliases].map(names))], proteins: photo.proteins,
  };
});
const signatures = component.match(/const menuSignatures = (\[[\s\S]*?\]);/);
const variants = component.match(/const frenchNameVariants[^\n]+new Map\((\[[\s\S]*?\])\);/);
if (!signatures || !variants || Object.keys(illustrated).length !== 26 || !references.length) {
  throw new Error("Could not read the curated Tavue photo catalog.");
}

const clip = path.join(root, "targets/clip");
const catalog = path.join(clip, "DishPhotos.xcassets");
const info = { author: "xcode", version: 1 };
const write = (file, value) => fs.writeFileSync(file, JSON.stringify(value, null, 2) + "\n");
fs.mkdirSync(catalog, { recursive: true });
write(path.join(catalog, "Contents.json"), { info });

const resize = [
  "import json, sys",
  "from pathlib import Path",
  "from PIL import Image, ImageOps",
  "for source, destination in json.load(sys.stdin):",
  "    with Image.open(source) as original:",
  "        image = ImageOps.exif_transpose(original).convert('RGB')",
  "        image.thumbnail((620, 620), Image.Resampling.LANCZOS)",
  "        image.save(Path(destination), format='JPEG', quality=82, optimize=True)",
].join("\n");
const images = [...photoPaths].map(([name, file]) => {
  const set = path.join(catalog, `${name}.imageset`);
  fs.mkdirSync(set, { recursive: true });
  write(path.join(set, "Contents.json"), { images: [{ filename: "photo.jpg", idiom: "universal" }], info });
  return [path.join(root, file), path.join(set, "photo.jpg")];
});
execFileSync(process.platform === "win32" ? "python" : "python3", ["-c", resize], {
  input: JSON.stringify(images), stdio: ["pipe", "inherit", "inherit"],
});
write(path.join(clip, "DishPhotoIndex.json"), {
  illustrated,
  references,
  menuSignatures: vm.runInNewContext(signatures[1]),
  spellingVariants: Object.fromEntries(vm.runInNewContext(variants[1])),
  menuAnchors,
  corrections: corrections.map(({ variants, price, evidence, dish }) => ({
    variants, price, evidence: evidence?.source,
    dish: { original_name: dish.original_name, translated_name: dish.translated_name, description: dish.description },
  })),
});
console.log(`Prepared ${images.length} App Clip photos.`);
