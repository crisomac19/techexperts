# HIG: color and Dark Mode

Sources (fetched 2026-12-07):
- Color: https://developer.apple.com/design/human-interface-guidelines/color
- Dark Mode: https://developer.apple.com/design/human-interface-guidelines/dark-mode
- Accessibility (contrast table): https://developer.apple.com/design/human-interface-guidelines/accessibility

## What the HIG says

- **Don't use the same color to mean different things.** Make every color work in light, dark and increased-contrast contexts. Test under different lighting and on different devices.
- **Don't rely on color alone** to tell objects apart, show interactivity or carry essential information.
- With Liquid Glass, avoid similar colors in control labels over a colorful background, and watch where color sits in the content layer.
- **Minimum contrast** (Accessibility):

  | Text size | Weight | Ratio |
  |---|---|---|
  | Up to 17 pt | All | 4.5:1 |
  | 18 pt and up | All | 3:1 |
  | All sizes | Bold | 3:1 |

  If the default scheme doesn't meet these, at least offer a higher-contrast scheme when Increase Contrast is on, and check both appearances.
- **Dark Mode:**
  - People expect apps to follow their system preference, so **avoid an app-specific appearance setting**.
  - Dark palettes are dimmer backgrounds with brighter foregrounds. They're **not simple inversions**.
  - iOS uses **base** and **elevated** background sets. Elevated (lighter) backgrounds show layering, such as a sheet over a screen.
  - Test with Increase Contrast and Reduce Transparency, each separately and both together.

## What this means for Hearthlist

- Meaning is fixed:
  - Success `#17804F` = done;
  - Warning `#9A5B00` = due soon;
  - Error `#C0392B` = overdue or failed;
  - Info `#1D6FB8` = tips.

  Brand colors (Honey, Coral, Terracotta) never stand in for these. Every status also has an icon and a text label.
- Dark mode surfaces: base `#0F1E33`, elevated `#1E3A5F` for sheets and cards above it. Text `#F4F6F8`. In dark mode, accents shift toward Soft Mint `#8CCB9B` and Honey `#F2C46D` (product document).
- **There's a conflict to settle.** The product document mentions a Settings toggle for theme, and the HIG advises against an app-specific appearance setting. Recommendation: follow the system by default, and keep the toggle only as an "Appearance: System / Light / Dark" override in Settings, never as a prominent switch. Hand this to Wren and the owner as a decision.
- Terracotta `#E0674F` is for large display text only. On white it's about 3.4:1, which passes only the 3:1 large and bold rule (`examples/01-glass-contrast-check`).
