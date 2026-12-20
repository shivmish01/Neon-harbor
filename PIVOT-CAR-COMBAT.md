# NIGHTHAWK — Car Combat Pivot (one-pager)

**Decision:** the CAR is the hero. On-foot stays as-is but gets zero new investment. All depth moves into driving, destruction and upgrades.

**Quality pillars (the bar for every build):** LOOK (BayDay-level finish in our synth-noir style), COLLISION (nothing ever ghosts through anything), EASY CONTROLS (stick = wheel, no manuals), DEPTH (damage model → upgrades → heat ladder → harbor waters).

## Why (from the BayDay RE)
BayDay wins GTA-clone because they run real GTA character assets we can't touch. But they are NOT a car battler. Carmageddon / Twisted Metal / Smash Karts prove the genre — and .io players already understand "drive, smash, upgrade". Our driving (PBR paint, suspension, drift, police interceptors, roadblocks) is already our best-looking system.

## Core loop (60 seconds)
DROP IN → pick a contract (ram jobs: smash a store, wreck a rival crew car, survive the Patrol) → CAUSE DAMAGE (props, cars, facades pay cash + chain multipliers) → ESCALATE (heat: interceptors → SWAT trucks → spike strips) → ESCAPE or WRECK → BANK → GARAGE UPGRADE → repeat harder.

## Damage model (the heart)
- `IMPACT = mass × Δv² × ZONE × ANGLE`
- Zones per car: FRONT RAM ×1.5 (upgradable ×2.2) · SIDE ×1.0 · REAR ×0.7
- Angle: T-bone ×1.6 · head-on ×1.2 · side-swipe ×0.6 · rear-end ×0.8
- Crumple stages per car: CLEAN → DENTED → SMOKING → BURNING → WRECKED(→ explosion, 12m chain radius)
- Your car takes damage the same way — armor soaks before body. Wreck = impound + fine (existing busted loop).

## Upgrade tree (garage, cash-gated, visible on the body)
| Track | T1 | T2 | T3 |
|---|---|---|---|
| RAM BAR | +30% front dmg | +60% + ram plate mesh | +100%, no self-dmg head-on |
| ARMOR | +25 hp | +50 hp + plates | +80 hp, side swipe immunity |
| ENGINE | +8% top/accel | +16% | +25%, flame exhausts |
| NITRO | +20% boost | +40% + 2nd tank | +60%, nitro ram shockwave |
| SUSPENSION | −20% body roll | +grip, drift hold | jump landings, curbs flat-out |

## Destruction tiers (the city scars)
- T1 PROPS: cones, bins, hydrants, stalls — impulse physics, fly, pay $5–20
- T2 STOREFRONTS: glass showers, awnings tear, signs swing and fall — $40–120, +heat
- T3 STRUCTURES: scaffold collapse, bus stop crumple, phone booth — $200+, +1★, slowmo cam
- Chain system: destruction within 4s keeps a ×N multiplier alive (existing cred chain, extended).

## Police = boss ladder
1★ interceptors tail · 2★ PIT maneuvers + quadcopters · 3★ roadblocks + spike strips · 4★ SWAT trucks (heavy mass, ram YOU) · 5★ chopper spotlight + road spikes. Already 70% built.

## Missions re-skinned to cars
Ram-runs (destroy target store), crew-wreck duels (existing rivals → car combat), getaways, convoy hijack (heist tiers stay, breach becomes "ram the vault door"), demolition derbies at the dockyard arena.

## Kept / Cut
KEPT: city, zones, heists, heat/pursuit, syndicate bots (become rival DRIVERS), garage economy, day/night.
FROZEN: on-foot combat, weapons, character art (works, untouched).
CUT: character upgrade paths, cover/crouch (never built — now officially out).

## First build slice (prototype order)
1. Ram damage + crumple stages + explosion chains
2. Physics props everywhere (cones/bins/hydrants) with cash feedback
3. RAM BAR + ARMOR tracks live in garage
4. SWAT truck at 4★

## World liveliness (build alongside slices — the city must feel awake)
- **Working harbor:** gantry cranes cycling containers onto a moored cargo freighter (lift → traverse → drop loop), container stacks, dock workers, forklift props. The port WORKS while you fight.
- **Ship traffic:** cargo freighters and ferries crossing the bay on lanes; coast-patrol cutters at high heat; a rare black STEALTH ship that slips through at night as a sighting (later: heat-5 event).
- **China-style traffic density:** more cars per zone, tighter following gaps, rush-hour waves, scooters filtering between lanes (light visual vehicles that dodge you). Streets should feel crowded, not empty.
- **Crowd density + reactions:** more peds, phone-filming when you rampage, sidewalk scatter on explosions.

## Phase 2 — HARBOR WATERS (boats)
Same damage model on hulls, never a naval sim (buoyancy = bounce curve, wake = foam trail, steering = driftier cars).
- Dock-stealable GUNBOATS: F at a pier, mounted deck gun with forward firing arc
- Coast-patrol chase boats join at 3★+ when you flee to the pier — the chase gains a second arena
- ARMOR/ENGINE garage tracks apply to hulls — your land build feeds your sea build
- Sea heist variant: convoy raid on a cargo freighter

## Kept / Cut
KEPT: city, zones, heists, heat/pursuit, syndicate bots (become rival DRIVERS), garage economy, day/night.
FROZEN: on-foot combat, weapons, character art (works, untouched).
CUT: character upgrade paths, cover/crouch (never built — now officially out).
