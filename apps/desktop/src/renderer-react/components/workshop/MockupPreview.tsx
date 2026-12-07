import type { CSSProperties } from "react";
import type { StudioMockupRenderResponse } from "../../../shared/ipc-studio-types.ts";

function pct(value: number, total: number): string {
  return `${(value / total) * 100}%`;
}

function frameRect(
  rect: { x: number; y: number; width: number; height: number },
  preview: StudioMockupRenderResponse,
): CSSProperties {
  const outer = preview.geometry.outer;
  return {
    left: pct(rect.x - outer.x, outer.width),
    top: pct(rect.y - outer.y, outer.height),
    width: pct(rect.width, outer.width),
    height: pct(rect.height, outer.height),
  };
}

function MockupChrome({ preview }: { preview: StudioMockupRenderResponse }) {
  const chrome = preview.geometry.chrome;
  if (!chrome) return null;
  const url = preview.url;
  if (preview.frame === "browser") {
    return (
      <div className="mockup-chrome mockup-chrome--browser" style={frameRect(chrome, preview)}>
        <span className="mockup-traffic-lights" aria-hidden="true">
          <span className="mockup-dot" />
          <span className="mockup-dot" />
          <span className="mockup-dot" />
        </span>
        <span className="mockup-url-pill">{url}</span>
      </div>
    );
  }
  if (preview.frame === "xpost") {
    return (
      <div className="mockup-chrome mockup-chrome--xpost" style={frameRect(chrome, preview)}>
        <span className="mockup-avatar" aria-hidden="true" />
        <span className="mockup-handle">{url}</span>
        <span className="mockup-post-dots" aria-hidden="true">
          ···
        </span>
      </div>
    );
  }
  return (
    <div className="mockup-chrome mockup-chrome--wechat" style={frameRect(chrome, preview)}>
      <span className="mockup-source">{url}</span>
    </div>
  );
}

function MockupOverlays({ preview }: { preview: StudioMockupRenderResponse }) {
  const screen = preview.geometry.screen;
  const outer = preview.geometry.outer;
  if (preview.frame === "iphone") {
    const width = screen.width * 0.28;
    const height = Math.max(10, screen.width * 0.075);
    const islandStyle: CSSProperties = {
      left: pct(screen.x - outer.x + (screen.width - width) / 2, outer.width),
      top: pct(screen.y - outer.y + height / 2, outer.height),
      width: pct(width, outer.width),
      height: pct(height, outer.height),
    };
    const homeStyle: CSSProperties = {
      left: pct(screen.x - outer.x + screen.width * 0.35, outer.width),
      top: pct(screen.y - outer.y + screen.height - 8, outer.height),
      width: pct(screen.width * 0.3, outer.width),
      height: pct(4, outer.height),
    };
    return (
      <>
        <span className="mockup-island" style={islandStyle} />
        <span className="mockup-home-bar" style={homeStyle} />
      </>
    );
  }
  if (preview.frame === "macbook") {
    const cameraStyle: CSSProperties = {
      left: pct(screen.x - outer.x + screen.width / 2 - 4, outer.width),
      top: pct(Math.max(0, preview.geometry.bezel / 2 - 2), outer.height),
      width: pct(8, outer.width),
      height: pct(8, outer.height),
    };
    return <span className="mockup-camera" style={cameraStyle} />;
  }
  return null;
}

export function MockupPreview({ preview }: { preview: StudioMockupRenderResponse }) {
  const outer = preview.geometry.outer;
  const screen = preview.geometry.screen;
  const foot = preview.geometry.foot;
  const crop = preview.crop;
  const caption = preview.caption.trim();
  const frameStyle: CSSProperties = {
    left: pct(outer.x, preview.width),
    top: pct(outer.y, preview.height),
    width: pct(outer.width, preview.width),
    height: pct(outer.height, preview.height),
    borderRadius: `${preview.radius}px`,
    transform: preview.tilt !== 0 ? `rotate(${preview.tilt}deg)` : undefined,
  };
  const imageStyle: CSSProperties = {
    width: pct(crop.scaledWidth, screen.width),
    height: pct(crop.scaledHeight, screen.height),
    left: pct(-crop.x * crop.scale, screen.width),
    top: pct(-crop.y * crop.scale, screen.height),
  };
  const captionStyle: CSSProperties = {
    left: pct(preview.geometry.caption.x, preview.width),
    top: pct(preview.geometry.caption.y, preview.height),
    width: pct(preview.geometry.caption.width, preview.width),
    height: pct(preview.geometry.caption.height, preview.height),
  };
  const previewStyle: CSSProperties = {
    aspectRatio: `${preview.width} / ${preview.height}`,
  };
  const shadowStyle: CSSProperties = { opacity: preview.shadow };
  const screenStyle: CSSProperties = {
    left: pct(screen.x - outer.x, outer.width),
    top: pct(screen.y - outer.y, outer.height),
    width: pct(screen.width, outer.width),
    height: pct(screen.height, outer.height),
  };
  return (
    <figure
      id="mockup-preview"
      className={`mockup-preview studio-theme-${preview.theme}`}
      data-frame={preview.frame}
      data-canvas={preview.canvas}
      data-background={preview.background}
      data-width={preview.width}
      data-height={preview.height}
      data-padding={preview.padding}
      data-radius={preview.radius}
      data-shadow={preview.shadow}
      data-tilt={preview.tilt}
      data-theme={preview.theme}
      data-screen-x={preview.geometry.screen.x}
      data-screen-y={preview.geometry.screen.y}
      data-screen-width={preview.geometry.screen.width}
      data-screen-height={preview.geometry.screen.height}
      data-caption-y={preview.geometry.caption.y}
      data-has-caption={caption.length > 0 ? "true" : "false"}
      style={previewStyle}
    >
      <div className={`mockup-bg mockup-bg--${preview.background}`} aria-hidden="true" />
      <div className="mockup-shadow" aria-hidden="true" style={shadowStyle} />
      <div className="mockup-frame" style={frameStyle}>
        <MockupChrome preview={preview} />
        <div className="mockup-screen" style={screenStyle}>
          <img src={preview.previewDataUrl} alt="" style={imageStyle} />
        </div>
        <MockupOverlays preview={preview} />
        {foot ? <div className="mockup-foot" style={frameRect(foot, preview)} /> : null}
      </div>
      {caption.length > 0 ? (
        <figcaption
          className="mockup-caption"
          data-caption-y={preview.geometry.caption.y}
          style={captionStyle}
        >
          {preview.caption}
        </figcaption>
      ) : null}
    </figure>
  );
}
