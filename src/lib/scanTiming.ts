// Show known server durations only. Never display arbitrary header text.
export function serverTimingLines(header?: string | null): string[] {
  const fields = (header ?? "").split(",").map(value => value.trim());
  const labels = {
    parse: "Server parse", modelheaders: "Parse to model headers", firstrow: "Parse to first row",
    reference: "Photo lookup", recovery: "Recovery save", photoqueue: "Photo wait",
  };
  return Object.entries(labels).flatMap(([key, title]) => {
    const match = fields.find(field => field.startsWith(key + ";"))?.match(/;dur=(\d{1,9}(?:\.\d+)?)$/);
    return match ? [title + " · " + (Number(match[1]) / 1000).toFixed(1) + " s"] : [];
  });
}
