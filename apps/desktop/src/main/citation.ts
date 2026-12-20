import { createHash } from 'node:crypto';
import {
  LOCAL_PAGE_NAME,
  MAX_CITATION_PATH_CHARS,
  isValidSelection,
} from './side-page-policy.ts';

const BACKSLASH = String.fromCharCode(92);
const QUOTE = String.fromCharCode(34);

function escapeCode(code: number): boolean {
  return code < 0x20 ||
    (code >= 0x7f && code <= 0x9f) ||
    code === 0x061c ||
    code === 0x200e || code === 0x200f ||
    (code >= 0x2028 && code <= 0x202e) ||
    (code >= 0x2066 && code <= 0x2069) ||
    code === 0xfeff;
}

function esc(value: string): string {
  let out = QUOTE;
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    const ch = value[i];
    if (ch === QUOTE || ch === BACKSLASH) out += BACKSLASH + ch;
    else if (escapeCode(code)) out += BACKSLASH + "u" + code.toString(16).padStart(4, "0");
    else out += ch;
  }
  return out + QUOTE;
}

export function citation(original: string, final: string, article: string, selection: string, at: Date): string {
  if (typeof original !== 'string' || typeof final !== 'string' || typeof article !== 'string' || typeof selection !== 'string') throw new Error('citation: invalid input type');
  if (!(at instanceof Date) || Number.isNaN(at.getTime())) throw new Error('citation: invalid date');
  if (!isValidSelection(selection)) throw new Error('citation: invalid selection');
  const offset = article.indexOf(selection);
  if (offset < 0) throw new Error('citation: selection not in article');
  let from: string, to: string;
  if (original === LOCAL_PAGE_NAME && final === original) {
    from = original;
    to = final;
  } else {
    let a: URL, b: URL;
    try { a = new URL(original); b = new URL(final); } catch { throw new Error('citation: invalid URL'); }
    if (a.protocol !== 'https:' || b.protocol !== 'https:') throw new Error('citation: HTTPS required');
    if (a.username || a.password || b.username || b.password) throw new Error('citation: credentials not allowed');
    if (a.origin !== b.origin) throw new Error('citation: cross-site URL');
    if (a.pathname.length > MAX_CITATION_PATH_CHARS || b.pathname.length > MAX_CITATION_PATH_CHARS) throw new Error('citation: URL too long');
    from = a.origin + a.pathname;
    to = b.origin + b.pathname;
  }
  const digest = createHash('sha256').update(article, 'utf8').digest('hex');
  return [
    '网页引用',
    `原始页面 ${esc(from)}`,
    `最终页面 ${esc(to)}`,
    `读取时间 ${at.toISOString()}`,
    `SHA-256: ${digest}`,
    `首处偏移 UTF-16 ${offset}`,
    `选段 ${esc(selection)}`,
  ].join('\n');
}
