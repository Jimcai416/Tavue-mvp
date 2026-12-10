// OCR text is used to find areas to magnify, never to validate or supply a price.
export type CropLocatorLine = { text: string; x: number; y: number; width: number; height: number };
export type CompactScanCrop = { x: number; y: number; width: number; height: number };
const priced = /(?:[£€$¥￥₩]|(?:^|\s)(?:GBP|EUR|USD|RMB|JPY|THB)\s*)\s*[0-9lI]/iu;
const startsWithMoney = /^\s*(?:[£€$¥￥₩]|(?:GBP|EUR|USD|RMB|JPY|THB)\s)\s*[0-9lI]/iu;
const modifierWords = /(?:^\s*[+＊*]|\+|^\s*(?:available|add|extra|upgrade|supplement)\b|(?:^|\s)\d+\s*(?:g|9|oz|ml)\b)/iu;
const secondaryHeadings = /^(?:sides?|side dishes|side orders|accompagnements|contorni|guarniciones|配菜|小菜|サイドメニュー|사이드)\s*[:：]?$/iu;

export function planCompactScanCrops(input: CropLocatorLine[]): CompactScanCrop[] {
  const lines = input.filter(l => typeof l.text === "string" && l.text.trim()
    && [l.x,l.y,l.width,l.height].every(Number.isFinite) && l.x >= 0 && l.y >= 0
    && l.width > 0 && l.height > 0 && l.x + l.width <= 1.005 && l.y + l.height <= 1.005);
  // Use dominant left edges of name-like text to prevent a tall crop from
  // pulling in the same horizontal line in the neighboring column.
  const groups: { x: number; n: number }[] = [];
  for (const line of [...lines].sort((a,b) => a.x-b.x)) {
    if (startsWithMoney.test(line.text) || !/\p{L}/u.test(line.text)) continue;
    const near = groups.find(g => Math.abs(g.x-line.x) <= .055);
    if (near) near.n += 1;
    else groups.push({x:line.x,n:1});
  }
  const edges = groups.filter(g => g.n >= 4).map(g => g.x)
    .filter((x,i,arr) => i === 0 || x-arr[i-1] >= .21);
  if (!edges.length) return [];
  const candidates: { col: number; left: number; right: number; y: number; end: number; kind: "extra" | "section" }[] = [];
  for (const [col,x] of edges.entries()) {
    const right = (edges[col+1] ?? 1) - .012;
    const items = lines.filter(l => l.x >= x-.04 && l.x <= right).sort((a,b)=>a.y-b.y);
    const labels = items.filter(l => !startsWithMoney.test(l.text));
    const base = labels.filter(l => items.some(m =>
      startsWithMoney.test(m.text) && m.x >= x+.13 && Math.abs(l.y-m.y)<.009
    ) || (priced.test(l.text) && !modifierWords.test(l.text)));
    for (const line of labels) {
      if (secondaryHeadings.test(line.text.trim())) {
        const below = items.filter(l => l.y > line.y+.007 && l.y < line.y+.107);
        const prices = below.filter(l=>priced.test(l.text));
        const following = below.filter(l => prices.some(p => Math.abs(p.y-l.y) < .014) && /[\p{L}\p{N}]/u.test(l.text));
        if (following.length < 3 || prices.length < 2) continue;
        const end = Math.max(...following.map(l=>l.y+l.height));
        const edge = Math.max(...following.map(l=>l.x+l.width));
        candidates.push({col,left:x-.016,right:Math.min(right,edge+.012),y:line.y-.011,end:end+.012,kind:"section"});
        continue;
      }
      if (!priced.test(line.text) || !modifierWords.test(line.text) || line.text.length>72) continue;
      const parent = base.filter(l => l.y < line.y-.006 && l.y >= line.y-.105).at(-1);
      if (!parent) continue;
      const edge = Math.max(line.x+line.width,parent.x+parent.width,
        ...items.filter(l=>l.y>=parent.y-.003 && l.y<=line.y+.003).map(l=>l.x+l.width));
      candidates.push({col,left:x-.016,right:Math.min(right,edge+.02),y:parent.y-.009,end:line.y+line.height+.009,kind:"extra"});
    }
  }
  const globs: typeof candidates = [];
  for (const c of candidates.sort((a,b)=>a.col-b.col||a.y-b.y)) {
    const previous = globs.at(-1);
    if (previous?.col === c.col && previous.kind === "extra" && c.kind === "extra" &&
        c.y-previous.end <= .035 && c.end-previous.y <= .16) {
      previous.end=Math.max(previous.end,c.end);
      previous.right=Math.max(previous.right,c.right);
    } else globs.push({...c});
  }
  // If there are more than four ambiguous areas this page is not a compact
  // candidate; do not silently drop evidence to fit the verification budget.
  if (globs.length > 4) return [];
  return globs.map(r=>({
    x:Math.max(0,r.left), y:Math.max(0,r.y),
    width:Math.min(1,r.right)-Math.max(0,r.left), height:Math.min(1,r.end)-Math.max(0,r.y),
  })).filter(r=>r.width>=.12 && r.height>=.018);
}
