# NIGHTHAWK (Neon Harbor) — Architecture & Collaboration Notes

**For Gemini (and any collaborator). Read fully before writing a line of code.**

## Stack & layout

- **Vite + React + TypeScript + Three.js.** No game engine framework — the whole simulation lives in one class.
- `src/game/engine.ts` (~14,400 lines) — the `GameEngine` class: world, traffic, police, peds, physics, themes, missions, weapons, heli. This is 90% of the game.
- `src/game/assets.ts` — model loading, shared materials (city, cars, windows).
- `src/game/content.ts` — cars/skins/archetypes, themes, shop data.
- `src/App.tsx` — all HUD/menus/overlays (React). Engine talks to it through a `hooks` object (`onToast`, `onHud`, `getSave`, `commit`, …).
- Save system: single save object via `hooks.getSave()` (returns a fresh copy — **never cache it**) + `hooks.commit()`. Persistence is localStorage + VPlay cloud. **There is no Economy/Progression module — ignore any doc that references them.**
- Art: `models/` (GLTF cars/characters/city kits), `assets-src/` (sources), `kenney-*` (base kits). Preserve the original 3D art and fonts.

## Branch discipline (non-negotiable)

- `vplay-integration` — dev source of truth. Current HEAD: `464cca66`.
- `gh-pages` — **built artifacts only** (dist copied in). Deploy = build + copy into a gh-pages worktree. **Never commit source here, never push without Shivam explicitly saying ship it.**
- Work on `gemini/<feature>` branches, small commits, no force pushes. Open work gets verified before merge.
- `backup/doubao-12-06` — a previous AI's detour, kept for reference only. Do not build on it.

## Build & verify

```bash
npx tsc -b && npx vite build           # must exit 0
python3 -m http.server 8899 -d dist    # serve the build
# boot: http://localhost:8899/?skipOnboard&debug=1
# debug handle: window.__nh (engine at window.__nh.engine ?? window.__nh)
# click "ENTER THE HARBOR", press T to skip tutorial
```

Headless verification rig exists in `../.tooling/` (puppeteer-core + chrome-headless-shell). Pattern: `.tooling/revert-verify.mjs`, `.tooling/lt-panic.mjs`. Screenshots go to `../car-showroom/compare/`. **Never claim done without a headless run + screenshots.**

## ALREADY BUILT — do not rebuild these

| System | Where | Notes |
|---|---|---|
| Gun combat (pistol/SMG) | `shoot()`, weapon wheel (TAB) | hitscan + tracers, police return fire at ★3+, HP + WASTED flow |
| Melee weapons + shop | ⚔️ tab in garage shop | fist/pipe/bat/katana |
| Flyable helicopter + parachute | `enterHeli`, park-block helipad | F to fly/bail, steerable chute |
| Safehouses (real estate) | 3 buyable homes, U to buy/sleep | rent income, heat wipe |
| Phone (O) + Radio (Y) | overlays in App.tsx | remote jobs, valet, 4 stations |
| Heat/pursuit | `updateCruisers` | cruisers, roadblocks, crew cars, AI heli, ram/bust, return fire |
| Crew bosses / duels | rival runners + pink routes | district turf challenges |
| Traffic AI | `updateTraffic` | signals, car-following, horn yield, **panic-flee** (Dec 12) |
| On-foot collision | sweep + parked-car box + eject | solid world (Dec 11) |
| Day/night themes | ThemeMix/`applyMix` | incl. `cityTint` day-facade fix (Dec 12) |
| Difficulty scaling | pursuit speeds scale w/ level | (Dec 12) |

## REAL gaps worth your time (in priority order)

1. **Character animation quality** — run-cycle speed matching, jump tuck, sprint lean, slide. Our rig uses `footMixer` with `footIdle/footWalk/footMove/footJump/footPunch` actions. The REA doc's `applyRigPose` code references a removed system (`rigBones`/`rigOffset`/`footSlide`) and won't compile — rewrite against our actual rig.
2. **HUD declutter toward BayDay-minimal** — right column (App.tsx ~1450–1720): hide PATROL at 0 heat, collapse SHIFT card by default, merge Shards into the zone pill.
3. **World art depth** — distant zone buildings (`buildZoneCityVisuals`) read flat; facade tint/contrast variation.
4. **Mobile UX polish** — keep the mobile HUD layout as-is; improve feel, not layout.

## Known gotchas

- Theme transitions run through `applyMix` — anything that hard-writes light intensities must scale by `this.darkness()` (see `enterOwnCar`).
- Traffic cars only update when `t.zone === this.lastZoneId`.
- On foot, `this.pos` IS the walker (synced every frame); car position is `this.car.position`.
- `getSave()` returns a clone; mutate then `hooks.commit()`.
