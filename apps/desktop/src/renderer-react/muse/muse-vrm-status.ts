/**
 * Lifecycle of the VRM companion on its canvas. `loading` covers the in-memory
 * parse, `ready` means the avatar and its initial idle clip have drawn at least
 * one frame, and `fallback` means the Canvas2D illustrator is painting instead.
 */
export type MuseVrmStatus = "loading" | "ready" | "fallback";
