// ============================================================
// NIGHTHAWK — GameBridge
// The ONLY supported way for external modules (Gemini: phone,
// radio, weapon wheel, real estate) to talk to the game.
// Anything not on this interface is engine-private and may
// change without notice. See docs/GEMINI-HANDOFF.md.
// ============================================================

import type { SaveData } from '../game/save'

/** Snapshot of everything an overlay needs to render. Poll per tick. */
export interface BridgePlayerState {
  x: number
  z: number
  /** radians, 0 = +Z (north on the map is up) */
  heading: number
  speedKmh: number
  /** true = walking, false = driving */
  onFoot: boolean
  /** continuous wanted level, 0..5 */
  heat: number
  /** Math.floor(heat) — the star count shown on the HUD */
  heatStars: number
  level: number
  /** carried cash — fines and street spends bite this first */
  cash: number
  /** garage bank balance — untouchable by fines */
  bank: number
  /** district id at the player position, null when between districts */
  district: string | null
  /** in-game minutes from midnight (1 real second = 1 game minute) */
  clockMin: number
  paused: boolean
  mission: { kind: string; name: string; stage: string } | null
}

/** Engine lifecycle events the bridge pushes (everything else: poll onTick). */
export type BridgeEvent = 'busted' | 'wrecked' | 'missionDone' | 'levelUp'

export interface GameBridge {
  /** Current player snapshot — cheap, safe to call every frame. */
  getPlayerState(): BridgePlayerState

  /**
   * Subscribe to the engine's update loop (called once per simulation frame,
   * BEFORE render). Returns an unsubscribe function — call it on unmount.
   */
  onTick(cb: (dt: number) => void): () => void

  /**
   * Subscribe to a lifecycle event. missionDone payload:
   * { name: string; reward: number }. levelUp payload: { level: number }.
   * Returns an unsubscribe function.
   */
  on(evt: 'missionDone', cb: (payload: { name: string; reward: number }) => void): () => void
  on(evt: 'levelUp', cb: (payload: { level: number }) => void): () => void
  on(evt: 'busted' | 'wrecked', cb: () => void): () => void

  /** HUD toast (the notification column, right side). Keep under ~60 chars. */
  toast(msg: string, kind?: 'info' | 'good' | 'warn'): void

  /** Start a contract immediately (what the phone's remote-jobs list calls). */
  startMission(kind: 'delivery' | 'race' | 'taxi' | 'getaway' | 'heist'): void
  /** Abandon the running contract (no payout, no penalty). */
  cancelMission(): void

  /** Pay the player (adds to carried cash, with the usual pop animation). */
  credit(amount: number): void
  /**
   * Charge the player — carried cash first, then bank. Returns false (and
   * charges nothing) when the total balance can't cover it.
   */
  debit(amount: number): boolean

  /** Wanted level → 0 (real-estate "sleep it off" uses this). */
  clearHeat(): void

  /** Move the player car (and player) to a world position. Y is managed. */
  teleport(x: number, z: number): void
  /** Free unstick: snap back onto the nearest road at full health of input. */
  respawn(): void

  /** Read-only save snapshot (cash, level, owned, stats, settings...). */
  getSave(): Readonly<SaveData>
  /**
   * Mutate + persist the save in one commit (real estate ownership, phone
   * unlock flags...). Never write to localStorage directly.
   */
  mutateSave(mutate: (save: SaveData) => void): void

  /** Pause/resume the simulation (overlays that must freeze the world). */
  setPaused(v: boolean): void
}
