// Render Pi SessionEntry[] into a synthesizer-friendly transcript: text only,
// tool calls compactly described, thinking blocks collapsed, encrypted blobs
// stripped. The synthesizer reads this; signal-to-noise matters.

type ContentItem = {
  type?: string;
  text?: string;
  thinking?: string;
  name?: string;
  arguments?: unknown;
  content?: unknown;
} & Record<string, unknown>;

type AnyEntry = {
  type: string;
  id?: string;
  timestamp?: string;
  message?: { role?: string; content?: unknown } & Record<string, unknown>;
  summary?: string;
} & Record<string, unknown>;

const TOOL_ARG_LIMIT = 240;
const TOOL_RESULT_LIMIT = 600;
const TEXT_LIMIT = 2_000;

function abbreviate(s: string, max: number): string {
  return s.length <= max ? s : `${s.slice(0, max)} …(+${s.length - max} chars)`;
}

function renderToolArgs(args: unknown): string {
  if (args == null) return "";
  let s: string;
  try { s = typeof args === "string" ? args : JSON.stringify(args); } catch { s = String(args); }
  return abbreviate(s, TOOL_ARG_LIMIT);
}

function renderContentArray(content: unknown): string[] {
  if (!Array.isArray(content)) return typeof content === "string" ? [abbreviate(content, TEXT_LIMIT)] : [];
  const lines: string[] = [];
  let thinkingCount = 0;
  for (const raw of content as ContentItem[]) {
    const t = raw?.type;
    if (t === "text" && typeof raw.text === "string") {
      lines.push(abbreviate(raw.text, TEXT_LIMIT));
    } else if (t === "thinking") {
      thinkingCount += 1;
    } else if (t === "toolCall") {
      const args = renderToolArgs(raw.arguments);
      lines.push(`→ tool ${raw.name ?? "?"}(${args})`);
    } else if (t === "toolResult") {
      const body = typeof raw.content === "string" ? raw.content : JSON.stringify(raw.content ?? "");
      lines.push(`← result ${abbreviate(body, TOOL_RESULT_LIMIT)}`);
    } else if (typeof raw === "string") {
      lines.push(abbreviate(raw, TEXT_LIMIT));
    } else {
      // unknown content shape; render type only, skip payload
      lines.push(`(${t ?? "unknown"})`);
    }
  }
  if (thinkingCount > 0) lines.push(`(thinking x${thinkingCount})`);
  return lines;
}

function renderMessageEntry(e: AnyEntry): string | null {
  const role = e.message?.role ?? "unknown";
  if (role === "bashExecution") {
    const cmd = (e.message as { command?: string })?.command ?? "";
    const out = (e.message as { output?: string })?.output ?? "";
    return `[bash] $ ${abbreviate(cmd, TOOL_ARG_LIMIT)}\n${abbreviate(out, TOOL_RESULT_LIMIT)}`;
  }
  if (role === "branchSummary" || role === "compactionSummary") {
    const summary = (e.message as { summary?: string })?.summary ?? "";
    return `[${role}] ${abbreviate(summary, TEXT_LIMIT)}`;
  }
  const lines = renderContentArray(e.message?.content);
  if (lines.length === 0) return null;
  return `[${role}] ${lines.join("\n")}`;
}

export function entriesToTranscript(entries: unknown[], maxChars = 60_000): string {
  const out: string[] = [];
  for (const raw of entries) {
    const e = raw as AnyEntry;
    if (e.type === "message") {
      const rendered = renderMessageEntry(e);
      if (rendered) out.push(rendered);
    } else if (e.type === "compaction" && typeof e.summary === "string") {
      out.push(`[compaction-summary] ${abbreviate(e.summary, TEXT_LIMIT)}`);
    } else if (e.type === "branch_summary" && typeof e.summary === "string") {
      out.push(`[branch-summary] ${abbreviate(e.summary, TEXT_LIMIT)}`);
    }
  }
  const full = out.join("\n\n");
  if (full.length <= maxChars) return full;
  return full.slice(0, maxChars) + `\n\n[... truncated ${full.length - maxChars} chars]`;
}
