export type Scene = { title: string; caption: string; layers: (number | string)[][] };
export function renderLesson(pages: Scene[]): string[];
