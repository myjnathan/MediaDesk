/** Compact line icons for the studio's highest-frequency controls. */
const paths = {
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
  folder: 'M3 5h7l2 3h9v11H3z M3 10h18',
}

/** @param props - A glyph paired with a visible or accessible name. @returns Non-interactive line art. */
export function StudioIcon({ name }: { name: keyof typeof paths }) {
  return <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" fill="none"
    stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]} /></svg>
}
