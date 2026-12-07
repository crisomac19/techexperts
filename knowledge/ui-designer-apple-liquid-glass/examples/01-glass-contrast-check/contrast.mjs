// WCAG 2.x contrast for Hearthlist tokens, including text on translucent "glass" surfaces.
// HIG Accessibility: 4.5:1 up to 17 pt, 3:1 at 18 pt+ or bold. Worst case = the backdrop that gives the lowest ratio.
export const TOKENS = {
  deepNavy: "#1E3A5F", hearthTeal: "#2A6F7F", sageGreen: "#3FA796", softMint: "#8CCB9B", honey: "#F2C46D",
  coral: "#F28C5B", terracotta: "#E0674F", darkBlue: "#0F1E33", mediumGray: "#5B6675", lightGray: "#F4F6F8",
  white: "#FFFFFF", black: "#000000", success: "#17804F", warning: "#9A5B00", error: "#C0392B", info: "#1D6FB8",
};

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const lin = (c) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
export const luminance = (rgb) => { const [r, g, b] = rgb.map(lin); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export function ratio(fg, bg) {
  const [a, b] = [luminance(typeof fg === "string" ? hex(fg) : fg), luminance(typeof bg === "string" ? hex(bg) : bg)];
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
// Glass surface = surface color at `alpha` over whatever is behind it (blur averages, so the extremes are the worst case).
export const over = (surface, alpha, backdrop) => hex(surface).map((s, i) => s * alpha + hex(backdrop)[i] * (1 - alpha));

export function worstGlassRatio(text, surface, alpha, backdrops) {
  return Math.min(...backdrops.map((b) => ratio(text, over(surface, alpha, b))));
}
