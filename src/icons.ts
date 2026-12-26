/** Inline SVG icon set. Zero external assets; all icons inherit currentColor. */

const wrap = (body: string, fill = false): string =>
  `<svg viewBox="0 0 24 24" width="1em" height="1em" fill="${fill ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const ICONS: Record<string, string> = {
  crown: wrap('<path d="M3 8.2l4.7 4L12 4.8l4.3 7.4L21 8.2l-1.8 9.3H4.8L3 8.2z"/><path d="M5.2 20.2h13.6"/>'),
  coin: wrap('<circle cx="12" cy="12" r="9"/><path d="M12 6.8l3.3 5.2-3.3 5.2L8.7 12 12 6.8z" fill="currentColor" stroke="none"/>'),
  pause: wrap('<rect x="6" y="4.5" width="4" height="15" rx="1.2" fill="currentColor" stroke="none"/><rect x="14" y="4.5" width="4" height="15" rx="1.2" fill="currentColor" stroke="none"/>'),
  play: wrap('<path d="M7 4.5v15l12.5-7.5L7 4.5z" fill="currentColor" stroke="none"/>'),
  soundOn: wrap('<path d="M4 9.5h3.3L12 5.4v13.2l-4.7-4.1H4z"/><path d="M15.5 8.5a5 5 0 010 7"/><path d="M18.3 6a8.6 8.6 0 010 12"/>'),
  soundOff: wrap('<path d="M4 9.5h3.3L12 5.4v13.2l-4.7-4.1H4z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>'),
  close: wrap('<path d="M6 6l12 12M18 6L6 18"/>'),
  check: wrap('<path d="M4.5 12.5l5 5 10-11"/>'),
  lock: wrap('<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V8a4 4 0 018 0v2.5"/><circle cx="12" cy="15.5" r="1.4" fill="currentColor" stroke="none"/>'),
  star: wrap('<path d="M12 3l2.7 5.7 6.2.8-4.6 4.3 1.2 6.2L12 17l-5.5 3 1.2-6.2L3.1 9.5l6.2-.8L12 3z"/>'),
  info: wrap('<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5"/><circle cx="12" cy="7.6" r="1.2" fill="currentColor" stroke="none"/>'),
  arrowLeft: wrap('<path d="M19 12H5M11 6l-6 6 6 6"/>'),
  arrowRight: wrap('<path d="M5 12h14M13 6l6 6-6 6"/>'),
  retry: wrap('<path d="M4 12a8 8 0 101.9-5.2"/><path d="M4 4.5v4.6h4.6"/>'),
  shield: wrap('<path d="M12 3l8 3v5.5c0 4.7-3.2 8.1-8 9.5-4.8-1.4-8-4.8-8-9.5V6l8-3z"/><path d="M9 12l2.2 2.2L15.2 10"/>'),
  // --- Boon icons ---
  sword: wrap('<path d="M20 4l-9.5 9.5"/><path d="M20 4l-1.2 4.8L9.4 18.2l-1.2-1.2"/>'),
  arrows: wrap('<path d="M5 19L19 5M12 5h7v7"/><path d="M5 12l7 7" opacity=".75"/><path d="M9 19l10-10" opacity=".45"/>'),
  bolt: wrap('<path d="M13 2.8L4.8 13.5h6l-1 7.7 8.4-11h-6.1l.9-7.4z"/>'),
  target: wrap('<circle cx="12" cy="12" r="8.2"/><circle cx="12" cy="12" r="4.2"/><path d="M12 1.8v3.4M12 18.8v3.4M1.8 12h3.4M18.8 12h3.4"/>'),
  burst: wrap('<path d="M12 2.8l2.1 5.6 5.3-3-3 5.3 5.6 2.1-5.6 2.1 3 5.3-5.3-3-2.1 5.6-2.1-5.6-5.3 3 3-5.3L2 12.8l5.6-2.1-3-5.3 5.3 3 2.1-5.6z"/>'),
  horse: wrap('<path d="M6.2 4.5v7.8a5.8 5.8 0 0011.6 0V4.5"/><path d="M4.8 4.5h2.8M16.4 4.5h2.8"/><circle cx="6.2" cy="8.4" r=".9" fill="currentColor" stroke="none"/><circle cx="17.8" cy="8.4" r=".9" fill="currentColor" stroke="none"/><circle cx="6.3" cy="11.8" r=".9" fill="currentColor" stroke="none"/><circle cx="17.7" cy="11.8" r=".9" fill="currentColor" stroke="none"/>'),
  drum: wrap('<ellipse cx="12" cy="6.5" rx="7.5" ry="3"/><path d="M4.5 6.5v9c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3v-9"/><path d="M4.5 10.5c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3"/><path d="M4 3.2l2 4M20 3.2l-2 4"/>'),
  hammer: wrap('<path d="M13.5 7.5l-9.2 9.2 2.2 2.2 9.2-9.2"/><path d="M12.2 4.2l7.6 7.6M15.4 3l5.6 5.6-2.4 2.4-5.6-5.6L15.4 3z"/>'),
  volley: wrap('<path d="M6 20V6M6 6L3.5 8.5M6 6l2.5 2.5"/><path d="M12 20V4M12 4L9.5 6.5M12 4l2.5 2.5"/><path d="M18 20V6M18 6l-2.5 2.5M18 6l2.5 2.5"/>'),
  snow: wrap('<path d="M12 2.5v19M3.8 7.2l16.4 9.6M20.2 7.2L3.8 16.8"/><path d="M9.4 4.2L12 6.6l2.6-2.4M9.4 19.8L12 17.4l2.6 2.4M4.7 10.2l3.3.7-.8-3.4M19.3 13.8l-3.3-.7.8 3.4M4.7 13.8l3.3-.7-.8 3.4M19.3 10.2l-3.3.7.8-3.4"/>'),
  skull: wrap('<path d="M5 11a7 7 0 1114 0c0 2.3-1 3.6-2.2 4.6V19H7.2v-3.4C6 14.6 5 13.3 5 11z"/><circle cx="9.2" cy="11.2" r="1.6" fill="currentColor" stroke="none"/><circle cx="14.8" cy="11.2" r="1.6" fill="currentColor" stroke="none"/><path d="M10.5 19v-2.2M13.5 19v-2.2"/>'),
  flame: wrap('<path d="M12 2.8c1 3.5 5 5.2 5 9.8a5 5 0 01-10 0c0-2 1-3.4 2.2-4.6.2 1.8 1 2.8 2 3.2-.4-3 .1-5.6.8-8.4z"/>'),
  heart: wrap('<path d="M12 20.2S3.8 15 3.8 9.2A4.4 4.4 0 0112 6.8a4.4 4.4 0 018.2 2.4C20.2 15 12 20.2 12 20.2z"/>'),
};

export function icon(name: string, className = ''): string {
  const svg = ICONS[name] ?? ICONS.star;
  return `<span class="icon ${className}">${svg}</span>`;
}
