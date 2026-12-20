import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import type { CreatorState } from "../shared/creator-tools.ts";

type Skill = CreatorState["skills"][number];
const catalog = [
  ["baoyu-xhs-images", "小红书图文", "封面突出一个核心观点，正文每页聚焦一件事，结尾留一个具体行动。", "小红书|种草|图集|xiaohongshu"],
  ["baoyu-post-to-wechat", "公众号文章", "标题清楚，摘要独立成段，保留小标题与来源。仅生成草稿。", "公众号|微信文章|wechat"],
  ["baoyu-article-illustrator", "文章配图", "找出值得图解的段落，使用具体场景和可视化细节，不伪造图片链接。", "配图|插画|图文|图解"],
  ["baoyu-cover-image", "封面设计", "从核心内容提炼一个视觉主体，标题简洁有留白，避免重复副标题。", "封面|海报"],
  ["baoyu-format-markdown", "文章排版", "保留原意与语气，按层级组织标题、段落和列表，避免过度加粗。", "排版|写一篇|改稿|格式化|润色"],
  ["huashu-design", "花叔设计", "先确定读者、媒介和视觉重点，减少装饰，检查信息层级、可读性和留白。", "设计|排版|海报|封面|图文"],
] as const;

let installed: Skill[] | undefined;
export function bundledSkills(): Skill[] {
  installed ??= catalog.map(([id, name, description]) => ({
    id, name, description, builtin: true, enabled: true,
    source: id === "huashu-design"
      ? "https://github.com/alchaincyf/huashu-design/blob/43dc901889c24750a5661fd8defdd98695c57155/SKILL.md"
      : "https://github.com/JimLiu/baoyu-skills/blob/bf1ff076e25f8da4a339eb1c8cf03361fea5ea4c/skills/" + id + "/SKILL.md",
    body: readFileSync(new URL("./creator-skills/" + id + ".md", import.meta.url), "utf8"),
  }));
  return installed.map(skill => ({ ...skill }));
}

export function importSkill(markdown: unknown): Skill {
  if (typeof markdown !== "string" || markdown.length > 65536 || markdown.includes("\0")) throw new Error("技能应为 64K 字符以内的 SKILL.md");
  const match = /^---\n([\s\S]*?)\n---\n([\s\S]+)/.exec(markdown.trim().replaceAll("\r\n", "\n"));
  const field = (key: string) => match?.[1]?.match(new RegExp("^" + key + ":[ \\t]*(.+)$", "m"))?.[1]?.trim().replace(/^['"]|['"]$/g, "");
  const name = field("name");
  const description = field("description");
  if (!match?.[2]?.trim() || !name || !/^[\p{L}\p{N}_.-]{1,64}$/u.test(name) || name.startsWith(".") || name.includes("..") || !description || description.length > 500) {
    throw new Error("SKILL.md 需要 name、description 和正文");
  }
  return { id: randomUUID(), name, description, body: markdown, enabled: true, builtin: false, source: "本地导入" };
}

const guidance: Record<string, RegExp> = {
  "baoyu-xhs-images": /^\| (Cover \(image 1|Content \(middle|Ending \(last)/,
  "baoyu-article-illustrator": /^\| \*\*Type\*\* \| Information structure/,
  "baoyu-cover-image": /^- \*\*(Whitespace|Visual anchor|Title)\*\*:/,
  "baoyu-format-markdown": /^- \[(actionable takeaways|specific issues with location)/,
  "baoyu-post-to-wechat": /^\| (Title|Summary) \| (Ask|Frontmatter)/,
  "huashu-design": /^### .*?(素材先行|模板装饰与诚实内容|层级)/,
};

export function selectSkills(skills: Skill[], text: string) {
  const selected = skills.filter(skill => {
    if (!skill.enabled) return false;
    if (text.toLowerCase().includes("/" + skill.name.toLowerCase()) || text.includes("/" + skill.id)) return true;
    const spec = catalog.find(([id]) => id === skill.id);
    return spec && new RegExp(spec[3], "i").test(text);
  }).sort((a,b) => Number(a.builtin) - Number(b.builtin)).slice(0, 4);
  return selected.map(skill => {
    // Bundled policies are reviewed desktop adaptations. Never execute upstream scripts.
    const patterns = guidance[skill.id];
    const excerpt = patterns ? skill.body.split("\n").filter(line => patterns.test(line)).join("\n").slice(0, 290) : "";
    const instruction = skill.builtin ? skill.description + "\n" + excerpt : skill.body.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, "").slice(0, 900);
    return skill.name + " · " + instruction;
  }).join("\n").slice(0, 1600);
}
