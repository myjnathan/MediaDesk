import { useEffect } from "react";
import type { DraftTargetPlatform } from "../../../shared/ipc-contract.ts";
import { platformLabel } from "../../domain/labels.ts";
import { useUtmStore } from "../../stores/utm-store.ts";
import { StatusLine } from "../StatusLine.tsx";

const UTM_PLATFORMS: DraftTargetPlatform[] = [
  "x",
  "xiaohongshu",
  "douyin",
  "wechat-mp",
  "wechat-channels",
  "sspai",
  "woshipm",
  "uisdc",
];

export function UtmPanel() {
  const platform = useUtmStore((state) => state.platform);
  const enabled = useUtmStore((state) => state.enabled);
  const source = useUtmStore((state) => state.source);
  const medium = useUtmStore((state) => state.medium);
  const campaign = useUtmStore((state) => state.campaign);
  const term = useUtmStore((state) => state.term);
  const content = useUtmStore((state) => state.content);
  const links = useUtmStore((state) => state.links);
  const previewEnabled = useUtmStore((state) => state.previewEnabled);
  const warnings = useUtmStore((state) => state.warnings);
  const load = useUtmStore((state) => state.load);
  const setPlatform = useUtmStore((state) => state.setPlatform);
  const setEnabled = useUtmStore((state) => state.setEnabled);
  const setSource = useUtmStore((state) => state.setSource);
  const setMedium = useUtmStore((state) => state.setMedium);
  const setCampaign = useUtmStore((state) => state.setCampaign);
  const setTerm = useUtmStore((state) => state.setTerm);
  const setContent = useUtmStore((state) => state.setContent);
  const save = useUtmStore((state) => state.save);
  const previewLinks = useUtmStore((state) => state.previewLinks);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="channel-variants">
      <div className="studio-subhead">
        <h4>链接追踪</h4>
        <div className="button-row">
          <select
            id="utm-platform"
            className="select"
            value={platform}
            onChange={(event) => void setPlatform(event.target.value as DraftTargetPlatform)}
          >
            {UTM_PLATFORMS.map((item) => (
              <option key={item} value={item}>
                {platformLabel(item)}
              </option>
            ))}
          </select>
          <label className="field-inline">
            <input
              id="utm-enabled"
              type="checkbox"
              checked={enabled}
              onChange={(event) => setEnabled(event.target.checked)}
            />
            启用
          </label>
        </div>
      </div>

      <div className="button-row wrap">
        <input
          id="utm-source"
          className="text-input"
          placeholder="utm_source"
          value={source}
          onChange={(event) => setSource(event.target.value)}
        />
        <input
          id="utm-medium"
          className="text-input"
          placeholder="utm_medium"
          value={medium}
          onChange={(event) => setMedium(event.target.value)}
        />
        <input
          id="utm-campaign"
          className="text-input"
          placeholder="utm_campaign"
          value={campaign}
          onChange={(event) => setCampaign(event.target.value)}
        />
        <input
          id="utm-term"
          className="text-input"
          placeholder="utm_term"
          value={term}
          onChange={(event) => setTerm(event.target.value)}
        />
        <input
          id="utm-content"
          className="text-input"
          placeholder="utm_content"
          value={content}
          onChange={(event) => setContent(event.target.value)}
        />
      </div>

      <div className="button-row">
        <button id="btn-utm-save" type="button" className="btn small" onClick={() => void save()}>
          保存预设
        </button>
        <button
          id="btn-utm-preview"
          type="button"
          className="btn small"
          onClick={() => void previewLinks()}
        >
          预览链接
        </button>
      </div>
      <StatusLine id="utm-status" />

      <ul id="utm-preview" className="guardrail-report">
        {links.length === 0 ? (
          <li className="guardrail-ok">
            {previewEnabled ? "未发现可追踪的外链。" : "链接追踪未启用。"}
          </li>
        ) : (
          links.map((link) => (
            <li
              key={link.after}
              className="guardrail-finding"
              data-before={link.before}
              data-after={link.after}
            >
              <span className="batch-platform">{link.label}</span>
              <code className="utm-before">{link.before}</code>
              <span aria-hidden="true">→</span>
              <code className="utm-after">{link.after}</code>
            </li>
          ))
        )}
      </ul>
      {warnings.length > 0 ? (
        <p className="status-line" data-tone="error">
          {warnings.join("；")}
        </p>
      ) : null}
    </div>
  );
}
