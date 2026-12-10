const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const output = fs.mkdtempSync(path.join(os.tmpdir(), "tavue-dietary-"));
const compiled = spawnSync(process.execPath, [require.resolve("typescript/bin/tsc"), "--skipLibCheck", "--strict",
  "--module", "commonjs", "--target", "ES2022", "--outDir", output,
  "src/lib/dietary.ts", "src/lib/dietaryLabels.ts"], {stdio:"inherit"});
if (compiled.status !== 0) process.exit(compiled.status || 1);
const {dietaryFit, isForYou, isPlantForward, normalizeFoodProfile, riskFlags, ALLERGENS, EMPTY_FOOD_PROFILE} = require(path.join(output,"lib/dietary.js"));
const {dietaryLabel} = require(path.join(output,"lib/dietaryLabels.js"));
const profile = (diet, extra={}) => ({...EMPTY_FOOD_PROFILE,diet,...extra});
const dish = (dietary_evidence=[],menu_allergens=[],flags=[]) => ({flags,dietary_evidence,menu_allergens,spice_level:0});
assert.equal(ALLERGENS.length,14);
assert.deepEqual(normalizeFoodProfile({prefer:["vegetarian","vegan","spicy"],avoid:["contains_nuts","contains_shellfish","contains_dairy","raw"]}),
  {diet:"vegan",avoid:["raw"],allergens:["peanuts","tree_nuts","crustaceans","molluscs","milk"],preferSpicy:true});
assert.deepEqual(normalizeFoodProfile({diet:"none",avoid:["pork","alcohol","raw","raw","unknown"],allergens:["fish","unknown"],preferSpicy:false}),
  {diet:"none",avoid:["pork","alcohol","raw"],allergens:["fish"],preferSpicy:false});
assert.equal(dietaryFit(dish(["pescatarian","seafood"],["fish"]),profile("pescatarian")),"possible");
assert.equal(dietaryFit(dish(["seafood","meat"]),profile("pescatarian")),"conflict","fish soup with chicken stock");
assert.equal(dietaryFit(dish(["seafood"]),profile("pescatarian")),"ask","fish alone is not proof of no meat broth");
assert.equal(dietaryFit(dish([],[],["vegan"]),profile("vegan")),"ask","historical inferred flag is not proof");
assert.equal(dietaryFit(dish(["vegan"],["milk"]),profile("vegan")),"conflict");
assert.equal(dietaryFit(dish(["vegetarian","egg_free"],["milk"]),profile("lacto")),"possible");
assert.equal(dietaryFit(dish(["vegetarian","dairy_free"],["eggs"]),profile("ovo")),"possible");
assert.equal(dietaryFit(dish(["vegetarian"],["eggs"]),profile("lacto")),"conflict");
assert.equal(dietaryFit(dish(["pork_free","alcohol"]),profile("none",{avoid:["alcohol"]})),"conflict");
assert.equal(dietaryFit(dish(["vegan"]),profile("none",{avoid:["alcohol"]})),"ask");
assert.equal(dietaryFit(dish(["pork_free","pork"]),profile("none",{avoid:["pork"]})),"conflict");
assert.equal(dietaryFit(dish([],[],["raw"]),profile("none",{avoid:["raw"]})),"conflict");
assert.equal(dietaryFit(dish(["vegan"]),profile("none",{avoid:["raw"]})),"ask");
assert.equal(dietaryFit(dish(["cooked"]),profile("none",{avoid:["raw"]})),"possible");
assert.equal(isForYou(dish(["vegan"]),profile("flexitarian")),true);
assert.equal(isForYou(dish(["meat"]),profile("flexitarian")),true);
assert.equal(isPlantForward(dish(["vegetarian","meat"])),false);
assert.equal(isPlantForward(dish(["vegan"])),true);
assert.deepEqual(riskFlags(dish(["vegan"],["soy","peanuts"],["contains_nuts"]),profile("vegan",{allergens:["tree_nuts","peanuts","soy"]})),["tree_nuts","peanuts","soy"]);
assert.deepEqual(riskFlags(dish([],[],["contains_shellfish"]),profile("none",{allergens:["fish","molluscs","crustaceans"]})),["molluscs","crustaceans"]);
for (const lang of ["English","Chinese (Simplified)","Chinese (Traditional)","French","Italian","Spanish","Japanese","Korean","Thai"])
  assert.notEqual(dietaryLabel(lang,"molluscs"),"molluscs");
const { webcrypto } = require("node:crypto");
if (!globalThis.crypto) globalThis.crypto=webcrypto;
(async () => {
  const source = fs.readFileSync("worker/src/index.js", "utf8").replace(/"\.\/([a-z.-]+\.mjs)"/g, (_, file) => JSON.stringify(require("node:url").pathToFileURL(path.resolve("worker/src", file)).href));
  const {default:worker}=await import("data:text/javascript;base64,"+Buffer.from(source).toString("base64"));
  const prompts=[];
  globalThis.fetch=async (_url, options)=>{
    const payload=JSON.parse(options.body); prompts.push(payload.system);
    return Response.json({content:[{type:"text",text:JSON.stringify({dishes:[
      {flags:["vegetarian","pescatarian"],ingredients:["chicken stock","brandy","vegan bacon"],menu_allergens:["eggs","eggs","not-an-allergen"],dietary_evidence:["bad-tag","vegetarian"],image_url:null},
    ]})}]});
  };
  const scan=async body => {
    const response=await worker.fetch(new Request("https://tavue.test/scan",{
      method:"POST",headers:{"content-type":"application/json"},
      body:JSON.stringify({imageBase64:"ZHVtbXk=",targetLanguage:"English",...body}),
    }),{ANTHROPIC_API_KEY:"fixture-only",IMAGE_LOOKUP_CAP:"0"});
    assert.equal(response.status,200);
    return (await response.json()).dishes[0];
  };
  const legacy=await scan({});
  assert.equal(legacy.menu_allergens,undefined);
  assert.doesNotMatch(prompts[0],/dietary_evidence/);
  const current=await scan({menuDietaryVersion:1});
  assert.deepEqual(current.menu_allergens,["eggs"]);
  assert.deepEqual(current.dietary_evidence,["vegetarian","meat","alcohol"]);
  assert.deepEqual(current.flags,["vegetarian"]);
  assert.match(prompts[1],/A missing tag NEVER means allergen-free/);
  console.log("OK: preferences migration, dietary evidence, 14 allergens, and legacy/current scan payloads");
})().catch(error=>{console.error(error); process.exitCode=1;}).finally(()=>fs.rmSync(output,{recursive:true,force:true}));
