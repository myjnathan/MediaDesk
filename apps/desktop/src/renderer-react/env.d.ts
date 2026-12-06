export {};

declare global {
  interface CreatorHubBridgeLike {
    invoke(channel: string, payload?: unknown): Promise<unknown>;
  }

  interface Window {
    creatorhub?: CreatorHubBridgeLike;
  }
}
