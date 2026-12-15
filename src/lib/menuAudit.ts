import type { Dish, PhotoJobStatus } from "../types";

// Built only on demand in the local diagnostics view. Never send section
// names to analytics or use these counts to change a scan or an order.
export function menuAudit(dishes: readonly Dish[], job?: PhotoJobStatus) {
  const sections = new Map<string, number>();
  let options = 0, units = 0, multiple = 0, notes = 0;
  for (const dish of dishes) {
    const key = dish.original_category?.trim() || dish.category?.trim() || "—";
    sections.set(key, (sections.get(key) ?? 0) + 1);
    options += dish.menu_addons?.length ?? 0;
    if (dish.printed_note?.trim()) notes++;
    const price = dish.price ?? "";
    if (/[/／]\s*\d*\s*(?:kg|g|mg|ml|cl|l|oz|lb|pcs?)\b/i.test(price)) units++;
    else if (/\d.*[/／].*\d/.test(price)) multiple++;
  }
  const summary = [
    "Rows · " + dishes.length + " · Attached options · " + options,
    "Notes · " + notes + " · Unit prices · " + units + " · Multi-price · " + multiple,
  ];
  if (!job) summary.push("Photos · No job attached");
  else if (job.images.length !== dishes.length) summary.push("Photos · Row count mismatch");
  else {
    summary.push("Server images · " + job.images.filter(Boolean).length + " / " + dishes.length,
      "Pending · " + job.pending + " · Unavailable · " + job.unavailable);
    if (job.states?.length === dishes.length) {
      const counts = new Map<string, number>();
      for (const state of job.states) counts.set(state, (counts.get(state) ?? 0) + 1);
      summary.push([...counts].map(([state, count]) => state + " " + count).join(" · "));
    }
  }
  return [...summary, "", ...[...sections].map(([key, count]) => key + " · " + count)].join("\n");
}
