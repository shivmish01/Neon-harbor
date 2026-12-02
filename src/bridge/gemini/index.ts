// ============================================================
// NIGHTHAWK — Gemini module entry point
// ============================================================
// GEMINI: this is YOUR file. Implement initGameUi() here and put
// everything you build under src/bridge/gemini/ (components,
// systems, styles). You may freely create files in this folder.
// Do NOT edit engine.ts, App.tsx, save.ts or anything outside
// src/bridge/gemini/ — the game talks to you through `bridge`.
//
// Your four systems (see docs/GEMINI-HANDOFF.md):
//   1. Smartphone (P)       — remote jobs, vehicle delivery, contacts
//   2. Radio wheel (hold R) — stations + procedural Web Audio
//   3. Weapon/item wheel    — radial selector UI (hold Tab)
//   4. Real estate          — safehouses: passive income, spawn, heat wipe
//
// Rules:
//   - Mount your own overlay root (a <div> you append to document.body).
//     React is available — you may createRoot() on your own container.
//   - `npx tsc -b` must pass clean before handoff.
//   - Unmount everything in destroyGameUi() (called on engine teardown).
// ============================================================

import type { GameBridge } from '../GameBridge'

let currentBridge: GameBridge | null = null

/** Called once by the app right after the engine is created. */
export function initGameUi(bridge: GameBridge): void {
  currentBridge = bridge
  // TODO(Gemini): mount your overlay root and systems here.
  // Example (safe to delete):
  //   const root = document.createElement('div')
  //   root.id = 'gemini-ui-root'
  //   document.body.appendChild(root)
  void currentBridge
}

/** Called when the engine is torn down (screen change / reload). */
export function destroyGameUi(): void {
  // TODO(Gemini): unsubscribe ticks/events, unmount your root.
  currentBridge = null
}
