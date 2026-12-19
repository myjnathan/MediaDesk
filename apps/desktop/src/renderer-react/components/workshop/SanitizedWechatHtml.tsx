// Compile a restricted style sheet for the same typography the clipboard receives.
import { createElement, Fragment, useId, useLayoutEffect, useMemo, type ReactNode } from "react";

const BLOCKED_TAGS = new Set([
  "script",
  "style",
  "iframe",
  "object",
  "embed",
  "svg",
  "math",
  "form",
  "input",
  "button",
  "textarea",
  "select",
  "meta",
  "link",
  "base",
  "noscript",
]);

const ALLOWED_TAGS = new Set([
  "section",
  "article",
  "div",
  "header",
  "footer",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "p",
  "blockquote",
  "ul",
  "ol",
  "li",
  "pre",
  "code",
  "hr",
  "br",
  "strong",
  "b",
  "em",
  "i",
  "span",
  "sup",
  "sub",
  "a",
  "figure",
  "figcaption",
  "img",
  "table",
  "thead",
  "tbody",
  "tr",
  "th",
  "td",
]);

function safeUrl(raw: string | null, allowDataImage: boolean): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (allowDataImage && (/^data:image\/(?:png|jpeg|jpg|gif|webp);base64,/i.test(trimmed) || /^blob:/i.test(trimmed))) {
    return trimmed;
  }
  return null;
}

function classForTag(tag: string, element: Element): string | undefined {
  if (element.getAttribute("data-divider") === "numbered") return "pub-wx-divider-numbered";
  if (tag === "h1" || tag === "h2" || tag === "h3" || tag === "h4" || tag === "h5" || tag === "h6") {
    return `pub-wx-heading pub-wx-${tag}`;
  }
  if (tag === "p") return "pub-wx-p";
  if (tag === "blockquote") return "pub-wx-quote";
  if (tag === "ul" || tag === "ol") return "pub-wx-list";
  if (tag === "li") return "pub-wx-list-item";
  if (tag === "pre") return "pub-wx-pre";
  if (tag === "code") return "pub-wx-code";
  if (tag === "hr") return "pub-wx-hr";
  if (tag === "a") return "pub-wx-link";
  if (tag === "sup") return "pub-wx-sup";
  if (tag === "figure") return "pub-wx-figure";
  if (tag === "figcaption") return "pub-wx-figcaption";
  if (tag === "table") return "pub-wx-table";
  if (tag === "th" || tag === "td") return "pub-wx-cell";
  if (tag === "section" || tag === "article") return "pub-wx-root";
  return undefined;
}

const layoutProperties = new Set([
  "color", "background", "background-color", "border", "border-top", "border-left",
  "border-bottom", "border-radius", "font-size", "font-style", "font-weight", "line-height",
  "letter-spacing", "margin", "margin-top", "margin-bottom", "padding", "padding-left",
  "text-align", "text-decoration", "text-indent", "list-style-type", "white-space",
  "word-break", "overflow-wrap", "max-width", "height", "vertical-align",
]);

function layoutClass(element: Element, rules: Map<string, string>): string {
  const declarations: string[] = [];
  for (const part of (element.getAttribute("style") ?? "").split(";")) {
    const [name, value] = part.split(":").map((s) => s.trim());
    if (!name || !layoutProperties.has(name) || !value || value.length > 120) continue;
    if (!/^[a-zA-Z0-9#.% ,()-]+$/.test(value)) continue;
    if (value.includes("(") && !/^rgba?\([0-9.,% ]+\)$/.test(value)) continue;
    if (CSS.supports(name, value)) declarations.push(name + ":" + value);
  }
  if (!declarations.length) return "";
  const css = declarations.join(";");
  const id = rules.get(css) ?? "wx-format-" + rules.size;
  rules.set(css, id);
  return id;
}

function sanitizeNode(node: ChildNode, key: string, rules: Map<string, string>): ReactNode {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent;
  if (node.nodeType !== Node.ELEMENT_NODE) return null;

  const element = node as Element;
  const tag = element.tagName.toLowerCase();
  if (BLOCKED_TAGS.has(tag)) return null;

  const children: ReactNode[] = [];
  let idx = 0;
  for (const child of element.childNodes) {
    const rendered = sanitizeNode(child, `${key}-${idx}`, rules);
    idx += 1;
    if (rendered !== null && rendered !== undefined && rendered !== "") children.push(rendered);
  }

  if (!ALLOWED_TAGS.has(tag)) {
    return children.length > 0 ? createElement(Fragment, { key }, children) : null;
  }

  const className = [classForTag(tag, element), layoutClass(element, rules)].filter(Boolean).join(" ");
  if (tag === "br" || tag === "hr") {
    return createElement(tag, { key, className });
  }

  if (tag === "img") {
    const src = safeUrl(element.getAttribute("src"), true);
    const alt = element.getAttribute("alt") ?? "";
    if (!src || !src.startsWith("data:image/")) {
      return (
        <span key={key} className="pub-wx-img-placeholder" role="note">
          {alt ? `[图片占位：${alt}]` : "[图片占位]"}
        </span>
      );
    }
    return <img key={key} className="pub-wx-img" src={src} alt={alt} loading="lazy" />;
  }

  if (tag === "a") {
    const href = safeUrl(element.getAttribute("href"), false);
    if (!href) {
      return (
        <span key={key} className="pub-wx-link-disabled">
          {children}
        </span>
      );
    }
    return (
      <a key={key} className={className} href={href} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    );
  }

  const props: Record<string, unknown> = { key };

  if (className) props.className = className;
  const divider = element.getAttribute("data-divider");
  if (divider) props["data-divider"] = divider;

  return createElement(tag, props, children.length > 0 ? children : undefined);
}

export function SanitizedWechatHtml({ html }: { html: string }) {
  const scope = useId();
  const tree = useMemo(() => {
    const rules = new Map<string, string>();
    if (!html.trim() || typeof DOMParser === "undefined") return null;
    const doc = new DOMParser().parseFromString(html, "text/html");
    const nodes: ReactNode[] = [];
    let index = 0;
    for (const child of doc.body.childNodes) {
      const rendered = sanitizeNode(child, `wx-${index}`, rules);
      index += 1;
      if (rendered !== null && rendered !== undefined && rendered !== "") nodes.push(rendered);
    }
    return { nodes, rules };
  }, [html]);

  useLayoutEffect(() => {
    if (!tree) return;
    const sheet = new CSSStyleSheet();
    const selector = "#" + CSS.escape(scope);
    sheet.replaceSync(Array.from(tree.rules, ([css, name]) => selector + " ." + name + "{" + css + "}").join("\n"));
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    return () => {
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter((item) => item !== sheet);
    };
  }, [scope, tree]);

  return <div id={scope} className="pub-wx-body">{tree?.nodes}</div>;
}
