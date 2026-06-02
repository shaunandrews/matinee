# Plex Progress Tracking — Design

**Date:** 2026-06-01
**Status:** Approved, implementing

## Goal

Full read + write loop with the Plex server so playback progress, resume points,
and watched state stay in sync across all Plex clients — and surface that state
in Matinee's UI.

Today progress is purely local (`sessionStorage`). Plex never learns where you
stopped, and Matinee ignores the `viewOffset`/`viewCount` Plex already stores.

## Architecture (Approach A)

All Plex progress operations are plain GET requests through the existing
`/api/plex` proxy — no new backend infrastructure.

| Module | Change |
|---|---|
| `src/plex.ts` | Add `reportTimeline()`, `scrobble()`, `unscrobble()`, `fetchOnDeck()`. Extend `parseMediaItem` + `PlexMediaItem` with `viewOffset`, `viewCount`, `lastViewedAt`, `leafCount`, `viewedLeafCount`. |
| `src/composables/usePlexProgress.ts` | **New.** Owns timeline cadence + watched-threshold logic. Exposes `report(progress)`, `markWatched()`, `markUnwatched()`, `clearResume()`. |
| `src/App.vue` | Instantiate `usePlexProgress(connection)`; call `report()` from existing `updatePlaybackProgress()`. Add `patchItemProgress()` + `onDeck` ref. |
| UI components | Render resume bars, watched badges, resume/restart prompt, manual controls, Continue Watching row. |

`PlexPlayer.vue` behavior is unchanged — it already emits the progress events we
need. Writes are fire-and-forget (logged on failure, never block playback).

## Read side

Parsed fields: `viewOffset` (ms), `viewCount`, `lastViewedAt`, and for
shows/seasons `leafCount` + `viewedLeafCount`.

- **Resume bar on posters** — `viewOffset / duration`; shown when `viewOffset > 0`
  and not fully watched. In `LibraryGrid.vue`.
- **Watched badge** — `viewCount > 0` for leaves; `viewedLeafCount === leafCount`
  for shows/seasons (with a partial treatment otherwise).
- **Continue Watching row** — `fetchOnDeck(sectionKey)` →
  `GET /library/sections/{key}/onDeck`, scoped to the selected library so each
  library has its own row (not a single global mix). Plex's On Deck natively
  mixes in-progress items and next-unwatched episodes. Reloaded on library change
  and after playback ends.
- **Resume vs. Restart** — see below.

## Write side

`usePlexProgress.report()`:
- Throttle steady-state timeline reports to once / **10s** while playing.
- Fire immediately on play, pause, seek, stop. On stop/unmount send
  `state=stopped` with the final offset.
- `GET /:/timeline?ratingKey=…&key=/library/metadata/{ratingKey}&state=…&time={ms}&duration={ms}&identifier=com.plexapp.plugins.library`

**Watched threshold:** when `currentTime / duration ≥ 0.90` (named constant), fire
`GET /:/scrobble` once for the item, then stop reporting its offset. Also scrobble
on natural `ended`.

**Manual controls** (`MediaDetails.vue`):
- Mark watched → `/:/scrobble`
- Mark unwatched → `/:/unscrobble`
- Clear resume → `/:/unscrobble` (Plex clears `viewOffset`; also marks unwatched —
  native behavior). Shown only when `viewOffset > 0`.

Scrobble/unscrobble use `identifier=com.plexapp.plugins.library&key={ratingKey}`.

## Resume source of truth

Plex `viewOffset` is canonical (cross-reload, cross-device).

- Add `startOffsetSeconds` prop to `PlexPlayer.vue`; when set it seeks there on
  `loadedmetadata` instead of consulting the local snapshot.
- Local `sessionStorage` snapshot demoted to crash/reload recovery of the live
  now-playing item only.
- **Resume/Restart prompt:** triggering play on an item with `viewOffset > 60s`
  (and not watched) shows "Resume from MM:SS" vs "Start over." Resume →
  `startOffsetSeconds = viewOffset/1000`; Start over → `0`. No offset → plays
  immediately as today.

## Data freshness

`patchItemProgress(ratingKey, { viewOffset, viewCount, lastViewedAt })` in
`App.vue` updates every in-memory copy (`mediaItems`, `allMediaItems`,
`libraryItemsByKey`, `selectedItem`, season episodes) after scrobble/unscrobble/
stop. Continue Watching refetches `onDeck` after playback ends. No full reloads.

## Error handling & testing

- Writes are best-effort: caught, logged via `setPlexLogger`, never interrupt
  playback. Read failures degrade gracefully (Continue Watching row hides).
- Cadence/threshold logic kept as pure functions for clarity/testability.
- No test runner in project; verification is `npm run build` (vue-tsc) + manual
  visual testing.
