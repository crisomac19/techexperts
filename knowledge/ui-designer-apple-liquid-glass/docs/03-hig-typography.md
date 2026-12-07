# HIG: typography and Dynamic Type

Source (fetched 2026-12-07): Typography: https://developer.apple.com/design/human-interface-guidelines/typography (plus the size table in Accessibility: https://developer.apple.com/design/human-interface-guidelines/accessibility)

## What the HIG says

- iOS text: **default 17 pt, minimum 11 pt**. With thin weights, go larger. Generally **avoid light weights**.
- **Use few typefaces**, even in a customized interface. Custom fonts must stay legible.
- iOS text styles at the default "Large" Dynamic Type size (size / leading in points):

  | Style | Weight | Size / leading |
  |---|---|---|
  | Large Title | Regular | 34 / 41 |
  | Title 1 | Regular | 28 / 34 |
  | Title 2 | Regular | 22 / 28 |
  | Title 3 | Regular | 20 / 25 |
  | Headline | Semibold | 17 / 22 |
  | Body | Regular | 17 / 22 |
  | Callout | Regular | 16 / 21 |
  | Subhead | Regular | 15 / 20 |
  | Footnote | Regular | 13 / 18 |
  | Caption 1 | Regular | 12 / 16 |
  | Caption 2 | Regular | 11 / 13 |

- **Dynamic Type:**
  - layouts must adapt to all sizes, up to the accessibility sizes AX1 to AX5;
  - keep truncation to a minimum: aim to show as much useful text at the largest accessibility size as at the largest standard size;
  - change the layout at large sizes (for example, stack side-by-side items);
  - keep the information hierarchy the same at every size.

## What this means for Hearthlist

- Typefaces: Inter (UI) and DM Serif Display (display only) per the product document. That's two families, which meets "minimize typefaces".
- Map tokens to the HIG scale in `rem`, so the browser's text-size setting scales them:
  - `--text-body: 1.0625rem` (17 px) / 1.3;
  - `--text-footnote: .8125rem` (13 px);
  - `--text-caption: .75rem` (12 px), never below 11 px;
  - large titles in DM Serif Display at 34 px.
- On iOS Safari, `font: -apple-system-body` on the root follows the user's Dynamic Type setting. Set `html { font: -apple-system-body; font-family: Inter, system-ui, sans-serif; }` inside `@supports (font: -apple-system-body)`, and size everything else in `rem`. Verify on a device: it's WebKit-only behavior and wasn't tested here.
- At large text sizes, job rows stack (title above the due date and assignee) instead of truncating.
