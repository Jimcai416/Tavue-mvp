// Exercise the actual queue with local SQLite and simulated network/storage.
import { registerHooks } from 'node:module';
import { DatabaseSync } from 'node:sqlite';

const entry = new URL('../worker/src/gemini-preview.ts',import.meta.url).href;
const stubs = new Map([
  ['cloudflare:workers','export class DurableObject { constructor(ctx, env) { this.ctx=ctx; this.env=env; } }'],
  ['../../shared/dishPhotos','export const normalizeDishName = s => s.toLowerCase()'],
  ['./photo-candidates','export const menuPhotoNames = null, photoCandidates = null'],
  ['./index.js','export const privacyPage = null'],
]);
const hooks = registerHooks({
  resolve(specifier, context, resolve) {
    if (context.parentURL === entry) {
      if (stubs.has(specifier)) return { shortCircuit:true, url:'data:text/javascript,'+encodeURIComponent(stubs.get(specifier)) };
      if (specifier.startsWith('./photo-')) return resolve(specifier+'.ts',context);
    }
    return resolve(specifier,context);
  }
});
let PhotoQueue;
try {
  ({PhotoQueue} = await import(entry));
} finally {
  hooks.deregister();
}

export function queueFixture(t, parallelism, respond) {
  const db = new DatabaseSync(':memory:');
  t.after(()=>db.close());
  let alarm=null;
  const storage = {
    sql: {exec(sql,...args) {
      if (sql.trim().startsWith('CREATE TABLE')) return db.exec(sql);
      const rows = db.prepare(sql).all(...args);
      return { toArray:()=>rows, one:()=>rows[0], [Symbol.iterator]:()=>rows[Symbol.iterator]() };
    }},
    transactionSync(callback) {
      db.exec('BEGIN');
      try { const result=callback(); db.exec('COMMIT'); return result; }
      catch (error) { db.exec('ROLLBACK'); throw error; }
    },
    getAlarm:async()=>alarm,
    setAlarm:async at=>{alarm=at;},
    deleteAlarm:async()=>{alarm=null;},
  };
  const calls=[];
  const env = {GEMINI_API_KEY:'fixture',PHOTO_PARALLELISM:parallelism,PHOTO_ASSETS:{put:async()=>{}}};
  const create = () => new PhotoQueue({storage},env);
  const queue = create();
  t.mock.method(console,'info',()=>{});
  t.mock.method(console,'warn',()=>{});
  t.mock.method(globalThis,'fetch',async(_,init)=>{
    const {name}=JSON.parse(JSON.parse(init.body).contents[0].parts[0].text);
    calls.push(name);
    const reply=await respond?.(calls.length);
    return reply ?? Response.json({candidates:[{content:{parts:[{inlineData:{mimeType:'image/png',data:'AA=='}}]}}]});
  });
  async function enqueue(size,prefix='dish') {
    const names=Array.from({length:size},(_,i)=>prefix+i);
    return queue.enqueue('fixture-client',names.map(name=>({name,query:name,ingredients:[]})),names);
  }
  return {queue,create,enqueue,db,calls,alarm:()=>alarm};
}
