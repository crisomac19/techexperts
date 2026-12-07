# Example 1: contrast checks for tokens and for text on glass

The HIG's minimum contrast (Accessibility page) is 4.5:1 for text up to 17 pt, and 3:1 for 18 pt and up or bold. That matches WCAG AA.

Text on glass is harder to check than text on a solid fill: what's behind it changes as content scrolls. `worstGlassRatio()` treats the glass as the surface color at opacity `alpha` over each possible backdrop. Blur averages colors, so the extremes are the worst case. It returns the lowest ratio.

What the tests establish for Hearthlist:
- Every text pair the design system uses for body text passes 4.5:1, in light and dark.
- **Terracotta on white is about 3.4:1:** large or bold display text only, as the product document says.
- **Glass tab bar:**
  - a light surface at **72%** opacity keeps Dark Blue labels at 4.5:1 or better over any palette color scrolling underneath;
  - at 40% it fails over Deep Navy content;
  - so text-bearing bars use the HIG's "regular" variant, never "clear".
- **Dark glass:** a Deep Navy surface at **78%** keeps Light Gray labels at 4.5:1 or better.

Run:

```bash
node --test knowledge/ui-designer-apple-liquid-glass/examples/01-glass-contrast-check/*.test.mjs
```

Verified 2026-12-07 on Node 22: 5 of 5 tests pass.

Limit: photos aren't palette colors. Over user photos, use the clear variant with a 35% dark dimming layer (HIG Materials), and check a few real photos by eye.
