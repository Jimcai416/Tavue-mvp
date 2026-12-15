import type { ScanResult, Dish } from "../types";
export type PagePreview = {name:string; label:string; price?:string};
export type PageListener = (page:number, rows:PagePreview[], live?:ScanResult)=>void;

// Split on bytes first so a Chinese character can straddle native chunks.
// A preview can never be mistaken for a final menu on a truncated stream.
export async function readScanStream(response:Response, notify:PageListener, signal?:AbortSignal):Promise<Response> {
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Missing scan stream");
  const decoder = new TextDecoder();
  const dishes: Dish[] = [];
  let pending = new Uint8Array(0);
  try {
    while (!signal?.aborted) {
      const {value,done} = await reader.read();
      if (done || signal?.aborted) break;
      const bytes = new Uint8Array(pending.length+value.length);
      bytes.set(pending);
      bytes.set(value,pending.length);
      if (bytes.length>4_000_000) throw new Error("Oversized scan event");
      let start = 0;
      for (let i=0;i<bytes.length;i++) {
        if (bytes[i]!==10) continue;
        const event = JSON.parse(decoder.decode(bytes.slice(start,i)));
        start=i+1;
        if (event.type==="result" && Number.isInteger(event.status) && event.body) {
          return new Response(JSON.stringify(event.body),{status:event.status,headers:{
            ...(typeof event.model === "string" && /^claude-[a-z0-9-]{3,60}$/.test(event.model)
              ? {"X-Tavue-Model":event.model} : {}),
            "Server-Timing":event.timing || "", "X-Tavue-Scan-Mode":event.mode || ""
          }});
        }
        if (event.type === "dish") {
          const d = event.dish;
          if (dishes.length >= 160 || event.index !== dishes.length ||
              !d || typeof d.original_name !== "string" || !d.original_name.trim() ||
              typeof d.translated_name !== "string" || !d.translated_name.trim() ||
              !(d.price === null || typeof d.price === "string") ||
              !Array.isArray(d.flags) || typeof event.language !== "string" ||
              !(event.currency === null || typeof event.currency === "string")) continue;
          dishes.push(d);
          notify(0, [], { dishes: dishes.slice(), cuisine: "", menu_language: event.language,
            currency: event.currency, details_pending: true, page_count: 1 });
          continue;
        }
        if (event.type==="page" && [0,1].includes(event.index) && Array.isArray(event.rows) &&
            event.rows.length<=160 && event.rows.every((r:unknown)=>Array.isArray(r) &&
              typeof r[0]==="string" && typeof r[1]==="string" && (r[2]===null || typeof r[2]==="string"))) {
          notify(event.index,event.rows.map(([name,label,price]:string[])=>({name,label,price:price || undefined})));
        }
      }
      pending=bytes.slice(start);
    }
    throw new Error("Incomplete scan stream");
  } finally { void reader.cancel().catch(()=>{}); }
}
