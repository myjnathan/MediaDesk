import { createHash } from 'node:crypto';

const esc = (s:string) => JSON.stringify(s).replace(/[\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g,
  c=>"\\u"+c.charCodeAt(0).toString(16).padStart(4,"0"));

export function citation(original: string, final: string, article: string, selection: string, at: Date): string {
  if (typeof original !== 'string' || typeof final !== 'string' || typeof article !== 'string' || typeof selection !== 'string') throw new Error('citation: invalid input type');
  if (!(at instanceof Date) || Number.isNaN(at.getTime())) throw new Error('citation: invalid date');
  if (selection.length < 1 || selection.length > 1200 || selection.trim().length === 0) throw new Error('citation: invalid selection');
  const offset = article.indexOf(selection);
  if (offset < 0) throw new Error('citation: selection not in article');
  let from: string, to: string;
  if (original==="作品网页" && final===original) {
    from = original;
    to = final;
  } else {
    let a: URL, b: URL;
    try { a = new URL(original); b = new URL(final); } catch { throw new Error('citation: invalid URL'); }
    if (a.protocol !== 'https:' || b.protocol !== 'https:') throw new Error('citation: HTTPS required');
    if (a.origin !== b.origin || [a,b].some(u=>u.username||u.password||u.pathname.length>1500)) throw new Error('citation: cross-site URL');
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
