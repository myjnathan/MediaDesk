import { useState } from "react";
import {
  defaultCoverSizeForFormat,
  VIRAL_COVER_SIZES,
  type ViralCoverSizeKey,
  type ViralTopicSuggestion,
} from "../../../../../../packages/core/src/viral-topics/index.ts";
import type { ViralCoverPreview } from "../../stores/viral-topics-store.ts";

interface ViralTopicCardProps {
  topic: ViralTopicSuggestion;
  index: number;
  busy: boolean;
  coverPreview: ViralCoverPreview | null;
  onSendToIdea(topicIndex: number): Promise<void>;
  onCreateDraft(topicIndex: number): Promise<void>;
  onGenerateCover(topicIndex: number, size: ViralCoverSizeKey): Promise<void>;
}

export function ViralTopicCard({
  topic,
  index,
  busy,
  coverPreview,
  onSendToIdea,
  onCreateDraft,
  onGenerateCover,
}: ViralTopicCardProps) {
  const [size, setSize] = useState<ViralCoverSizeKey>(() => defaultCoverSizeForFormat(topic.format));
  const preview = coverPreview?.topicIndex === index ? coverPreview : null;

  return (
    <li
      className="viral-topic-card"
      data-topic-index={index}
      data-topic-title={topic.title}
      data-topic-why={topic.why}
    >
      <div className="viral-topic-head">
        <span className="viral-topic-index">{index + 1}</span>
        <h5 className="viral-topic-title">{topic.title}</h5>
      </div>
      {topic.why.length > 0 ? <p className="viral-topic-why">{topic.why}</p> : null}
      {topic.format.length > 0 ? <p className="viral-topic-format">{topic.format}</p> : null}
      <div className="viral-topic-actions">
        <button
          type="button"
          className="btn small primary viral-topic-action"
          data-action="to-idea"
          disabled={busy}
          onClick={() => void onSendToIdea(index)}
        >
          转灵感
        </button>
        <button
          type="button"
          className="btn small viral-topic-action"
          data-action="to-draft"
          disabled={busy}
          onClick={() => void onCreateDraft(index)}
        >
          新建草稿
        </button>
        <select
          className="select viral-cover-size"
          aria-label="封面比例"
          value={size}
          disabled={busy}
          onChange={(event) => setSize(event.target.value as ViralCoverSizeKey)}
        >
          {Object.values(VIRAL_COVER_SIZES).map((option) => (
            <option key={option.key} value={option.key}>
              {`${option.label} · ${option.width}×${option.height}`}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="btn small ghost viral-topic-action"
          data-action="cover"
          disabled={busy}
          onClick={() => void onGenerateCover(index, size)}
        >
          出封面
        </button>
      </div>
      {preview ? (
        <figure className="viral-cover-preview">
          <img src={preview.fileUrl} alt={`${topic.title} 封面`} />
          <figcaption>{`${preview.size} · 已存入媒体库`}</figcaption>
        </figure>
      ) : null}
    </li>
  );
}
