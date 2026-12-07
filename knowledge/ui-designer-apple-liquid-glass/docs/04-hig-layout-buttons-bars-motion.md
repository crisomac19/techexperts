# HIG: layout, buttons, tab bars, toolbars, motion

Sources (fetched 2026-12-07):
- Layout: https://developer.apple.com/design/human-interface-guidelines/layout
- Buttons: https://developer.apple.com/design/human-interface-guidelines/buttons
- Tab bars: https://developer.apple.com/design/human-interface-guidelines/tab-bars
- Toolbars: https://developer.apple.com/design/human-interface-guidelines/toolbars
- Motion: https://developer.apple.com/design/human-interface-guidelines/motion
- Accessibility (control sizes): https://developer.apple.com/design/human-interface-guidelines/accessibility

## What the HIG says

- **Control size on iOS: default 44×44 pt, minimum 28×28 pt** (Accessibility). Leave enough space around buttons that people can tell them apart from nearby content.
- Button sizes (Buttons): mini 28 pt, small 32 pt, regular 44 pt, large 52 pt, extra large 64 pt.
- **Safe areas.** Respect the safe area: the region not covered by hardware features or bars (toolbar, tab bar, status bar). Layouts should adapt to rotation, size changes and text size.
- **Tab bars:**
  - "use a tab bar to support navigation, not to provide actions";
  - keep it visible as people move between sections;
  - use the right number of tabs, and avoid overflow tabs;
  - don't disable or hide tab buttons, even when their content is unavailable;
  - include labels;
  - use a badge only for critical information;
  - avoid tab label colors that are similar to the content background.

  With Liquid Glass, the tab bar floats above content.
- **Toolbars:**
  - choose items deliberately, so the bar isn't crowded;
  - use the standard Back and Close buttons;
  - give each screen a concise title that isn't the app name;
  - prefer system symbols without borders;
  - use the prominent style for key actions such as Done or Submit;
  - minimize groups.
- **Motion:**
  - add motion with a purpose, never for its own sake;
  - **make it optional**, and never the only way to convey information;
  - keep feedback animations brief and precise;
  - avoid motion on interactions that happen often.

## What this means for Hearthlist

- Minimum hit area: **44×44 CSS px** for every control, including icon buttons in job rows. Use padding to grow small icons.
- Insets: `padding: max(16px, env(safe-area-inset-left))` and so on. The bottom tab bar adds `env(safe-area-inset-bottom)`. The viewport meta needs `viewport-fit=cover`.
- Tab bar (glass, floating): **Jobs · Home · Pros · Household**. Four tabs, no actions. "Add job" is a floating button or a toolbar item, never a tab.
- Motion tokens: 150 to 250 ms ease-out for feedback, such as a job sliding out on "Mark done". Under `prefers-reduced-motion: reduce`, swap to a 100 ms opacity cross-fade. No parallax and no looping animation.
