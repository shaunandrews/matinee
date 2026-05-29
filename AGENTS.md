# Project Notes

- Don't start the dev server without being asked to; the user likely has it running already.
- The user will do visual testing; you don't need to open the browser to run visual tests, just tell the user your work is ready for review.
- Run `npm run build` when changing TypeScript, Vue, or shared CSS unless the user asks to skip verification.

# Design System

- Global styles are composed from `src/styles/style.css`.
- Design tokens live in:
  - `src/styles/colors.css` for light/dark color variables.
  - `src/styles/type.css` for font family, font sizes, and line heights.
  - `src/styles/space.css` for spacing scale variables.
  - `src/styles/radius.css` for border-radius scale variables.
  - `src/styles/utilities.css` for Tailwind-like layout and spacing utilities.
- Bootstrap Icons are available globally via `bootstrap-icons/font/bootstrap-icons.css`; prefer `src/components/Icon.vue` for app usage.
- Prefer the existing CSS variables instead of hard-coded values:
  - Colors: `--color-chrome-bg`, `--color-chrome-fg`, `--color-chrome-fg-muted`, `--color-chrome-border`.
  - Type: `--font-family-base`, `--font-size-2xs`, `--font-size-xs`, `--font-size-sm`, `--font-size-md`, `--font-size-lg`, `--font-size-xl`, `--line-height-base`, `--line-height-readable`.
  - Space: `--space-2xs`, `--space-xs`, `--space-s`, `--space-m`, `--space-l`, `--space-xl`, `--space-2xl`, `--space-3xl`.
  - Radius: `--radius-0`, `--radius-s`, `--radius-m`, `--radius-l`, `--radius-full`.

# Utility Classes

- Use utilities from `src/styles/utilities.css` for common layout and spacing before adding one-off component CSS.
- Stack helpers:
  - `grid`, `block`, `inline-flex`.
  - `hstack` for horizontal flex layout.
  - `vstack` for vertical flex layout.
  - `flex-wrap`, `flex-nowrap`, `flex-1`, `flex-none`, `self-start`.
- Alignment helpers:
  - `items-start`, `items-center`, `items-end`, `items-stretch`.
  - `justify-start`, `justify-center`, `justify-end`, `justify-between`, `justify-around`, `justify-evenly`.
  - `justify-items-center`, `place-items-center`, `place-items-start-center`.
- Sizing and overflow helpers:
  - `w-full`, `h-full`, `min-w-0`, `min-h-0`.
  - `overflow-hidden`, `overflow-auto`, `overflow-x-auto`.
- Text helpers:
  - `text-left`, `text-center`, `whitespace-nowrap`.
- Radius helpers:
  - `rounded-0`, `rounded-s`, `rounded-m`, `rounded-l`, `rounded-full`, `rounded-inherit`.
- Gap helpers use the spacing scale: `gap-0`, `gap-2xs`, `gap-xs`, `gap-s`, `gap-m`, `gap-l`, `gap-xl`, `gap-2xl`, `gap-3xl`.
- Padding helpers use the spacing scale:
  - All sides: `p-*`.
  - Inline/block: `px-*`, `py-*`.
  - Individual sides: `pt-*`, `pb-*`, `pl-*`, `pr-*`.
- Margin helpers use the spacing scale:
  - All sides: `m-*`.
  - Inline/block: `mx-*`, `my-*`.
  - Individual sides: `mt-*`, `mb-*`, `ml-*`, `mr-*`.
- Utility size suffixes are `0`, `2xs`, `xs`, `s`, `m`, `l`, `xl`, `2xl`, `3xl`.

# Components

- Reuse existing Vue components from `src/components` before creating new shared UI:
  - `Button.vue`: base button wrapper with inherited typography and disabled state.
  - `Icon.vue`: Bootstrap Icons wrapper; pass names without the `bi-` prefix, for example `name="search"`.
  - `TopBar.vue`: app header, brand link, library tab navigation, and end slot.
  - `ConnectView.vue`: Plex connection/discovery screen.
  - `LibraryView.vue`: main library shell, controls, modal orchestration, and now-playing integration.
  - `LibraryGrid.vue`: library item grid, empty/loading states, and media card selection.
  - `MediaDetails.vue`: media detail view, show season/episode browser, and play actions.
  - `NowPlayingPanel.vue`: floating/full-size now-playing shell, resize handles, and player actions.
  - `PlexPlayer.vue`: playback surface, player controls, next-up UI, and playback diagnostics.
  - `SearchInput.vue`: reusable search input with chrome token styling and `v-model`-style API.
- Keep component-specific styling in the component's scoped style block when it describes unique structure or behavior.
- Prefer shared tokens and utilities for spacing, flex layout, alignment, and color so new UI stays consistent with the rest of Matinee.
