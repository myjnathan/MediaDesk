// Tolerant HTML tree shared by the article renderer and its metadata collectors.

import type { HtmlToken } from "./html-tokenizer.ts";

export interface ElementNode {
  kind: "element";
  tag: string;
  attrs: Record<string, string>;
  children: HtmlNode[];
}

export interface TextNode {
  kind: "text";
  value: string;
}

export type HtmlNode = ElementNode | TextNode;

export function buildTree(tokens: HtmlToken[]): ElementNode {
  const root: ElementNode = { kind: "element", tag: "#root", attrs: {}, children: [] };
  const stack: ElementNode[] = [root];
  for (const token of tokens) {
    const top = stack[stack.length - 1]!;
    if (token.type === "text") {
      top.children.push({ kind: "text", value: token.value });
    } else if (token.type === "start") {
      const node: ElementNode = { kind: "element", tag: token.name, attrs: token.attrs, children: [] };
      top.children.push(node);
      if (!token.selfClosing) stack.push(node);
    } else {
      for (let i = stack.length - 1; i >= 1; i -= 1) {
        if (stack[i]!.tag === token.name) {
          stack.length = i;
          break;
        }
      }
    }
  }
  return root;
}

export function textContent(node: HtmlNode): string {
  if (node.kind === "text") return node.value;
  let out = "";
  for (const child of node.children) out += textContent(child);
  return out;
}

export function collapse(value: string): string {
  return value.replace(/[ \t\f\v ]+/g, " ").replace(/\s*\n\s*/g, " ").replace(/ {2,}/g, " ");
}

export function normalizeInline(value: string): string {
  return value
    .replace(/[ \t\f\v ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function walk(nodes: HtmlNode[], visit: (node: ElementNode) => void): void {
  for (const node of nodes) {
    if (node.kind !== "element") continue;
    visit(node);
    walk(node.children, visit);
  }
}
