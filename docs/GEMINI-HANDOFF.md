# NIGHTHAWK — Gemini Handoff Document

**Read this fully before writing a single line of code.**

You are building four systems on top of an existing, working, live game.
The game is **NIGHTHAWK — First Light**, an open-world night-city driving game
(GTA/BayDay-style) for **vplay.gg**. It already has: a 10×10-block multi-district
3D city, a GLTF vehicle fleet with per-class handling, on-foot/driving switching,
missions (courier, taxi, race, getaway, **heist**), a police heat system with
pursuits, crews/districts ownership, a garage economy (cash + bank), and a
save system.

Your job is the **GTA UI layer** — systems that sit ON TOP of the game, not
inside it.

---

## 1. Your scope (all four, in priority order)

### 1. Smartphone (key: P)
GTA-style phone overlay.
- **Remote jobs**: list and start contracts without driving to a beacon —
  call `bridge.startMission(kind)` with `delivery | taxi | race | getaway | heist`.
  Disable heist when `bridge.getPlayerState().level < 3` (show 🔒).
- **Vehicle delivery**: order the owned car to the player's position —
  implement with `bridge.teleport(x, z)` on a nearby road point + a toast.
- **Contacts/flavor**: 2-3 fake contacts (Mia the dispatcher, the Fence, the
  Garage) with one-line messages that react to `missionDone` events.
- Open/close with **P** and a touch button you render yourself. Pause the
  world while open: `bridge.setPaused(true)`; ALWAYS restore on close.

### 2. Radio wheel (hold R)
- Radial selector, GTA-style: 4 stations (e.g. NIGHT FM synthwave, HARBOR
  phonk, STATIC talk, OFF).
- Audio: **procedural Web Audio** (your own oscillators/sequencing — no
  copyrighted music, no external files). Keep each station under ~2% CPU.
- Duck (lower volume) automatically when `heatStars >= 2` (pursuit) and
  restore after. Radio only plays while NOT `onFoot` (it's the car radio).
- Hold R opens the wheel (slow the world is NOT required), release selects.

### 3. Weapon/item wheel (hold Tab)
- Radial selector UI with slow-motion feel. Items: fists, nitro flare,
  repair kit, radio. (Actual weapons come later — this is the WHEEL and the
  selection plumbing; Kimi wires combat effects in phase 3.)
- While open, show current selection centered; on release, apply:
  repair kit → `bridge.credit(-cost)` style flow is NOT needed — just show
  the selected item and `bridge.toast()` for now. The wheel is a UI deliverable.

### 4. Real estate (safehouses)
- 3 purchasable safehouses at fixed map positions (pick road-adjacent
  coordinates; the city spans roughly ±205 world units).
- Flow: walk/drive to the door → your overlay offers purchase →
  `bridge.debit(price)` → record ownership with `bridge.mutateSave()`.
- Owned safehouse gives: passive income per in-game day (read
  `clockMin` deltas on tick), a spawn option via `bridge.teleport()`, and
  **heat wipe** when the player "sleeps": `bridge.clearHeat()`.

---

## 2. Hard rules (violating these = rejected work)

1. **Only create/edit files under `src/bridge/gemini/`.** Your entry point
   `src/bridge/gemini/index.ts` already exists and is wired into the app —
   implement `initGameUi(bridge)` and `destroyGameUi()` there. The app calls
   them; you never touch the app.
2. **Never touch**: `src/game/engine.ts`, `src/App.tsx`, `src/game/save.ts`,
   `src/bridge/GameBridge.ts`, physics, missions, heat, HUD.
3. **Talk to the game ONLY through the `GameBridge` interface**
   (`src/bridge/GameBridge.ts` — the full API reference is in §4). Do not
   reach into `window.__nh`, do not import engine internals, do not write
   to `localStorage` directly (use `bridge.mutateSave`).
4. **Mount your own UI root.** `document.body.appendChild()` a container
   div and render into it (React `createRoot` is available — React 18 is
   already a dependency; or plain DOM if you prefer). Unmount everything in
   `destroyGameUi()`. Give every element a `gemini-` prefixed id/class.
5. **Mobile-first**: the game is primarily played on phones. Every overlay
   must be usable with thumbs — large tap targets (≥44px), no hover-only
   interactions, and it must not cover the existing touch controls
   (bottom-left joystick, bottom-right buttons) unless it pauses the game.
6. **UX language**: this game teaches without paragraphs. Maximum one short
   sentence per screen element. Icons + numbers > text. Sci-fi HUD style,
   cyan/amber palette (`#22d3ee`, `#fbbf24`), dark glass panels
   (`bg-slate-900/90`, borders `border-cyan-500/30`). Tailwind is available.
7. **`npx tsc -b` must pass with zero errors** before you hand off.
8. Do not add npm dependencies without asking. Everything you need
   (React, Tailwind, Web Audio) is already here.

---

## 3. Repo orientation

```
src/
  game/engine.ts      — the 3D world, physics, missions, police. NOT YOURS.
  game/save.ts        — SaveData shape (read it to know what you can store). NOT YOURS.
  game/content.ts     — districts, cars, zones data. Read-only reference.
  App.tsx             — React HUD. NOT YOURS.
  bridge/GameBridge.ts— YOUR API CONTRACT. Read every line.
  bridge/gemini/      — YOUR FOLDER. Entry: index.ts (already wired).
docs/GEMINI-HANDOFF.md — this file
```

Build & run:
```bash
npx tsc -b          # typecheck — must be clean
npx vite build      # production build
npx vite dev        # local dev server (if you want one; port may vary)
```

Runtime check trick: after `initGameUi` runs, your module can keep the
`bridge` reference in module scope (see the existing stub).

---

## 4. GameBridge API reference (verbatim from src/bridge/GameBridge.ts)

```ts
interface BridgePlayerState {
  x, z: number            // world position (city spans ±205)
  heading: number         // radians
  speedKmh: number
  onFoot: boolean         // true = walking, false = driving
  heat: number            // 0..5 continuous wanted level
  heatStars: number       // floor(heat)
  level, cash, bank: number
  district: string | null
  clockMin: number        // in-game minutes; 1 real second = 1 game minute
  paused: boolean
  mission: { kind, name, stage } | null
}

interface GameBridge {
  getPlayerState(): BridgePlayerState          // cheap, call every frame
  onTick(cb: (dt: number) => void): () => void // sim-rate; returns unsubscribe
  on('missionDone', cb: ({name, reward}) => void): () => void
  on('levelUp',    cb: ({level}) => void): () => void
  on('busted' | 'wrecked', cb: () => void): () => void

  toast(msg, kind?: 'info'|'good'|'warn'): void

  startMission(kind: 'delivery'|'race'|'taxi'|'getaway'|'heist'): void
  cancelMission(): void

  credit(amount): void        // pay the player
  debit(amount): boolean      // charge cash→bank; false if can't afford

  clearHeat(): void           // wanted level → 0
  teleport(x, z): void
  respawn(): void             // snap to nearest road (unstick)

  getSave(): Readonly<SaveData>
  mutateSave(mutate: (save: SaveData) => void): void  // mutate + persist

  setPaused(v: boolean): void
}
```

**Patterns you will need:**

- *Per-frame UI state* (radio ducking, safehouse proximity): subscribe with
  `onTick`, call `getPlayerState()`, diff yourself. Always unsubscribe in
  `destroyGameUi`.
- *Reacting to payouts* (phone contacts, income): `on('missionDone', ...)`.
- *Charging money*: ALWAYS `debit()` first; it returns false when the player
  can't afford it — show a `toast('Not enough cash', 'warn')`.
- *Storing new data* (owned properties): `mutateSave(s => { (s as any).properties = [...] })`.
  Prefer extending with ONE new top-level key, e.g. `save.gemini = { ... }`.

---

## 5. Definition of done (per system)

- Works on a 390×844 phone viewport AND 1280×760 desktop.
- Zero `tsc` errors, zero console errors during a 60-second play session.
- Open → use → close → re-open 10× without leaks (listeners unsubscribed).
- Pausing: if your overlay pauses the game, closing it ALWAYS unpauses —
  including closing via Escape, backdrop tap, and engine teardown.
- No engine files modified (`git diff --stat` shows only `src/bridge/gemini/`).

## 6. Contact & sequencing

- Kimi owns: engine, missions, physics, heat, save, HUD, deployment.
- You own: `src/bridge/gemini/`.
- Merge protocol: you commit only inside your folder; Kimi reviews the
  diff, runs the typecheck + a headless playtest, then merges.
- Phase order: **phone → radio → real estate → weapon wheel** (wheel last,
  its effects are wired by Kimi in the next phase).

*GameBridge implemented and verified 2026-12-02. If something you need is
missing from the bridge, ASK — do not work around it.*
