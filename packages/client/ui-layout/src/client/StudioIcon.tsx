/** Compact line icons for the studio's highest-frequency controls. */
const paths = {
  studio: 'M3 5q0-2 2-2h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2zM3 9h18M9 9v12',
  books: 'M3 3h4v18H3z M9 3h4v18H9z M14 5l4-1 4 16-4 1z',
  drafts: 'M15 3H6Q4 3 4 5v14q0 2 2 2h11q2 0 2-2v-3M2 7h4M2 12h4M2 17h4M11 14l1-4 7-7 3 3-7 7z',
  layers: 'M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
  calendar: 'M3 7q0-2 2-2h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2zM7 2v5M17 2v5M3 10h18M8 14h.2M12 14h.2M16 14h.2M8 17h.2M12 17h.2',
  tasks: 'M3 6l2 2 4-4M3 16l2 2 4-4M13 6h8M13 12h8M13 18h8',
  search: 'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0M16 16l5 5',
  grid: 'M3 4h7v7H3z M13 2h8v8h-8z M3 14h7v7H3z M13 13h7v8h-7z',
  rail: 'M3 5q0-2 2-2h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2zM10 3v18',
  arrow: 'M9 6l6 6-6 6',
  manage: 'M3 20V4M3 20h18M8 16v-5M13 16V6M18 16V9',
  check: 'M8 5H5v15h14V5h-3M9 3h6v4H9z M8 13l3 3 5-6',
  proof: 'M5 3h14v10m-8 7H5V3 M9 8h6m-6 4h2 M19 16a3 3 0 1 1-6 0 3 3 0 1 1 6 0m-1 2 3 3',
  short: 'M11 3c0 6-3 9-8 9 5 0 8 3 8 9 0-6 3-9 8-9-5 0-8-3-8-9z M19 2v5m-2.5-2.5h5',
  title: 'M4 8V5h16v3 M12 5v14 M8 19h8',
  idea: 'M9 17h6m-5 4h4 M9 14a6 6 0 1 1 6 0',
  copy: 'M7 14H4V4h10v3 M9 9h11v11H9z',
  edit: 'M4 20l1-5L17 3l4 4L9 19z M14 6l4 4 M14 20h7',
  eye: 'M2 12c5-9 15-9 20 0-5 9-15 9-20 0z M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  history: 'M4 5v5h5 M4 10a8 8 0 1 1 1 7 M12 8v5l3 2',
  next: 'M4 12h16 M14 6l6 6-6 6',
  export: 'M4 10v10h16V10 M12 15V3 M7 8l5-5 5 5',
  plus: 'M4 12h16 M12 4v16',
  folder: 'M3 5h7l2 3h9v11H3z',
  folderOpen: 'M3 19V5h7l2 3h8v3M3 19l3-8h16l-3 8z',
}

/** @param props - A glyph paired with a visible or accessible name. @returns Non-interactive line art. */
export function StudioIcon({ name }: { name: keyof typeof paths }) {
  return <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" fill="none"
    stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]} /></svg>
}
