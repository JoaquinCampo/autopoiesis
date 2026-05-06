// Serialize Pi SessionEntry[] into a readable transcript for the synthesizer.
// Avoids importing the SDK type to keep this file dependency-light; we only
// touch fields documented on SessionEntryBase + SessionMessageEntry.

type AnyEntry = {
  type: string;
  id?: string;
  timestamp?: string;
  message?: { role?: string; content?: unknown } & Record<string, unknown>;
  summary?: string;
  customType?: string;
} & Record<string, unknown>;

function previewContent(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((c) => {
        if (typeof c === "string") return c;
        if (c && typeof c === "object" && "text" in c) return String((c as { text: unknown }).text);
        if (c && typeof c === "object" && "content" in c) return previewContent((c as { content: unknown }).content);
        return JSON.stringify(c);
      })
      .join("\n");
  }
  if (content && typeof content === "object") return JSON.stringify(content);
  return String(content ?? "");
}

export function entriesToTranscript(entries: unknown[], maxChars = 60_000): string {
  const lines: string[] = [];
  for (const raw of entries) {
    const e = raw as AnyEntry;
    if (e.type === "message" && e.message) {
      const role = e.message.role ?? "unknown";
      const body = previewContent(e.message.content);
      lines.push(`[${role}] ${body}`);
    } else if (e.type === "compaction" && typeof e.summary === "string") {
      lines.push(`[compaction-summary] ${e.summary}`);
    } else if (e.type === "branch_summary" && typeof e.summary === "string") {
      lines.push(`[branch-summary] ${e.summary}`);
    }
  }
  const full = lines.join("\n\n");
  if (full.length <= maxChars) return full;
  return full.slice(0, maxChars) + `\n\n[... truncated ${full.length - maxChars} chars]`;
}
