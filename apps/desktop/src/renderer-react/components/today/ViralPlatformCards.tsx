import type {
  ViralDataset,
  ViralPlatformKey,
} from "../../../../../../packages/core/src/viral-topics/index.ts";
import { viralPlatformCards } from "../../domain/viral-topics.ts";

interface ViralPlatformCardsProps {
  dataset: ViralDataset;
  platform: ViralPlatformKey;
}

export function ViralPlatformCards({ dataset, platform }: ViralPlatformCardsProps) {
  const cards = viralPlatformCards(dataset, platform);
  return (
    <div id="viral-platform-cards" className="viral-platform-cards" data-platform={platform}>
      {cards.length === 0 ? (
        <p className="empty-line">该平台还没有素材。</p>
      ) : (
        cards.map((card) => (
          <article key={card.id} className="viral-platform-card">
            {card.url.length > 0 ? (
              <a className="viral-platform-title" href={card.url} rel="noopener noreferrer">
                {card.title}
              </a>
            ) : (
              <span className="viral-platform-title">{card.title}</span>
            )}
            <span className="viral-platform-meta">{card.meta}</span>
          </article>
        ))
      )}
    </div>
  );
}
