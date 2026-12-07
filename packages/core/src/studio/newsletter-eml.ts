import crypto from "node:crypto";
import type { NewsletterAssetInput } from "./newsletter.ts";

export interface NewsletterEmlInput {
  subject: string;
  preheader?: string;
  html: string;
  text: string;
  assets?: readonly NewsletterAssetInput[];
  from?: string;
  to?: string;
  date?: Date;
}

function headerValue(value: string): string {
  return value.replace(/[\r\n]+/g, " ").trim();
}

function encodeHeader(value: string): string {
  return /^[\x20-\x7e]*$/.test(value)
    ? value
    : `=?UTF-8?B?${Buffer.from(value, "utf8").toString("base64")}?=`;
}

function toCrlf(value: string): string {
  return value.replace(/\r\n?/g, "\n").split("\n").join("\r\n");
}

function base64Lines(bytes: Uint8Array): string {
  const encoded = Buffer.from(bytes).toString("base64");
  return encoded.replace(/(.{76})/g, "$1\r\n").replace(/\r\n$/, "");
}

function safeFileName(asset: NewsletterAssetInput): string {
  const cleaned = asset.fileName.replace(/["\r\n\\/]/g, "");
  return cleaned.length > 0 ? cleaned : asset.id;
}

export function buildNewsletterEml(input: NewsletterEmlInput): string {
  const assets = input.assets ?? [];
  const date = input.date ?? new Date();
  const digest = crypto
    .createHash("sha256")
    .update(`${date.toISOString()}\n${input.subject}\n${input.text}\n${input.html}`)
    .digest("hex");
  const alt = `mediadesk-alt-${digest.slice(0, 24)}`;
  const rel = `mediadesk-rel-${digest.slice(0, 24)}`;
  const lines: string[] = [
    `From: ${headerValue(input.from ?? "MediaDesk <newsletter@mediadesk.local>")}`,
    `To: ${headerValue(input.to ?? "newsletter@mediadesk.local")}`,
    `Subject: ${encodeHeader(headerValue(input.subject))}`,
    `Date: ${date.toUTCString()}`,
    `Message-ID: <${digest.slice(0, 32)}@mediadesk.local>`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/alternative; boundary="${alt}"`,
    "",
    `--${alt}`,
    'Content-Type: text/plain; charset="utf-8"',
    "Content-Transfer-Encoding: 8bit",
    "",
    toCrlf(input.text),
    `--${alt}`,
  ];

  if (assets.length === 0) {
    lines.push(
      'Content-Type: text/html; charset="utf-8"',
      "Content-Transfer-Encoding: 8bit",
      "",
      toCrlf(input.html),
      `--${alt}--`,
    );
  } else {
    lines.push(
      `Content-Type: multipart/related; boundary="${rel}"`,
      "",
      `--${rel}`,
      'Content-Type: text/html; charset="utf-8"',
      "Content-Transfer-Encoding: 8bit",
      "",
      toCrlf(input.html),
    );
    for (const asset of assets) {
      lines.push(
        `--${rel}`,
        `Content-Type: ${asset.mime}; name="${safeFileName(asset)}"`,
        "Content-Transfer-Encoding: base64",
        `Content-ID: <${asset.id}>`,
        `Content-Disposition: inline; filename="${safeFileName(asset)}"`,
        "",
        base64Lines(asset.bytes),
      );
    }
    lines.push(`--${rel}--`, `--${alt}--`);
  }
  return `${lines.join("\r\n")}\r\n`;
}
