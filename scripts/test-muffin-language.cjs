const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");

const saved = new Map();
let tags = ["de-DE", "zh-Hant-HK", "en-GB"];
const packages = {
  "expo-localization": {getLocales: () => tags.map(languageTag => ({ languageTag }))},
  "react": {},
  "@react-native-async-storage/async-storage": { default: {
    getItem: async key => saved.get(key), setItem: async (key, value) => saved.set(key, value)
  }},
  "./storage": { readMigratedValue: async key => saved.get(key) },
};
function load(name) {
  const src = fs.readFileSync("src/lib/"+name+".ts", "utf8");
  const js = ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const out = {};
  new Function("exports","require",js)(out,id=>packages[id]);
  return out;
}
packages["./systemLanguage"] = load("systemLanguage");
const {resolveUiLanguage: resolve} = packages["./systemLanguage"];
(async () => {
  const lib = load("i18n");
  const locales = ["en-GB","zh-HK","zh-Hans-HK","fr-CA","it","es-MX","ja-JP","ko-KR","th-TH"];
  assert.deepEqual(locales.map(tag=>resolve([tag])),lib.LANGUAGES.map(l=>l.code));
  assert.equal(resolve(["pl-PL"]), "English");
  assert.equal(resolve(["zh_TW"]), "Chinese (Traditional)");
  assert.equal(resolve(["zh-Hant-CN"]), "Chinese (Traditional)");
  assert.equal(load("currency").CURRENCIES.length,13);
  assert.equal(load("dietary").ALLERGENS.length,14);
  await lib.initLanguage();
  assert.equal(lib.getUiLanguage(),"Chinese (Traditional)");
  lib.setLanguage("Thai");
  assert.equal(lib.getUiLanguage(),"Chinese (Traditional)");
  lib.setUiLanguage("Japanese");
  tags=["fr-FR"];
  lib.refreshSystemLanguage();
  assert.equal(lib.getUiLanguage(),"Japanese");
  const restart=load("i18n");
  await restart.initLanguage();
  assert.equal(restart.getUiLanguage(),"Japanese");
  restart.setUiLanguage("system");
  assert.equal(restart.getUiLanguage(),"French");
  tags=["ko-KR"];
  restart.refreshSystemLanguage();
  assert.equal(restart.getUiLanguage(),"Korean");
  assert.equal(restart.getLanguage(),"Thai");
  console.log("PASS system fallback, independent menu target, saved override, foreground and catalogue sizes");
})().catch(error=>{console.error(error);process.exitCode=1});
