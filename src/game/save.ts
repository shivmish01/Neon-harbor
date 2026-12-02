// ============================================================
// NIGHTHAWK — save system (localStorage)
// Holds cash, XP, unlocks, loadout. localStorage is the offline
// copy; vplay.gg owns premium entitlements (VCoins live there).
// ============================================================

export interface Stats {
  deliveries: number
  races: number
  bestRace: number // seconds, 0 = none
  bestDrift: number
  busts: number
  fares: number // taxi passengers delivered
  getaways: number // patrol pursuits escaped
  heists: number // multi-stage heists completed
  tows: number // wreck tows paid (first one ever is free)
  repairs: number // garage repairs paid (first one ever is free)
  cred: number // lifetime Street Cred banked (Phase 1)
}

/** Night Shift (Phase 1, step 4): 3 small goals per set. They never expire —
    a 5-minute visit still finishes something. Completing a set pays
    cash 250×level + 500 XP and posts a fresh set. */
export interface ShiftGoal {
  id: string
  label: string
  target: number
  progress: number
  done: boolean
}
export interface NightShift {
  goals: ShiftGoal[]
  completedCount: number // sets finished (drives shift.complete.* milestones)
}

export interface SaveData {
  cash: number
  /** BayDay-style garage bank: surplus auto-deposits at the garage (above
      $500 carried). Purchases draw cash first, then bank. Fines bite cash. */
  bank: number
  /** In-game clock in minutes from midnight (1 real second = 1 game minute).
      Pure flavor that drives the HUD/day-name — never gates anything. */
  clockMin: number
  xp: number
  level: number
  shards: string[] // collected shard ids
  owned: string[] // owned shop item ids (skins + themes, cash-bought or free)
  skin: string
  theme: string
  /** Legacy Early Access demo flags. No longer grant anything; kept only so
      old saves load. Migration keeps whatever items were locally owned. */
  fullAccess: boolean
  legend: boolean
  muted: boolean
  tutorialDone: boolean // first-time onboarding finished (or skipped)
  autoCycle: boolean // environment rotates through owned themes on a timer
  achievements: string[] // unlocked achievement ids
  districts: string[] // districts the player has entered at least once
  landmarks: string[] // discovered landmark names (persisted so reloads don't re-pay)
  upgrades: Record<'engine' | 'nitro' | 'tires' | 'armor' | 'suspension' | 'horn', number> // bought performance levels (0-3)
  controls: 'joystick' | 'buttons' // touch control scheme
  /** body damage 0-100 — crashes cost, the garage repairs. NEVER slows the car. */
  damage: number
  /** vplay.gg milestone ids already reported — each is sent at most once */
  reportedMilestones: string[]
  stats: Stats
  shift: NightShift
  /** Free-roam cred XP anti-farm window. Saved (not in memory) and timed with
      real clock ms, so reloading the page can't reset the 400 XP / 10 min cap. */
  credCap: { windowStartMs: number; xpUsed: number }
  /** Rival-crew challenges beaten per district id (0..5). 5 = district taken. */
  crews: Record<string, number>
  /** Daily Harbor Contract: best payout for `day` (UTC yyyy-mm-dd) and runs that day. */
  daily: { day: string; best: number; runs: number }
  /** Weekly Harbor GP: best finish time in seconds for ISO week `key` (0 = none yet). */
  weekly: { key: string; best: number; runs: number }
  /** World Circuit (v2): total km driven across ALL runs — the odometer that
      never resets. Drives the endless city-zone cycle. */
  worldKm: number
  /** full laps of the 7-city circuit completed */
  laps: number
  /** city zones the player has entered at least once (achievement + discovery) */
  zonesSeen: string[]
  /** Story beats (Mia's thread) already shown — each fires exactly once. */
  storySeen: string[]
  /** Crew bosses beaten in a street duel (district ids) — first win pays extra */
  rivalsBeaten: string[]
  /** broken part id from the last WRECK (see BREAKDOWNS). Null = nothing broken.
      The part carries a driving penalty until the garage repairs it. */
  breakdown: string | null
  /** Owned safehouse ids (see SAFEHOUSES in engine). Bought at the door (U),
      each pays rent every in-game night, sleeping there wipes Patrol heat. */
  properties: string[]
  /** Last in-game day rent was paid (floor(clockMin/1440)). Rollover pays all
      owned safehouses once per day. */
  rentDay: number
  /** Owned melee weapon ids (see WEAPONS in engine). 'fist' is always owned. */
  weapons: string[]
  /** Currently equipped melee weapon id — the weapon wheel edits this. */
  weapon: string
  /** Player settings (BayDay-parity settings screen, Phase A2). Deep-merged in
      loadSave so old saves gain the block without migration. */
  settings: {
    quality: 'auto' | 'low' | 'medium' | 'high'
    brightness: number // 0.6–1.4, 1 = the graded default look
    masterVol: number // 0–1
    musicVol: number // 0–1
    sfxVol: number // 0–1 (engine, sirens, ambience, UI blips)
    camShake: boolean
  }
}

const KEY = 'neon-harbor-save-v1'

export function defaultSave(): SaveData {
  return {
    cash: 250,
    bank: 0,
    clockMin: 22 * 60, // the harbor opens at night — 22:00
    xp: 0,
    level: 1,
    shards: [],
    owned: ['stock', 'midnight', 'day'],
    skin: 'stock',
    theme: 'midnight',
    fullAccess: false,
    legend: false,
    muted: false,
    tutorialDone: false,
    autoCycle: false,
    achievements: [],
    districts: [],
    landmarks: [],
    upgrades: { engine: 0, nitro: 0, tires: 0, armor: 0, suspension: 0, horn: 0 },
    controls: 'joystick',
    damage: 0,
    reportedMilestones: [],
    stats: { deliveries: 0, races: 0, bestRace: 0, bestDrift: 0, busts: 0, fares: 0, getaways: 0, heists: 0, tows: 0, repairs: 0, cred: 0 },
    shift: { goals: [], completedCount: 0 },
    credCap: { windowStartMs: 0, xpUsed: 0 },
    crews: {},
    daily: { day: '', best: 0, runs: 0 },
    weekly: { key: '', best: 0, runs: 0 },
    worldKm: 0,
    laps: 0,
    zonesSeen: [],
    storySeen: [],
    rivalsBeaten: [],
    breakdown: null,
    properties: [],
    rentDay: 0,
    weapons: ['fist'],
    weapon: 'fist',
    settings: { quality: 'auto', brightness: 1, masterVol: 1, musicVol: 1, sfxVol: 1, camShake: true },
  }
}

export function loadSave(): SaveData {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return defaultSave()
    const parsed = JSON.parse(raw) as Partial<SaveData>
    const base = defaultSave()
    const merged: SaveData = {
      ...base,
      ...parsed,
      stats: { ...base.stats, ...(parsed.stats ?? {}) },
      shards: [...new Set(parsed.shards ?? [])],
      owned: parsed.owned ?? base.owned,
      upgrades: { ...base.upgrades, ...(parsed.upgrades ?? {}) },
      landmarks: parsed.landmarks ?? [],
      legend: parsed.legend ?? false,
      reportedMilestones: parsed.reportedMilestones ?? [],
      shift: {
        completedCount: parsed.shift?.completedCount ?? 0,
        goals: (parsed.shift?.goals ?? []).map((g) => ({ ...g })),
      },
      credCap: {
        windowStartMs: parsed.credCap?.windowStartMs ?? 0,
        xpUsed: parsed.credCap?.xpUsed ?? 0,
      },
      crews: { ...(parsed.crews ?? {}) },
      daily: { day: parsed.daily?.day ?? '', best: parsed.daily?.best ?? 0, runs: parsed.daily?.runs ?? 0 },
      weekly: { key: parsed.weekly?.key ?? '', best: parsed.weekly?.best ?? 0, runs: parsed.weekly?.runs ?? 0 },
      worldKm: parsed.worldKm ?? 0,
      laps: parsed.laps ?? 0,
      zonesSeen: parsed.zonesSeen ?? [],
      breakdown: parsed.breakdown ?? null,
      bank: parsed.bank ?? 0,
      clockMin: parsed.clockMin ?? 22 * 60,
      properties: parsed.properties ?? [],
      // Existing saves start collecting rent from their CURRENT day — never
      // retro-payouts for days that already passed before the feature existed.
      rentDay: parsed.rentDay ?? Math.floor((parsed.clockMin ?? 22 * 60) / 1440),
      weapons: [...new Set(['fist', ...(parsed.weapons ?? [])])],
      weapon: parsed.weapon ?? 'fist',
      settings: { ...base.settings, ...(parsed.settings ?? {}) },
    }
    // Legacy Early Access demo: fullAccess/legend granted everything locally.
    // Keep whatever items the player already owned (it was a free demo), but
    // the flags themselves no longer unlock anything new.
    if (parsed.fullAccess) {
      merged.fullAccess = false
      const legacy = ['blue', 'amber', 'white', 'viper', 'golden']
      for (const id of legacy) if (!merged.owned.includes(id)) merged.owned.push(id)
    }
    merged.legend = false
    if (parsed.legend && !merged.owned.includes('aurora')) {
      // Aurora Prime is now earned in-game; old legend flag doesn't grant it
    }
    // Equipped weapon must be owned — a corrupt/old save never leaves the
    // wheel pointing at nothing.
    if (!merged.weapons.includes(merged.weapon)) merged.weapon = 'fist'
    return merged
  } catch {
    return defaultSave()
  }
}

export function persistSave(data: SaveData): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(data))
  } catch {
    // storage unavailable (private mode etc.) — play session-only
  }
}

/** XP needed to go from `level` to `level + 1`.
    Phase 1 curve: 600 + 300 × level (was level × 1000 — L10 needed 45,000 XP
    and was never reached; now ~19,500). Migration-safe by construction:
    grantXp only ever ADDS levels, so no existing save can drop a level. */
export function xpForLevel(level: number): number {
  return 600 + 300 * level
}

/** Add XP, handle level-ups. Returns how many levels gained. */
export function grantXp(save: SaveData, amount: number): number {
  save.xp += amount
  let ups = 0
  while (save.xp >= xpForLevel(save.level)) {
    save.xp -= xpForLevel(save.level)
    save.level += 1
    ups += 1
  }
  return ups
}

/** Today's key for the Daily Harbor Contract (UTC, so every player shares it). */
export function dailyKey(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10)
}

/** This week's key for the Weekly Harbor GP (ISO week, UTC), e.g. "2026-W41". */
export function weekKey(now: Date = new Date()): string {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
  const dow = d.getUTCDay() || 7
  d.setUTCDate(d.getUTCDate() + 4 - dow)
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1))
  const week = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7)
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`
}
