// ============================================================
// SYNDICATE META-GAME — AI Bot .io Leaderboard, Ranks & Heist Tiers
// Replaces multiplayer with 16 lively AI criminal bots whose scores
// climb organically while you pull off Vault Heists & Rival Bounties.
// Pure derived state (zero changes required to save.ts schema).
// ============================================================

import type { SaveData } from './save'

export interface SyndicateBot {
  id: string
  handle: string
  crew: string
  color: string
  baseScore: number
  ratePerMin: number
}

export interface SyndicateEntry {
  id: string
  handle: string
  crew: string
  color: string
  score: number
  rank: number
  isPlayer: boolean
}

export interface SyndicateRank {
  title: string
  minScore: number
  nextScore: number | null
  payoutBonusPct: number
  badgeColor: string
}

export interface HeistTierInfo {
  tier: number
  name: string
  basePay: number
  heatLabel: string
  nextAt: number | null
}

export const SYNDICATE_RANKS: SyndicateRank[] = [
  { title: 'Street Runner', minScore: 0,      nextScore: 6000,   payoutBonusPct: 0,  badgeColor: '#94a3b8' },
  { title: 'Wheelman',      minScore: 6000,   nextScore: 18000,  payoutBonusPct: 5,  badgeColor: '#38bdf8' },
  { title: 'Enforcer',      minScore: 18000,  nextScore: 42000,  payoutBonusPct: 10, badgeColor: '#a78bfa' },
  { title: 'Vault Fixer',   minScore: 42000,  nextScore: 85000,  payoutBonusPct: 15, badgeColor: '#f472b6' },
  { title: 'Syndicate Cap', minScore: 85000,  nextScore: 160000, payoutBonusPct: 20, badgeColor: '#fb923c' },
  { title: 'Harbor Boss',   minScore: 160000, nextScore: null,   payoutBonusPct: 25, badgeColor: '#facc15' },
]

export const SYNDICATE_BOTS: SyndicateBot[] = [
  { id: 'bot-vex',    handle: 'VEX_9',      crew: 'Redline',    color: '#ff2d95', baseScore: 148000, ratePerMin: 260 },
  { id: 'bot-kairo',  handle: 'KAIRO',      crew: 'Dockside',   color: '#22d3ee', baseScore: 112000, ratePerMin: 220 },
  { id: 'bot-mira',   handle: 'MIRA_K',     crew: 'Neon Coil',  color: '#c084fc', baseScore: 86500,  ratePerMin: 190 },
  { id: 'bot-kronos', handle: 'KRONOS',     crew: 'Iron Bay',   color: '#fb923c', baseScore: 64000,  ratePerMin: 175 },
  { id: 'bot-sable',  handle: 'SABLE',      crew: 'Nightshift', color: '#f472b6', baseScore: 49500,  ratePerMin: 155 },
  { id: 'bot-nico',   handle: 'NICO_V',     crew: 'Pier 7',     color: '#38bdf8', baseScore: 37200,  ratePerMin: 140 },
  { id: 'bot-tora',   handle: 'TORA',       crew: 'Shibuya',    color: '#fb7185', baseScore: 28400,  ratePerMin: 125 },
  { id: 'bot-rook',   handle: 'ROOK_77',    crew: 'West End',   color: '#facc15', baseScore: 21500,  ratePerMin: 110 },
  { id: 'bot-zenith', handle: 'ZENITH',     crew: 'Skyline',    color: '#34d399', baseScore: 15800,  ratePerMin: 95 },
  { id: 'bot-cinder', handle: 'CINDER',     crew: 'Yard Dogs',  color: '#f97316', baseScore: 11200,  ratePerMin: 85 },
  { id: 'bot-nyx',    handle: 'NYX',        crew: 'Velvet',     color: '#a78bfa', baseScore: 7800,   ratePerMin: 75 },
  { id: 'bot-jett',   handle: 'JETT',       crew: 'Harbor Run', color: '#2dd4bf', baseScore: 5200,   ratePerMin: 65 },
  { id: 'bot-bolt',   handle: 'BOLT',       crew: 'Freeway',    color: '#60a5fa', baseScore: 3400,   ratePerMin: 55 },
  { id: 'bot-halo',   handle: 'HALO_04',    crew: 'Midtown',    color: '#f59e0b', baseScore: 2100,   ratePerMin: 45 },
  { id: 'bot-ghost',  handle: 'GHOSTLINE',  crew: 'Subway',     color: '#94a3b8', baseScore: 1100,   ratePerMin: 35 },
  { id: 'bot-ace',    handle: 'ACE_LOW',    crew: 'South Pier', color: '#64748b', baseScore: 450,    ratePerMin: 25 },
]

export function playerSyndicateScore(save: SaveData, sessionBounties: number): number {
  return Math.round(
    (save.cash ?? 0) +
    (save.bank ?? 0) +
    (save.stats.heists ?? 0) * 3200 +
    (save.stats.getaways ?? 0) * 950 +
    (save.stats.races ?? 0) * 700 +
    (save.stats.deliveries ?? 0) * 450 +
    (save.stats.fares ?? 0) * 400 +
    (save.level ?? 1) * 900 +
    sessionBounties * 1400,
  )
}

export function syndicateRankFor(score: number): SyndicateRank {
  let cur = SYNDICATE_RANKS[0]
  for (const r of SYNDICATE_RANKS) {
    if (score >= r.minScore) cur = r
  }
  return cur
}

export function heistTierFor(heistsDone: number): HeistTierInfo {
  if (heistsDone >= 9) return { tier: 4, name: 'Harbor Central Bank', basePay: 3400, heatLabel: '★★★★', nextAt: null }
  if (heistsDone >= 5) return { tier: 3, name: 'Armored Convoy Hijack', basePay: 2100, heatLabel: '★★★★', nextAt: 9 }
  if (heistsDone >= 2) return { tier: 2, name: 'Dockside Vault', basePay: 1350, heatLabel: '★★★', nextAt: 5 }
  return { tier: 1, name: 'Corner Store Smash', basePay: 800, heatLabel: '★★★', nextAt: 2 }
}

export type SyndicateOpId = 'heist' | 'bounty' | 'legend'

export interface SyndicateOp {
  id: SyndicateOpId
  title: string
  desc: string
  reward: number
  done: boolean
}

export const SYNDICATE_OPS: Omit<SyndicateOp, 'done'>[] = [
  { id: 'heist',  title: 'Vault Breaker', desc: 'Complete 1 Vault Heist',                reward: 750 },
  { id: 'bounty', title: 'Bounty Hunter', desc: 'Take down 1 Rival Boss (car or gun)',   reward: 500 },
  { id: 'legend', title: 'Street Legend', desc: 'Score a $200+ drift or evade Patrol',   reward: 400 },
]

export interface SyndicateSnapshot {
  entries: SyndicateEntry[]
  playerRank: number
  totalCount: number
  playerScore: number
  rankInfo: SyndicateRank
  heistTier: HeistTierInfo
  nextRival: SyndicateEntry | null
  bountiesClaimed: number
  ops: SyndicateOp[]
}

export function buildSyndicateBoard(
  save: SaveData,
  elapsedSec: number,
  sessionBounties: number,
  completedOps?: ReadonlySet<SyndicateOpId>,
): SyndicateSnapshot {
  const mins = Math.max(0, elapsedSec / 60)
  const pScore = playerSyndicateScore(save, sessionBounties)
  const rankInfo = syndicateRankFor(pScore)
  const heistTier = heistTierFor(save.stats.heists ?? 0)
  const raw: Omit<SyndicateEntry, 'rank'>[] = SYNDICATE_BOTS.map((b) => ({
    id: b.id,
    handle: b.handle,
    crew: b.crew,
    color: b.color,
    score: Math.round(b.baseScore + b.ratePerMin * mins),
    isPlayer: false,
  }))
  raw.push({
    id: 'player',
    handle: 'YOU (NIGHTHAWK)',
    crew: rankInfo.title,
    color: '#22d3ee',
    score: pScore,
    isPlayer: true,
  })
  raw.sort((a, b) => b.score - a.score)
  const entries: SyndicateEntry[] = raw.map((e, i) => ({ ...e, rank: i + 1 }))
  const playerIdx = entries.findIndex((e) => e.isPlayer)
  const nextRival = playerIdx > 0 ? entries[playerIdx - 1] : null
  const ops: SyndicateOp[] = SYNDICATE_OPS.map((o) => ({
    ...o,
    done: completedOps ? completedOps.has(o.id) : false,
  }))
  return {
    entries,
    playerRank: playerIdx + 1,
    totalCount: entries.length,
    playerScore: pScore,
    rankInfo,
    heistTier,
    nextRival,
    bountiesClaimed: sessionBounties,
    ops,
  }
}
