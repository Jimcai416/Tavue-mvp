// Extract only closed dish objects at root -> section -> row depth.
// The authoritative response is parsed independently after message_stop.
export async function readCompactProgress(body, publish, onRow) {
  let sectionStart = -1, header, section, sequence = 0;
  // Structured output orders the root and section metadata before their arrays.
  // Parse only the closed prefixes. Never try to finish an incomplete dish.
  function prefix(from, to, key) {
    const value = JSON.parse(text.slice(from,to) + "]}");
    if (!Array.isArray(value[key])) throw new Error("invalid_progress_header");
    return value;
  }
  if (!body) throw new Error("missing_model_stream");
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "", text = "", quoted = false, escaped = false, depth = 0, start = -1;
  let stop, usage, ended = false;
  const rows = [];
  function append(part) {
    const offset = text.length;
    text += part;
    if (text.length > 2000000) throw new Error("oversized_model_stream");
    for (let i = offset; i < text.length && (onRow ? sequence < 160 : rows.length < 12); i++) {
      const ch = text[i];
      if (quoted) {
        if (escaped) escaped = false;
        else if (ch === "\\") escaped = true;
        else if (ch === '"') quoted = false;
      } else if (ch === '"') quoted = true;
      else if (ch === "{") {
        if (++depth === 2 && onRow) {
          if (!header) header = prefix(0,i,"s");
          sectionStart = i;
          section = undefined;
        }
        if (depth === 3) {
          start = i;
          if (onRow && !section) section = prefix(sectionStart,i,"r");
        }
      } else if (ch === "}" && --depth === 2 && start >= 0) {
        const row = JSON.parse(text.slice(start, i + 1));
        start = -1;
        if (onRow) {
          onRow(header, section, row, sequence++);
          continue;
        }
        if (!Array.isArray(row.a) || ![row.o,row.t].every(v =>
          typeof v === "string" && v.trim() && v.length <= 250)) continue;
        if (row.o.trim().toLowerCase() === row.t.trim().toLowerCase()) continue;
        rows.push([row.o.trim(),row.t.trim(),null]);
        publish(rows.slice());
      }
    }
  }
  function event(line) {
    if (!line.startsWith("data:")) return;
    const frame = JSON.parse(line.slice(5));
    if (frame.type === "error") throw new Error("model_stream_error");
    if (frame.type === "content_block_start" && frame.content_block?.type === "text")
      append(frame.content_block.text ?? "");
    if (frame.type === "content_block_delta" && frame.delta?.type === "text_delta")
      append(frame.delta.text);
    if (frame.type === "message_delta") {
      stop = frame.delta?.stop_reason ?? stop;
      usage = frame.usage ?? usage;
    }
    if (frame.type === "message_stop") ended = true;
  }
  try {
    while (!ended) {
      const {done,value} = await reader.read();
      buffer += decoder.decode(value, {stream: !done});
      if (buffer.length > 4000000) throw new Error("oversized_model_event");
      const lines = buffer.split("\n");
      buffer = lines.pop();
      for (const line of lines) event(line);
      if (done) { if (buffer) event(buffer); break; }
    }
    if (!ended || stop !== "end_turn") throw new Error("incomplete_model_stream");
    return {content:[{type:"text",text}],stop_reason:stop,usage};
  } finally { void reader.cancel().catch(()=>{}); }
}
