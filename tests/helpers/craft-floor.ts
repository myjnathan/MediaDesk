// Static Craft Floor check: flags a card-like class nested inside another card element.
const CARD_CLASS = /^(?:card|[a-z0-9-]+-card)$/;

function stripInterpolations(value: string): string {
  let out = "", i = 0;
  while (i < value.length) {
    if (value[i] === "$" && value[i + 1] === "{") {
      let depth = 1;
      for (i += 2; i < value.length && depth > 0; i++) {
        if (value[i] === "{") depth++;
        else if (value[i] === "}") depth--;
      }
      continue;
    }
    out += value[i++];
  }
  return out;
}

function classNameOf(attributes: string): string | null {
  const match = /className\s*=\s*/.exec(attributes);
  if (!match) return null;
  const start = match.index + match[0].length, opener = attributes[start];
  if (opener === '"' || opener === "'") {
    const end = attributes.indexOf(opener, start + 1);
    return end < 0 ? null : attributes.slice(start + 1, end);
  }
  if (opener !== "{") return null;
  let depth = 0, quote = "";
  for (let i = start; i < attributes.length; i++) {
    const ch = attributes[i]!;
    if (quote) { if (ch === quote && attributes[i - 1] !== "\\") quote = ""; continue; }
    if (ch === '"' || ch === "'" || ch === "`") quote = ch;
    else if (ch === "{" || ch === "}") {
      depth += ch === "{" ? 1 : -1;
      if (depth === 0) return attributes.slice(start + 1, i);
    }
  }
  return null;
}

export function nestedCards(text: string): string[] {
  const problems: string[] = [];
  const stack: Array<{ name: string; card: boolean }> = [];
  let i = 0;
  while (i < text.length) {
    const start = text.indexOf("<", i);
    if (start < 0) break;
    i = start;
    if (text.startsWith("<!--", i)) { const end = text.indexOf("-->", i + 4); i = end < 0 ? text.length : end + 3; continue; }
    if (text[i + 1] === "/") {
      const end = text.indexOf(">", i + 2);
      if (end < 0) break;
      const name = text.slice(i + 2, end).trim();
      for (let k = stack.length - 1; k >= 0; k--) if (stack[k]!.name === name) { stack.length = k; break; }
      i = end + 1;
      continue;
    }
    const open = /^<([A-Za-z][A-Za-z0-9_.-]*)/.exec(text.slice(i));
    if (!open) { i++; continue; }
    const name = open[1]!;
    let j = i + open[0].length, brace = 0, quote = "", attributes = "";
    for (; j < text.length; j++) {
      const ch = text[j]!;
      if (quote) { if (ch === quote && text[j - 1] !== "\\") quote = ""; continue; }
      if (ch === '"' || ch === "'" || ch === "`") { quote = ch; attributes += ch; }
      else if (ch === "{") { brace++; attributes += ch; }
      else if (ch === "}") { brace = Math.max(0, brace - 1); attributes += ch; }
      else if (brace > 0) attributes += ch;
      else if (ch === ">") break;
      else attributes += ch;
    }
    if (j >= text.length) break;
    const value = classNameOf(attributes);
    const card = value !== null && stripInterpolations(value).split(/\s+/).some(token => CARD_CLASS.test(token));
    if (card) {
      const ancestor = stack.find(item => item.card);
      if (ancestor) problems.push(`<${name}> card nested inside <${ancestor.name}> card`);
    }
    if (text[j - 1] !== "/") stack.push({ name, card });
    i = j + 1;
  }
  return problems;
}
