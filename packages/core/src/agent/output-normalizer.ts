// Post-response normalizer for Pi Agent / DeepSeek Harness outputs:
// 1. Separates <think>...</think> or <reasoning>...</reasoning> traces into a
//    dedicated reasoning field so reasoning models never dump raw tags into chat.
// 2. Strips empty conversational filler openings when followed by substantive content.
// 3. Repairs common Markdown glitches (heading space, unclosed code fences,
//    cramped spacing before tables/lists/headings) so rendering stays crisp.

export interface NormalizedAssistantReply {
  reply: string;
  reasoning?: string;
}

const THINK_BLOCK_RE = /<(think|reasoning)>([\s\S]*?)<\/\1>/gi;
const UNCLOSED_THINK_RE = /<(think|reasoning)>([\s\S]*)$/i;

const FILLER_OPENING_RE =
  /^(?:好的[，,！!。.\s]*|当然(?:可以)?[，,！!。.\s]*|没问题[，,！!。.\s]*|明白[，,！!。.\s]*)*(?:我很乐意为您[^。\n]*[。！!：:]?|我来帮您[^。\n]*[。！!：:]?|以下是[^：\n]{0,24}[：:]|这是一个很好的问题[。！!]?)\s*\n+/u;

function repairCodeFences(text: string): string {
  const lines = text.split("\n");
  let open = false;
  for (const line of lines) {
    if (/^\s*```/.test(line)) open = !open;
  }
  return open ? `${text}\n\`\`\`` : text;
}

function normalizeMarkdownSpacing(text: string): string {
  const lines = text.split("\n");
  const out: string[] = [];
  let inFence = false;

  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i]!;
    if (/^\s*```/.test(rawLine)) {
      if (!inFence && out.length > 0 && out[out.length - 1]!.trim().length > 0) {
        out.push("");
      }
      inFence = !inFence;
      out.push(rawLine.trimEnd());
      continue;
    }
    if (inFence) {
      out.push(rawLine);
      continue;
    }

    // A final line of social tags is not a malformed Markdown heading.
    if (/^#[^#\s]+(?:\s+#[^#\s]+)*\s*$/.test(rawLine) && out.some((text) => text.trim()) &&
        lines.slice(i + 1).every((text) => !text.trim())) {
      out.push(rawLine.trimEnd());
      continue;
    }
    // Fix missing space after ATX heading hashes: "###标题" -> "### 标题"
    let line = rawLine.replace(/^(#{1,6})([^\s#])/, "$1 $2").trimEnd();
    // Ensure a blank line before headings so Markdown blocks separate cleanly.
    if (/^#{1,6}\s+/.test(line) && out.length > 0 && out[out.length - 1]!.trim().length > 0) {
      out.push("");
    }
    out.push(line);
  }

  return out
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function normalizeAssistantReply(raw: string): NormalizedAssistantReply {
  if (typeof raw !== "string") return { reply: "" };
  const normalizedInput = raw.replace(/\r\n?/g, "\n");
  const reasoningParts: string[] = [];

  let stripped = normalizedInput.replace(THINK_BLOCK_RE, (_match, _tag: string, body: string) => {
    const trimmed = body.trim();
    if (trimmed.length > 0) reasoningParts.push(trimmed);
    return "";
  });

  const unclosed = UNCLOSED_THINK_RE.exec(stripped);
  if (unclosed) {
    const body = (unclosed[2] ?? "").trim();
    if (body.length > 0) reasoningParts.push(body);
    stripped = stripped.slice(0, unclosed.index);
  }

  let reply = stripped.trim();
  if (reply.length > 40) {
    const withoutFiller = reply.replace(FILLER_OPENING_RE, "").trim();
    if (withoutFiller.length > 0) reply = withoutFiller;
  }

  if (reply.length > 0) {
    reply = normalizeMarkdownSpacing(repairCodeFences(reply));
  }

  const reasoning = reasoningParts.join("\n\n").trim();
  return {
    reply,
    ...(reasoning.length > 0 ? { reasoning } : {}),
  };
}
