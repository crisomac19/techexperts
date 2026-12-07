# Example 2: the floating glass tab bar, with its accessibility fallbacks

`tab-bar.css` translates the HIG's "regular" Liquid Glass for the web:
- a translucent token surface (72% light, 78% dark, the values proven in example 1) with `backdrop-filter: blur(20px) saturate(160%)`;
- a 1px inner highlight;
- floating inside the safe areas;
- four tabs (navigation only, no actions);
- 44 px minimum targets;
- labels at 11 px, the HIG minimum.

The fallbacks follow the HIG's note that glass responds to system settings:
- **No `backdrop-filter` support:** opaque surface.
- **`prefers-reduced-transparency: reduce`:** opaque, no blur.
- **`prefers-contrast: more`:** opaque, with a solid 2 px border. A dark-mode version is included.
- **`prefers-reduced-motion: reduce`:** no transition.

The test renders the bar in Chromium over a gradient. Using Playwright's `emulateMedia`, it checks:
- the glass values in light and dark;
- that Increase Contrast removes the blur and makes the bar opaque;
- that Reduce Motion removes the transition;
- that every tab is at least 44×44.

Run (needs `playwright`):

```bash
node --test knowledge/ui-designer-apple-liquid-glass/examples/02-glass-tab-bar/*.test.mjs
```

Verified 2026-12-07 with Playwright 1.63.0 and Chromium: 1 of 1 test passes.

Not verified: `prefers-reduced-transparency`, which Playwright can't emulate, and how the blur looks on iOS Safari. Sable checks those on a real iPhone with Reduce Transparency on.
