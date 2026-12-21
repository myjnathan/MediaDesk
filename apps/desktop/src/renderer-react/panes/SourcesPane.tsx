import { useRef, useState } from "react";
import { Upload } from "lucide-react";
import type { StoryAttachment } from "../story/art.ts";

interface SourcesPaneProps {
  attachment?: StoryAttachment;
  onClear(): void;
}

export function SourcesPane({ attachment, onClear }: SourcesPaneProps) {
  const local = useRef<HTMLInputElement>(null);
  const [warning, warn] = useState("");

  async function load(file: File) {
    try {
      if (file.size > 64000 || !/\.(md|txt)$/i.test(file.name)) throw new Error("unsupported");
      const localText = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
      if (!localText.trim() || localText.length > 16000 || localText.includes("\0")) throw new Error("invalid");
      window.dispatchEvent(new CustomEvent("story-attach", { detail: { localText, name: file.name } }));
      warn("");
    } catch {
      warn("请选择 UTF-8 编码、1 至 16000 字的 Markdown 或 TXT 文稿。");
    }
  }

  return (
    <div className="md-sources">
      <header className="md-sources-head">
        <h2>资料</h2>
        <p>创作前可用的依据：授权文件夹、专题 Wiki 与本地材料。资料按当前创作身份隔离。</p>
      </header>
      <div className="md-source-actions">
        <input
          hidden
          ref={local}
          type="file"
          aria-label="选择本地资料"
          accept=".md,.txt"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void load(file);
          }}
        />
        <button type="button" onClick={() => local.current?.click()}>
          <Upload aria-hidden="true" size={15} strokeWidth={1.8} />
          导入本地文稿
        </button>
        {attachment && "localText" in attachment && (
          <span className="md-source-current">
            当前材料：<strong>{attachment.name}</strong>
            <button type="button" onClick={onClear}>移除</button>
          </span>
        )}
      </div>
      {warning && <p role="alert" className="md-source-error">{warning}</p>}
      <div className="md-source-list">
        <section className="md-source-row">
          <h3>已授权文件夹</h3>
          <p>尚未接入电脑文件夹。授权后只读浏览、不改原文件；目录 Wiki 与连续取材将在后续版本接入。</p>
        </section>
        <section className="md-source-row">
          <h3>专题 Wiki</h3>
          <p>暂无专题。接入资料后可整理概览、要点与原文依据，你手动写下的观点会被保留。</p>
        </section>
        <section className="md-source-row">
          <h3>本地材料</h3>
          <p>导入 Markdown 或 TXT 文稿会附加到左侧对话，仅随本次请求发送到模型。</p>
        </section>
      </div>
    </div>
  );
}
