import { parseMarkdown, plainText } from "./markdown.ts";

export const X_TWEET_LIMIT = 280;

export type TweetWarningCode = "LINK_STRIPPED" | "TWEET_TRUNCATED" | "TWEET_EMPTY";

export interface TweetWarning {
  code: TweetWarningCode;
  message: string;
}

export interface CompliantTweet {
  text: string;
  truncated: boolean;
  removedLinks: string[];
  warnings: TweetWarning[];
}

const LINK_PATTERN = /https?:\/\/[^\s)\]>"'<>，。；、]*/g;

const WARNING_MESSAGES: Record<TweetWarningCode, string> = {
  LINK_STRIPPED: "已移除外链",
  TWEET_TRUNCATED: "推文超过 280 字符，已截断",
  TWEET_EMPTY: "没有可复制的推文正文",
};

function clampToCeiling(value: string, ceiling: number): string {
  const points = [...value];
  return points.length > ceiling ? `${points.slice(0, ceiling - 1).join("")}…` : value;
}

export function buildCompliantTweet(input: {
  title?: string;
  markdown: string;
  limit?: number;
  trackedUrl?: string;
}): CompliantTweet {
  const limit = input.limit ?? X_TWEET_LIMIT;
  const body = plainText(parseMarkdown(input.markdown));
  const title = typeof input.title === "string" ? input.title.trim() : "";
  const combined = (title.length > 0 ? `${title}\n\n${body}` : body).trim();

  const removedLinks: string[] = [];
  let cleaned = combined.replace(LINK_PATTERN, (link) => {
    if (link.length > 0) removedLinks.push(link);
    return " ";
  });
  cleaned = cleaned.replace(/\s+/g, " ").trim();

  const warnings: TweetWarning[] = [];
  if (removedLinks.length > 0) {
    warnings.push({ code: "LINK_STRIPPED", message: WARNING_MESSAGES.LINK_STRIPPED });
  }

  let text = cleaned;
  let truncated = false;
  const ceiling = Math.max(1, limit);
  const trackedUrl = typeof input.trackedUrl === "string" ? input.trackedUrl.trim() : "";
  if (trackedUrl.length > 0) {
    const budget = ceiling - [...trackedUrl].length - 2;
    const points = [...cleaned];
    if (cleaned.length === 0) {
      // An over-limit URL on its own still has to respect the ceiling.
      text = clampToCeiling(trackedUrl, ceiling);
      truncated = text !== trackedUrl;
    } else if (budget <= 0) {
      // The tagged URL alone leaves no room for prose: drop it and truncate the
      // body so the emitted tweet never exceeds the X ceiling.
      text = clampToCeiling(cleaned, ceiling);
      truncated = true;
    } else if (points.length > budget) {
      text = `${points.slice(0, budget - 1).join("")}…\n\n${trackedUrl}`;
      truncated = true;
    } else {
      text = `${cleaned}\n\n${trackedUrl}`;
    }
    if (truncated) {
      warnings.push({ code: "TWEET_TRUNCATED", message: WARNING_MESSAGES.TWEET_TRUNCATED });
    }
  } else {
    if ([...cleaned].length > ceiling) {
      text = clampToCeiling(cleaned, ceiling);
      truncated = true;
      warnings.push({ code: "TWEET_TRUNCATED", message: WARNING_MESSAGES.TWEET_TRUNCATED });
    }
  }

  if (text.length === 0) {
    warnings.push({ code: "TWEET_EMPTY", message: WARNING_MESSAGES.TWEET_EMPTY });
  }

  return { text, truncated, removedLinks, warnings };
}

export function buildComposerUrl(text: string): string {
  return `https://x.com/intent/tweet?text=${encodeURIComponent(text)}`;
}
