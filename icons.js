// Inline SVG icons (stroke = currentColor).
const svg = (d, s = 22) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export const CHEV_L = svg('<path d="M15 5l-7 7 7 7"/>');
export const CHEV_R = svg('<path d="M9 5l7 7-7 7"/>');
