export {};

declare global {
  interface CreatorHubBridgeLike {
    invoke(channel: string, payload?: unknown): Promise<unknown>;
    on(channel: string, listener: (payload: unknown) => void): () => void;
  }

  interface Window {
    creatorhub?: CreatorHubBridgeLike;
  }
}
