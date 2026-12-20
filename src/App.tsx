// ============================================================
// NIGHTHAWK — React shell: boot screen, main menu (over the
// live 3D city), HUD with police instructions, shop, vplay.gg
// integration (VCoins, entitlements, cloud save, milestones).
// ============================================================

import { useCallback, useEffect, useRef, useState } from 'react'
import { GameEngine, type HudState } from './game/engine'
import { loadGameAssets, type GameAssets } from './game/assets'
import {
  SKINS, THEMES, HARBOR_PASS_ID, HARBOR_PASS_ITEMS, GAME_VERSION, GAME_TITLE,
  ACHIEVEMENTS, DISTRICTS, UPGRADES, WORLD_ZONES, breakdownById, feelForSkin,
  type Skin, type Theme, type UpgradeId,
} from './game/content'
import { loadSave, persistSave, defaultSave, type SaveData, dailyKey, weekKey } from './game/save'
import { CREWS, CREW_STEPS, HOME_TURF_BONUS, crewFor, crewRep, districtOwned, districtsOwned } from './game/crews'
import { VPlay, type VPlayInit, type PurchaseResult } from './vplay/sdk'
import { initGameUi, destroyGameUi } from './bridge/gemini'
import { BUILD_HASH, BUILD_TIME } from './gen-build'
import HowToPlay from './components/HowToPlay'
import CarShowroom from './components/CarShowroom'
import { getSkin } from './game/content'

type Screen = 'boot' | 'menu' | 'game'
type Overlay = null | 'shop' | 'jobs' | 'pause' | 'help' | 'progress' | 'map' | 'settings' | 'phone' | 'syndicate'

interface Toast {
  id: number
  msg: string
  kind: 'info' | 'cash' | 'warn' | 'good'
}

let toastId = 0

// Photo mode color grades (CSS filters applied to the 3D canvas)
const PHOTO_FILTERS = [
  { name: 'Normal', css: 'none' },
  { name: 'Golden', css: 'sepia(0.35) saturate(1.4) contrast(1.05)' },
  { name: 'Noir', css: 'grayscale(1) contrast(1.25) brightness(1.05)' },
  { name: 'Vapor', css: 'saturate(1.8) hue-rotate(25deg) contrast(1.1)' },
  { name: 'Cyber', css: 'saturate(1.5) hue-rotate(180deg) contrast(1.15)' },
]

export default function App() {
  const [screen, setScreen] = useState<Screen>('boot')
  const [overlay, setOverlay] = useState<Overlay>(null)
  // GTA-style phone: which app is open inside the phone overlay, and the
  // contacts feed (Mia / Garage / Dispatch react to what happens out there).
  const [phoneApp, setPhoneApp] = useState<null | 'jobs' | 'car' | 'msgs' | 'props'>(null)
  // GTA weapon wheel (hold TAB on foot): open state + hovered sector
  const [wheelOpen, setWheelOpen] = useState(false)
  const [wheelHi, setWheelHi] = useState<string | null>(null)
  const wheelHiRef = useRef<string | null>(null)
  const [phoneMsgs, setPhoneMsgs] = useState<{ from: string; text: string }[]>([
    { from: 'MIA', text: 'Welcome to the Harbor. Jobs pay cash — the Patrol pays attention.' },
    { from: 'THE FENCE', text: 'Word is the gold beacons pay best. LVL 3 and I can get you in.' },
  ])
  const [shopTab, setShopTab] = useState<'skins' | 'themes' | 'upgrades' | 'garage' | 'weapons'>('skins')
  // The car on the showroom turntable — follows the equipped skin until the
  // player taps another card.
  const [showSkinId, setShowSkinId] = useState<string | null>(null)
  const [progressTab, setProgressTab] = useState<'trophies' | 'districts'>('trophies')
  // Every district is open: a returning player picks where tonight starts.
  const [startDistrict, setStartDistrict] = useState('downtown')
  const [tutorialHidden, setTutorialHidden] = useState(false)
  // Night Shift card: expanded on desktop, collapsed one-liner on touch
  const [shiftOpen, setShiftOpen] = useState(false)
  // First-run tap-through onboarding overlay (separate localStorage flag —
  // never touches the save format). Shown once before the FIRST NIGHT steps.
  const [onboardStep, setOnboardStep] = useState<number | null>(null)
  const ONBOARD_KEY = 'nh-onboard-v1'
  const skipOnboard = typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('skipOnboard')
  const [photoMode, setPhotoMode] = useState(false)
  const [photoFilter, setPhotoFilter] = useState(0)
  const [save, setSave] = useState<SaveData>(() => loadSave())
  const [hud, setHud] = useState<HudState | null>(null)
  const [toasts, setToasts] = useState<Toast[]>([])
  const [bustedFlash, setBustedFlash] = useState(false)
  const [wreckFlash, setWreckFlash] = useState(false)
  const [wastedFlash, setWastedFlash] = useState(false)
  // World Circuit (v2): cinematic city-entrance banner (auto-hides)
  const [zoneBanner, setZoneBanner] = useState<{ id: string; name: string; landmark: string; unlockLevel: number; locked: boolean } | null>(null)
  // Crash feedback: timestamp of the last damage spike (drives a short red
  // edge flash). lastDamageRef tracks the previous frame's body damage.
  const [dmgFlash, setDmgFlash] = useState(0)
  const lastDamageRef = useRef(0)
  // Mission-complete result banner — carries the 📷 photo button on mobile
  const [winBanner, setWinBanner] = useState<{ name: string; reward: number } | null>(null)
  const [confirmReset, setConfirmReset] = useState(false)
  // Opening splash: Vary Gaming "PRESENTS" → vplay.gg "EXCLUSIVE" → title screen.
  // 0 = Vary Gaming, 1 = vplay.gg, 2 = splash finished. Skipped by ?autostart
  // (automated tests) and dismissible with a click/tap.
  const [splashStep, setSplashStep] = useState(0)
  // vplay.gg integration: mode/player/VCoin balance/premium entitlements.
  // vplay.gg owns money + ownership — the game only asks via the SDK.
  const [vplay, setVplay] = useState<VPlayInit | null>(null)
  const [vcBalance, setVcBalance] = useState(0)
  const [entitlements, setEntitlements] = useState<string[]>([])
  const [hostPaused, setHostPaused] = useState(false)
  const entitlementsRef = useRef<string[]>([])
  entitlementsRef.current = entitlements
  const vplayRef = useRef<VPlayInit | null>(null)
  vplayRef.current = vplay
  const lastCloudSaveRef = useRef(0)
  const pausedByHiddenRef = useRef(false)
  const lastKnownRef = useRef<{ ach: string[]; districts: string[] }>({ ach: [], districts: [] })
  // Mobile/tablet players get on-screen drive controls instead of keyboard hints.
  // ?forcetouch forces the touch path on desktop — used to preview the mobile FTUE.
  const [isTouch] = useState(
    () =>
      typeof window !== 'undefined' &&
      (window.matchMedia('(pointer: coarse)').matches ||
        'ontouchstart' in window ||
        new URLSearchParams(window.location.search).has('forcetouch')),
  )
  // Short landscape phones (≤440px tall) run the compact HUD — matches the
  // CSS media query. Used for content triage (what renders at all, not just
  // how big it is).
  const compactHud =
    isTouch &&
    typeof window !== 'undefined' &&
    window.matchMedia('(max-height: 440px), (orientation: portrait) and (max-width: 440px)').matches
  // Mobile plays in landscape. We never ask the player to rotate: Android
  // Chrome gets a real orientation lock from the entry tap, and everything
  // else (iOS Safari…) gets the root div CSS-rotated into landscape below.
  const [isPortrait, setIsPortrait] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(orientation: portrait)').matches,
  )
  const [viewSize, setViewSize] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 0,
    h: typeof window !== 'undefined' ? window.innerHeight : 0,
  }))
  useEffect(() => {
    if (!isTouch) return
    const mq = window.matchMedia('(orientation: portrait)')
    const update = () => {
      setIsPortrait(mq.matches)
      setViewSize({ w: window.innerWidth, h: window.innerHeight })
      // the rotated root changes the canvas box without a window resize —
      // nudge the engine so it re-sizes to what the player now sees
      requestAnimationFrame(() => window.dispatchEvent(new Event('resize')))
    }
    update()
    mq.addEventListener('change', update)
    // The browser bar showing/hiding changes the size without a rotation;
    // the rotated root must follow it or the game spills off-screen.
    const onResize = () => setViewSize({ w: window.innerWidth, h: window.innerHeight })
    window.addEventListener('resize', onResize)
    return () => {
      mq.removeEventListener('change', update)
      window.removeEventListener('resize', onResize)
    }
  }, [isTouch])

  // ---------- mobile FTUE logic: onboarding advances by DOING ----------
  // (drive, swipe, boost) — not by reading. A fallback SKIP never traps anyone.
  const [obFallback, setObFallback] = useState(false)
  useEffect(() => {
    setObFallback(false)
    if (onboardStep === null || onboardStep < 1) return
    const gated = isTouch ? onboardStep <= 4 : onboardStep <= 2
    if (!gated) return
    const t = setTimeout(() => setObFallback(true), onboardStep === 4 ? 16000 : 11000)
    return () => clearTimeout(t)
  }, [onboardStep, isTouch])
  // Auto-advance guard: schedule each step's "done → next" exactly once.
  const obAdvRef = useRef(false)
  useEffect(() => {
    obAdvRef.current = false
  }, [onboardStep])
  // Touch FTUE action gates: car moving (step 1), nitro fired (step 3),
  // reached the garage beam (step 4) → flash ✓, then move on.
  // NOTE: no cleanup on the timeout — hud updates re-run this effect every
  // frame and a cleanup would cancel the scheduled advance. obAdvRef already
  // guarantees it schedules exactly once per step.
  // Remembers the BayDay start (spawned on foot) so step 1 completes on F-enter
  const obFootRef = useRef(false)
  useEffect(() => {
    if (!isTouch || onboardStep === null || obAdvRef.current) return
    if (hud?.onFoot) obFootRef.current = true
    const done =
      (onboardStep === 1 && !!hud && ((obFootRef.current && !hud.onFoot) || hud.speedKmh > 8)) ||
      (onboardStep === 3 && !!hud && (hud.boosting || hud.boost < 95)) ||
      (onboardStep === 4 && !!hud?.nearGarage)
    if (!done) return
    obAdvRef.current = true
    setTimeout(() => setOnboardStep(onboardStep + 1), 950)
  }, [isTouch, onboardStep, hud])
  // Step 2 (touch): steering is a horizontal swipe — detect a real swipe
  // anywhere on screen and count it as "user did it".
  const [obSwiped, setObSwiped] = useState(false)
  useEffect(() => {
    if (!isTouch || onboardStep !== 2) return
    setObSwiped(false)
    // Upright phones show the game rotated 90°: the game's left-right is the
    // screen's up-down.
    const across = (t: Touch | undefined) => (t ? (isPortrait ? t.clientY : t.clientX) : null)
    let startX: number | null = null
    const ts = (e: TouchEvent) => {
      startX = across(e.touches[0])
    }
    const tm = (e: TouchEvent) => {
      if (startX === null || obAdvRef.current) return
      const dx = (across(e.touches[0]) ?? startX) - startX
      if (Math.abs(dx) > 50) {
        setObSwiped(true)
        obAdvRef.current = true
        setTimeout(() => setOnboardStep(3), 950)
      }
    }
    window.addEventListener('touchstart', ts, { passive: true })
    window.addEventListener('touchmove', tm, { passive: true })
    return () => {
      window.removeEventListener('touchstart', ts)
      window.removeEventListener('touchmove', tm)
    }
  }, [isTouch, onboardStep, isPortrait])

  // Splash sequence timing: each card holds ~2.2s (1.3s on vplay.gg);
  // ?autostart (dev builds only) skips straight into the game
  useEffect(() => {
    if (import.meta.env.DEV && new URLSearchParams(window.location.search).has('autostart')) {
      setSplashStep(2)
      return
    }
    if (splashStep >= 2) return
    // The owner's cinematic opening (Vary Gaming PRESENTS → vplay.gg
    // EXCLUSIVE) plays at the SAME pace everywhere, vplay.gg included —
    // never shorten it. Tap to skip stays.
    const t = setTimeout(() => setSplashStep((s) => s + 1), 2200)
    return () => clearTimeout(t)
  }, [splashStep])

  const canvasRef = useRef<HTMLCanvasElement>(null)
  const minimapRef = useRef<HTMLCanvasElement>(null)
  const gpsRef = useRef<HTMLCanvasElement>(null)
  const engineRef = useRef<GameEngine | null>(null)
  const assetsRef = useRef<GameAssets | null>(null)
  const enterGameRef = useRef<(() => void) | null>(null)
  const [assetsReady, setAssetsReady] = useState(false)
  const [loadPct, setLoadPct] = useState(0)
  const saveRef = useRef(save)
  saveRef.current = save
  const screenRef = useRef(screen)
  screenRef.current = screen
  const overlayRef = useRef(overlay)
  overlayRef.current = overlay

  const pushToast = useCallback((msg: string, kind: Toast['kind']) => {
    const id = ++toastId
    setToasts((t) => [...t.slice(-3), { id, msg: isTouch ? sanitizeForTouch(msg) : msg, kind }])
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200)
  }, [isTouch])

  // ---- vplay.gg helpers ----
  /** One-time milestones: each id is reported to vplay.gg at most once per save. */
  const reportMilestone = useCallback((id: string) => {
    const s = saveRef.current
    if (s.reportedMilestones.includes(id)) return
    s.reportedMilestones.push(id)
    persistSave(s)
    if (vplayRef.current?.mode === 'vplay') VPlay.milestone(id)
  }, [])

  /** Cloud save with a 15-second throttle (localStorage stays the offline copy). */
  const saveCloudThrottled = useCallback((force = false) => {
    if (vplayRef.current?.mode !== 'vplay') return
    const now = Date.now()
    if (!force && now - lastCloudSaveRef.current < 15000) return
    lastCloudSaveRef.current = now
    const s = saveRef.current
    VPlay.saveCloud({ cash: s.cash, xp: s.xp, level: s.level, shards: s.shards, owned: s.owned, skin: s.skin, theme: s.theme, achievements: s.achievements, districts: s.districts, landmarks: s.landmarks, stats: s.stats, tutorialDone: s.tutorialDone, upgrades: s.upgrades, crews: s.crews, shift: s.shift, daily: s.daily, weekly: s.weekly, damage: s.damage, reportedMilestones: s.reportedMilestones })
  }, [])

  const commit = useCallback(() => {
    persistSave(saveRef.current)
    setSave({ ...saveRef.current })
    // Diff achievements/districts so each new one fires its milestone once.
    // Purchase achievements are excluded — rewarding a purchase is a loop.
    const s = saveRef.current
    for (const id of s.achievements) {
      if (!lastKnownRef.current.ach.includes(id)) {
        lastKnownRef.current.ach.push(id)
        if (id !== 'buy-skin' && id !== 'buy-theme') reportMilestone(`ach.${id}`)
      }
    }
    for (const id of s.districts) {
      if (!lastKnownRef.current.districts.includes(id)) {
        lastKnownRef.current.districts.push(id)
        reportMilestone(`district.${id}`)
      }
    }
    // Levels and first jobs (reportMilestone dedupes per save, so a plain
    // "is it true now" check is enough — no extra diff state needed).
    for (let lv = 2; lv <= Math.min(s.level, 30); lv++) reportMilestone(`level.${lv}`)
    if (s.stats.deliveries > 0) reportMilestone('job.first.courier')
    if (s.stats.races > 0) reportMilestone('job.first.race')
    if (s.stats.fares > 0) reportMilestone('job.first.taxi')
    if (s.stats.getaways > 0) reportMilestone('job.first.getaway')
    saveCloudThrottled()
  }, [reportMilestone, saveCloudThrottled])

  // ---- VPlay bootstrap: init, host events, visibility pause, cloud save ----
  useEffect(() => {
    let cancelled = false
    const unsubs: Array<() => void> = []
    VPlay.init({ gameId: 'neon-harbor', sdkVersion: 1 }).then((init) => {
      if (cancelled) return
      setVplay(init)
      setVcBalance(init.vcoins)
      setEntitlements(init.entitlements)
      entitlementsRef.current = init.entitlements
      // Cloud save wins when it is ahead of the local copy (level/xp compare)
      if (init.mode === 'vplay' && init.save && typeof init.save === 'object') {
        const cloud = init.save as Partial<SaveData>
        const local = saveRef.current
        const cloudXp = (cloud.level ?? 1) * 1000 + (cloud.xp ?? 0)
        const localXp = local.level * 1000 + local.xp
        if (cloudXp > localXp) {
          const merged: SaveData = {
            ...local,
            ...cloud,
            stats: { ...local.stats, ...(cloud.stats ?? {}) },
            owned: [...new Set([...(local.owned ?? []), ...(cloud.owned ?? [])])],
            reportedMilestones: [...new Set([...(local.reportedMilestones ?? []), ...(cloud.reportedMilestones ?? [])])],
            upgrades: { ...local.upgrades, ...(cloud.upgrades ?? {}) },
            crews: { ...local.crews, ...(cloud.crews ?? {}) },
            shift: cloud.shift ?? local.shift,
            daily: cloud.daily ?? local.daily,
            weekly: cloud.weekly ?? local.weekly,
            credCap: local.credCap,
          }
          saveRef.current = merged
          persistSave(merged)
          setSave({ ...merged })
        }
      }
    })
    unsubs.push(VPlay.on('pause', () => {
      // host asked us to freeze — go quiet immediately, no interstitial yet
      engineRef.current?.setPaused(true)
      engineRef.current?.suspendAudio()
      VPlay.gameplayStop()
      saveCloudThrottled(true)
    }))
    unsubs.push(VPlay.on('resume', () => {
      // host is back — resume immediately. Audio may still need a gesture, so
      // we attempt resume quietly and let the next tap/click re-sync it.
      setHostPaused(false)
      engineRef.current?.setPaused(false)
      engineRef.current?.resumeAudio()
      VPlay.gameplayStart()
    }))
    unsubs.push(VPlay.on('mute', () => {
      saveRef.current.muted = true
      commit()
    }))
    unsubs.push(VPlay.on('unmute', () => {
      saveRef.current.muted = false
      commit()
    }))
    unsubs.push(VPlay.on('entitlements', (data) => {
      const list = (data as { entitlements?: string[] } | undefined)?.entitlements ?? []
      setEntitlements(list)
      entitlementsRef.current = list
    }))
    unsubs.push(VPlay.on('vcoins', (data) => {
      const bal = (data as { vcoins?: number } | undefined)?.vcoins
      if (typeof bal === 'number') setVcBalance(bal)
    }))
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        engineRef.current?.setPaused(true)
        engineRef.current?.suspendAudio()
        VPlay.gameplayStop()
        saveCloudThrottled(true)
        pausedByHiddenRef.current = true
      } else if (pausedByHiddenRef.current) {
        pausedByHiddenRef.current = false
        // Auto-resume on return — a tab switch must never leave the player
        // staring at a pause wall. Audio resumes quietly; the browser re-syncs
        // it on the next user gesture if it was blocked.
        setHostPaused(false)
        engineRef.current?.setPaused(false)
        engineRef.current?.resumeAudio()
        VPlay.gameplayStart()
      }
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', onVisibility)
      for (const u of unsubs) u()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Gameplay signals: driving vs menus (vplay.gg tracks session state)
  useEffect(() => {
    if (vplay?.mode !== 'vplay') return
    if (screen === 'game' && overlay === null && !hostPaused) VPlay.gameplayStart()
    else VPlay.gameplayStop()
  }, [screen, overlay, hostPaused, vplay])

  const ensureEngine = useCallback((): GameEngine | null => {
    if (engineRef.current) return engineRef.current
    const canvas = canvasRef.current
    const minimap = minimapRef.current
    const assets = assetsRef.current
    if (!canvas || !minimap || !assets) return null
    const engine = new GameEngine(canvas, minimap, {
      getSave: () => saveRef.current,
      commit,
      onHud: (h) => {
        // Damage spike → one short red edge flash, so a dent is FELT even with
        // eyes on the road (no text, no overlay). Repairs lower damage — no flash.
        if (h.damage > lastDamageRef.current + 1.5) {
          lastDamageRef.current = h.damage
          setDmgFlash(Date.now())
        } else {
          lastDamageRef.current = h.damage
        }
        setHud(h)
      },
      onToast: (msg, kind) => pushToast(msg, kind),
      onBusted: () => {
        setBustedFlash(true)
        setPhoneMsgs((m) => [{ from: 'DISPATCH', text: 'Booked again. Fines hit your pocket — bank the cash next time.' }, ...m].slice(0, 8))
        // booking card reads for ~4s, then the engine has already released
        // you at the garage
        window.setTimeout(() => setBustedFlash(false), 4000)
      },
      onWrecked: () => {
        setWreckFlash(true)
        setPhoneMsgs((m) => [{ from: 'GARAGE', text: 'She is back on the lift. That dent is going to cost you.' }, ...m].slice(0, 8))
        window.setTimeout(() => setWreckFlash(false), 2200)
      },
      onWasted: () => {
        setWastedFlash(true)
        setPhoneMsgs((m) => [{ from: 'DISPATCH', text: 'Shots fired — suspect down at the scene. Patched up at the garage.' }, ...m].slice(0, 8))
        // matches the engine's 3.5s WASTED card timer
        window.setTimeout(() => setWastedFlash(false), 3500)
      },
      onZoneEntered: (zoneId) => {
        const z = WORLD_ZONES.find((wz) => wz.id === zoneId)
        if (!z) return
        setZoneBanner({ id: z.id, name: z.name, landmark: z.landmark, unlockLevel: z.unlockLevel, locked: saveRef.current.level < z.unlockLevel })
        window.setTimeout(() => setZoneBanner((b) => (b && b.id === zoneId ? null : b)), 4200)
      },
      onLevelUp: (level) => pushToast(`LEVEL UP — you reached level ${level}!`, 'good'),
      onMilestone: (id) => reportMilestone(id),
      onScore: (board, key, value) => { if (vplayRef.current?.mode === 'vplay') VPlay.score(board, key, value) },
      onMissionDone: (name, reward) => {
        pushToast(`${name} complete!  +$${reward}`, 'good')
        setPhoneMsgs((m) => [{ from: 'MIA', text: `Nice run — $${reward} paid. Keep the car shiny side up.` }, ...m].slice(0, 8))
        setWinBanner({ name, reward })
        window.setTimeout(() => setWinBanner((w) => (w && w.name === name ? null : w)), 10000)
      },
      onPressE: () => {
        if (screenRef.current === 'game' && overlayRef.current === null) setOverlay('jobs')
      },
      onPauseToggle: () => {
        if (screenRef.current !== 'game') return
        setOverlay((o) => (o === null ? 'pause' : o))
      },
      onPhotoToggle: () => {
        if (screenRef.current !== 'game') return
        setPhotoMode((m) => {
          engineRef.current?.setPhotoMode(!m)
          return !m
        })
      },
      onWheel: (open) => {
        if (screenRef.current !== 'game') return
        if (open) {
          wheelHiRef.current = saveRef.current.weapon
          setWheelHi(saveRef.current.weapon)
          setWheelOpen(true)
        } else {
          setWheelOpen(false)
          const id = wheelHiRef.current
          if (id) engineRef.current?.equipWeapon(id)
        }
      },
    }, assets, gpsRef.current ?? undefined)
    // Quality watchdog — now on EVERY platform: it is the thermal safety net
    // that steps quality down if the machine can't hold the frame rate (a
    // throttling laptop shows up as sustained low fps). Healthy desktops run
    // at the 60fps cap and never trigger it; touch/software rigs get lower
    // thresholds because their baseline is weaker.
    const software = engine.isSoftwareRenderer()
    engine.setAutoQualityEnabled(true, isTouch ? 42 : software ? 24 : 30)
    engine.setUiTouch(isTouch)
    engine.setOnboardingActive(onboardStep !== null)
    // Saved player settings (BayDay-parity settings screen) — applied before
    // the first frame so there is no flash of the wrong brightness/quality.
    {
      const st = saveRef.current.settings
      engine.setBrightness(st.brightness)
      engine.camShakeEnabled = st.camShake
      engine.setQualityPreset(st.quality)
      engine.setVolumes({ master: st.masterVol, music: st.musicVol, sfx: st.sfxVol })
      engine.setFootStart(!skipOnboard)
    }
    engineRef.current = engine
    // Gemini modules (phone, radio, real estate) mount against the GameBridge
    initGameUi(engine.getBridge())
    // Dev-only introspection handle for automated play-testing (position,
    // speed, stuck state). Never shipped — tree-shaken from release builds.
    if (import.meta.env.DEV) (window as unknown as { __nh: unknown }).__nh = engine
    return engine
    // onboardStep intentionally omitted: the engine is created once and
    // setOnboardingActive is kept current by a separate effect.
  }, [commit, pushToast, isTouch, reportMilestone])

  // Load the 3D model packs first, then create the engine so the menus
  // float over the fully-built live city.
  useEffect(() => {
    let cancelled = false
    loadGameAssets((done, total) => {
      const pct = Math.round((done / Math.max(total, 1)) * 100)
      if (!cancelled) setLoadPct(pct)
      VPlay.loading(pct / 100)
    })
      .then((assets) => {
        if (cancelled) return
        assetsRef.current = assets
        setAssetsReady(true)
        VPlay.loading(1)
        try {
          ensureEngine()
        } catch (err) {
          pushToast(`Could not start: ${err instanceof Error ? err.message : String(err)}`, 'warn')
          throw err
        }
      })
      .catch((err) => {
        pushToast(`Could not load game models: ${err instanceof Error ? err.message : String(err)}`, 'warn')
      })
    return () => {
      cancelled = true
    }
  }, [ensureEngine, pushToast])

  // Fullscreen + landscape lock in one call. Must run inside a user gesture
  // (tap). Android Chrome honors both; iOS Safari silently ignores them (the
  // CSS-rotated root covers that case), so this never throws.
  const goImmersive = useCallback(() => {
    try {
      const el = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => Promise<void> }
      const p = el.requestFullscreen?.() ?? el.webkitRequestFullscreen?.()
      if (p && typeof p.catch === 'function') p.catch(() => {})
    } catch { /* fullscreen not permitted — fine */ }
    try {
      const so = window.screen.orientation as unknown as { lock?: (o: string) => Promise<void> }
      const lp = so.lock?.('landscape')
      if (lp && typeof lp.catch === 'function') lp.catch(() => {})
    } catch { /* orientation lock unsupported */ }
  }, [])

  // First tap anywhere on a phone (splash card, menu, anywhere) goes immersive
  // immediately — launching feels instant, like the PC build opening maximized.
  useEffect(() => {
    if (!isTouch) return
    const onFirstTap = () => {
      if (vplayRef.current?.mode === 'vplay') return
      goImmersive()
      window.removeEventListener('pointerdown', onFirstTap)
    }
    window.addEventListener('pointerdown', onFirstTap)
    return () => window.removeEventListener('pointerdown', onFirstTap)
  }, [isTouch, goImmersive])

  // Enter the game world
  const enterGame = useCallback(() => {
    try {
      const engine = ensureEngine()
      if (!engine) throw new Error('Game engine could not start (canvas missing)')
      try {
        engine.startAudio()
      } catch {
        // Audio unavailable — the game still runs silently
      }
      engine.setMuted(saveRef.current.muted)
      engine.setAttract(false)
      // Phones/tablets: go truly fullscreen AND lock landscape (hide browser
      // chrome) — needs the user-gesture context of this click. Never in
      // vplay.gg iframe mode.
      if (isTouch && vplayRef.current?.mode !== 'vplay') {
        goImmersive()
      }
      setScreen('game')
      // First-run tap-through tour: REMOVED. The in-world First Night guide
      // (walk to your car, hold W, drift…) teaches by doing — nobody reads
      // five spotlight cards before their first drive.
    } catch (err) {
      pushToast(`Could not start: ${err instanceof Error ? err.message : String(err)}`, 'warn')
      throw err
    }
  }, [ensureEngine, pushToast, isTouch, skipOnboard])

  // Phones: rotating to landscape while playing should also hide the browser
  // chrome (URL bar). iOS Safari silently ignores it — the CSS-rotated root
  // covers portrait there — so this is a no-op, never an error.
  useEffect(() => {
    if (!isTouch || screen !== 'game') return
    const goFullscreen = () => {
      if (vplayRef.current?.mode === 'vplay') return
      if (window.innerWidth <= window.innerHeight) goImmersive()
    }
    window.addEventListener('orientationchange', goFullscreen)
    window.addEventListener('resize', goFullscreen)
    return () => {
      window.removeEventListener('orientationchange', goFullscreen)
      window.removeEventListener('resize', goFullscreen)
    }
  }, [isTouch, screen, goImmersive])

  enterGameRef.current = enterGame

  // Keep the engine in sync with UI state: while the tap-through onboarding
  // tour is up, the engine's FIRST NIGHT tutorial stays hidden and frozen —
  // one guide at a time. uiTouch drives toast wording (touch vs desktop).
  useEffect(() => {
    engineRef.current?.setOnboardingActive(onboardStep !== null)
  }, [onboardStep])
  useEffect(() => {
    engineRef.current?.setUiTouch(isTouch)
  }, [isTouch])

  // Dev-only test hooks (?autostart / ?theme / ?hud=0) — never active in the
  // shipped build. The engine handle is likewise dev-only.
  useEffect(() => {
    if (!assetsReady || !import.meta.env.DEV) return
    const params = new URLSearchParams(window.location.search)
    const th = params.get('theme')
    if (th && THEMES.some((t) => t.id === th)) {
      saveRef.current.theme = th
      commit()
      engineRef.current?.applyLoadout()
    }
    if (params.get('hud') === '0') document.body.classList.add('nh-cinema')
    if (params.has('unlock')) {
      // DEV-ONLY test hook: ?unlock=all grants every car, environment and max
      // level so testers skip the progression. Never active in shipped builds.
      const s = saveRef.current
      s.owned = [...new Set([...s.owned, ...SKINS.map((k) => k.id), ...THEMES.map((t) => t.id), 'aurora'])]
      s.level = Math.max(s.level, 10)
      s.cash = Math.max(s.cash, 99999)
      commit()
      engineRef.current?.applyLoadout()
    }
    if (params.has('autostart')) {
      enterGame()
      if (params.get('at') === 'beach') {
        engineRef.current?.debugTeleport(8, 226, Math.PI)
      }
      // The engine is created asynchronously after assets load — poll until
      // it exists instead of capturing a null ref here.
      const t = window.setInterval(() => {
        if (engineRef.current) {
          ;(window as unknown as { __nh?: unknown }).__nh = engineRef.current
          window.clearInterval(t)
        }
      }, 250)
    }
  }, [assetsReady, enterGame, commit])

  // Live QA hook: ?debug=1 exposes the engine as window.__nh on ANY build, so
  // the test rig can probe state and place objects on the live site. (Saves
  // are local-only, so this grants nothing a player couldn't already edit.)
  useEffect(() => {
    if (!new URLSearchParams(window.location.search).has('debug')) return
    const t = window.setInterval(() => {
      if (engineRef.current) {
        ;(window as unknown as { __nh?: unknown }).__nh = engineRef.current
        window.clearInterval(t)
      }
    }, 250)
    return () => window.clearInterval(t)
  }, [])

  // Engine handle for live debugging — development builds only
  useEffect(() => {
    if (import.meta.env.DEV && engineRef.current) {
      (window as unknown as { __nh?: unknown }).__nh = engineRef.current
    }
  }, [screen])

  // City map: size the canvas to its box on open, then keep repainting it
  // live (~12fps) — on touch the game keeps running behind the panel, so the
  // player dot, route and patrols must move in real time like CoD's big map.
  const tacMapRef = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    if (overlay !== 'map') return
    const canvas = tacMapRef.current
    const engine = engineRef.current
    if (!canvas || !engine) return
    const rect = canvas.getBoundingClientRect()
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const px = Math.max(Math.round(Math.min(rect.width, rect.height) * dpr), 320)
    canvas.width = px
    canvas.height = px
    let raf = 0
    let last = 0
    const tick = (t: number) => {
      if (t - last > 80) {
        last = t
        engine.drawTacMap(canvas)
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [overlay])

  // Pause only for modal overlays during gameplay — menus keep the city alive.
  // Exceptions: the tactical map on touch (non-modal side panel — navigate
  // while driving) and the settings screen (non-modal: brightness and quality
  // changes preview live over the running game, BayDay-style).
  useEffect(() => {
    engineRef.current?.setPaused(screen === 'game' && (overlay !== null && !(isTouch && overlay === 'map') && overlay !== 'settings'))
    // Never leave a held touch button "stuck" when a menu opens over the game
    if (overlay !== null) engineRef.current?.touchReset()
    // Any menu opening exits photo mode cleanly
    if (overlay !== null && photoMode) {
      engineRef.current?.setPhotoMode(false)
      setPhotoMode(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [overlay, screen, isTouch])

  // Escape opens/closes pause (or dismisses the tactical map first)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (screenRef.current !== 'game') return
      setOverlay((o) => (o === 'map' || o === 'settings' || o === 'phone' || o === 'syndicate' ? null : o === null ? 'pause' : o === 'pause' ? null : o))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // L toggles the .io Syndicate Bot Leaderboard & Vault Heist board (desktop)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'l' && e.key !== 'L') return
      if (screenRef.current !== 'game') return
      setOverlay((o) => (o === null ? 'syndicate' : o === 'syndicate' ? null : o))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // M toggles the PUBG-style tactical map (desktop)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'm' && e.key !== 'M') return
      if (screenRef.current !== 'game') return
      setOverlay((o) => (o === null ? 'map' : o === 'map' ? null : o))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // O opens the phone (GTA-style: jobs, car delivery, contacts)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'o' && e.key !== 'O') return
      if (screenRef.current !== 'game') return
      setOverlay((o) => {
        if (o === null) { setPhoneApp(null); return 'phone' }
        return o === 'phone' ? null : o
      })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  // Closing the phone always lands back on the home screen next time
  useEffect(() => {
    if (overlay !== 'phone') setPhoneApp(null)
  }, [overlay])

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      destroyGameUi()
      engineRef.current?.dispose()
      engineRef.current = null
    }
  }, [])

  const quitToMenu = () => {
    engineRef.current?.cancelMission()
    engineRef.current?.setPhotoMode(false)
    setPhotoMode(false)
    engineRef.current?.setAttract(true)
    setOverlay(null)
    setScreen('menu')
  }

  // Photo mode: freeze the world, orbit, filter, save a still
  const togglePhoto = () => {
    if (screen !== 'game') return
    setPhotoMode((m) => {
      engineRef.current?.setPhotoMode(!m)
      return !m
    })
  }

  const savePhoto = () => {
    const url = engineRef.current?.capturePhoto()
    if (!url) {
      pushToast('Could not capture photo', 'warn')
      return
    }
    const a = document.createElement('a')
    a.href = url
    a.download = `neon-harbor-${Date.now()}.png`
    a.click()
    pushToast('📸 Photo saved to your downloads!', 'good')
  }

  const toggleMute = () => {
    const s = saveRef.current
    s.muted = !s.muted
    engineRef.current?.setMuted(s.muted)
    commit()
  }

  // PC-5: auto day/night cycle — rotate through owned themes on a timer
  const toggleCycle = () => {
    const s = saveRef.current
    s.autoCycle = !s.autoCycle
    commit()
    setSave({ ...s })
    pushToast(s.autoCycle ? 'Environment cycle ON — the city shifts over time' : 'Environment cycle OFF', 'info')
  }

  // MOB-1: switch between virtual joystick and classic touch buttons
  const toggleControls = () => {
    const s = saveRef.current
    s.controls = s.controls === 'joystick' ? 'buttons' : 'joystick'
    commit()
    setSave({ ...s })
    engineRef.current?.touchAnalog(null, null)
    engineRef.current?.touchReset()
    pushToast(s.controls === 'joystick' ? 'Joystick controls — push forward to drive' : 'Button controls', 'info')
  }

  // Settings screen (BayDay parity) — one mutation point: persists, mirrors to
  // state, and live-applies whatever the engine can change on the fly.
  const [settingsTab, setSettingsTab] = useState<'graphics' | 'audio' | 'controls'>('graphics')
  const updateSettings = (patch: Partial<SaveData['settings']>) => {
    const s = saveRef.current
    s.settings = { ...s.settings, ...patch }
    commit()
    setSave({ ...s })
    const eng = engineRef.current
    if (!eng) return
    if (patch.quality !== undefined) {
      eng.setQualityPreset(patch.quality)
      if (patch.quality === 'auto') eng.setAutoQualityEnabled(true)
    }
    if (patch.brightness !== undefined) eng.setBrightness(patch.brightness)
    if (patch.camShake !== undefined) eng.camShakeEnabled = patch.camShake
    if (patch.masterVol !== undefined || patch.musicVol !== undefined || patch.sfxVol !== undefined) {
      eng.setVolumes({ master: s.settings.masterVol, music: s.settings.musicVol, sfx: s.settings.sfxVol })
    }
  }

  useEffect(() => {
    if (screen !== 'game' || !save.autoCycle) return
    const id = window.setInterval(() => {
      const s = saveRef.current
      const ownedThemes = THEMES.filter((t) => s.owned.includes(t.id))
      if (ownedThemes.length < 2) return
      const idx = Math.max(0, ownedThemes.findIndex((t) => t.id === s.theme))
      const next = ownedThemes[(idx + 1) % ownedThemes.length]
      s.theme = next.id
      commit()
      engineRef.current?.applyLoadout()
      pushToast(`Environment shifting — ${next.name}`, 'info')
    }, 80000)
    return () => window.clearInterval(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen, save.autoCycle])

  // PC-6: save export / import — players can carry progress between devices
  const exportSave = () => {
    const blob = new Blob([JSON.stringify(saveRef.current, null, 2)], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = 'neon-harbor-save.json'
    a.click()
    URL.revokeObjectURL(a.href)
    pushToast('Save file downloaded — keep it safe!', 'good')
  }

  const importSaveFile = (file: File) => {
    const reader = new FileReader()
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as Partial<SaveData>
        if (typeof parsed.cash !== 'number' || typeof parsed.level !== 'number') throw new Error('not a save')
        const fresh = defaultSave()
        const merged: SaveData = {
          ...fresh,
          ...parsed,
          stats: { ...fresh.stats, ...(parsed.stats ?? {}) },
          shards: Array.isArray(parsed.shards) ? parsed.shards : [],
          owned: Array.isArray(parsed.owned) && parsed.owned.length > 0 ? parsed.owned : fresh.owned,
          achievements: Array.isArray(parsed.achievements) ? parsed.achievements : [],
          districts: Array.isArray(parsed.districts) ? parsed.districts : [],
        }
        saveRef.current = merged
        persistSave(merged)
        setSave({ ...merged })
        engineRef.current?.applyLoadout()
        pushToast('Save imported — welcome back to the harbor!', 'good')
      } catch {
        pushToast('That file is not a valid NIGHTHAWK save', 'warn')
      }
    }
    reader.readAsText(file)
  }
  const fileRef = useRef<HTMLInputElement>(null)

  /** Fast travel to any district (all open). Closes whatever panel asked. */
  const goDistrict = (id: string) => {
    if (engineRef.current?.travelToDistrict(id)) setOverlay(null)
  }
  /** Take on the next challenge of the crew that runs a district. */
  const challengeCrew = (id: string) => {
    if (engineRef.current?.startCrewChallenge(id)) setOverlay(null)
  }

  // ---- BayDay-style map navigation: tap the city map (or a POI chip) to set
  // the pink route; tick state re-renders the CLEAR ROUTE chip. ----
  const [, setMapDestTick] = useState(0)
  const setDestFromMap = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const engine = engineRef.current
    const canvas = tacMapRef.current
    if (!engine || !canvas) return
    const rect = canvas.getBoundingClientRect()
    const px = (e.clientX - rect.left) * (canvas.width / rect.width)
    const py = (e.clientY - rect.top) * (canvas.height / rect.height)
    engine.setDestinationAtMapPixel(px, py, canvas.width)
    setMapDestTick((t) => t + 1)
    pushToast(engine.getDestination() ? 'Route set — follow the pink line' : 'Route cleared', 'info')
  }
  const goPoi = (poi: { x: number; z: number; label: string }) => {
    engineRef.current?.setDestination({ x: poi.x, z: poi.z })
    setMapDestTick((t) => t + 1)
    pushToast(`Route set — ${poi.label}`, 'info')
  }
  const clearDest = () => {
    engineRef.current?.setDestination(null)
    setMapDestTick((t) => t + 1)
    pushToast('Route cleared', 'info')
  }

  const buyItem = (id: string, price: number, premium: boolean, minLevel: number) => {
    const engine = engineRef.current
    const s = saveRef.current
    if (premium && !isOwned(id)) {
      engine?.playDenied()
      pushToast(vplay?.mode === 'vplay' ? 'Unlock this with VCoins on vplay.gg' : 'Unlock this on vplay.gg', 'warn')
      return
    }
    if (s.owned.includes(id)) return
    if (s.level < minLevel) {
      engine?.playDenied()
      pushToast(`Requires level ${minLevel}`, 'warn')
      return
    }
    if (s.cash + s.bank < price) {
      engine?.playDenied()
      pushToast('Not enough money — take on more jobs!', 'warn')
      return
    }
    const fromCash = Math.min(s.cash, price)
    s.cash -= fromCash
    s.bank -= price - fromCash
    s.owned.push(id)
    engine?.playBuy()
    engine?.unlockAchievement(SKINS.some((k) => k.id === id) ? 'buy-skin' : 'buy-theme')
    commit()
    pushToast('Purchased — equipped!', 'good')
    equipItem(id)
  }

  // Performance upgrades: cash-only, levels persist in the save. The engine
  // reads save.upgrades every frame, so buying takes effect immediately.
  const buyUpgrade = (id: UpgradeId) => {
    const engine = engineRef.current
    const s = saveRef.current
    const def = UPGRADES.find((u) => u.id === id)
    if (!def) return
    const lv = s.upgrades[id] ?? 0
    if (lv >= def.max) return
    const price = def.prices[lv]
    if (s.cash + s.bank < price) {
      engine?.playDenied()
      pushToast('Not enough money — take on more jobs!', 'warn')
      return
    }
    const fromCash = Math.min(s.cash, price)
    s.cash -= fromCash
    s.bank -= price - fromCash
    s.upgrades[id] = lv + 1
    engine?.playBuy()
    commit()
    pushToast(`${def.icon} ${def.name} Lv${lv + 1} installed!`, 'good')
  }

  // Melee weapons (weapon wheel): engine owns the purchase (cash-then-bank,
  // equips on buy, toasts); we just reflect success/failure.
  const buyWeaponApp = (id: string) => {
    const engine = engineRef.current
    if (!engine) return
    if (engine.buyWeapon(id)) {
      engine.playBuy()
    } else {
      engine.playDenied()
      pushToast('Not enough money — take on more jobs!', 'warn')
    }
  }

  // Bank teller: manual deposit/withdraw — the auto-bank above $500 stays,
  // but the player can move any amount deliberately, like BayDay's ATM.
  const bankMove = (dir: 'in' | 'out', amount: number) => {
    const s = saveRef.current
    const moved = dir === 'in' ? Math.min(amount, s.cash) : Math.min(amount, s.bank)
    if (moved <= 0) {
      pushToast(dir === 'in' ? 'No cash on you to deposit' : 'The account is empty', 'warn')
      return
    }
    if (dir === 'in') { s.cash -= moved; s.bank += moved } else { s.bank -= moved; s.cash += moved }
    engineRef.current?.playBuy()
    commit()
    pushToast(dir === 'in' ? `🏦 Deposited $${moved.toLocaleString()} — safe from fines` : `💵 Withdrew $${moved.toLocaleString()} — carry it careful`, 'good')
  }

  // VCoin quick-buy: vplay.gg shows its own confirm sheet and owns the ledger.
  const buyVc = async (id: string, vcId: string) => {
    const engine = engineRef.current
    if (isOwned(id) || vplay?.mode !== 'vplay') return
    const result: PurchaseResult = await VPlay.purchase(vcId)
    if (result.status === 'purchased') {
      setEntitlements(result.entitlements)
      entitlementsRef.current = result.entitlements
      setVcBalance(result.vcoins)
      engine?.playBuy()
      engine?.unlockAchievement(SKINS.some((k) => k.id === id) ? 'buy-skin' : 'buy-theme')
      commit()
      saveCloudThrottled(true)
      const isEquipable = SKINS.some((k) => k.id === id) || THEMES.some((t) => t.id === id)
      pushToast(isEquipable ? 'Owned — equipped!' : 'HARBOR PASS unlocked!', 'good')
      if (isEquipable) equipItem(id) // the pass itself is not a skin/theme — never equip it
    } else if (result.status === 'needs_signin') {
      pushToast('Sign in on vplay.gg to buy with VCoins', 'info')
    } else if (result.status === 'insufficient') {
      pushToast('Not enough VCoins — top up on vplay.gg', 'warn')
    } else if (result.status === 'cancelled') {
      /* player closed the sheet — nothing happened */
    } else {
      pushToast('Purchase unavailable right now — try again soon', 'warn')
    }
  }

  /** Effective ownership: local (free/cash) OR vplay.gg entitlement OR Harbor Pass. */
  const isOwned = (id: string): boolean => {
    if (save.owned.includes(id)) return true
    const ents = entitlementsRef.current
    if (id === HARBOR_PASS_ID) return ents.includes(HARBOR_PASS_ID)
    const item = SKINS.find((k) => k.id === id) ?? THEMES.find((t) => t.id === id)
    if (!item?.vcId) return false
    return ents.includes(item.vcId) || (item.premium && ents.includes(HARBOR_PASS_ID))
  }

  /** Harbor Pass live price from vplay.gg (display only). */
  const passPrice = vplay?.items.find((i) => i.id === HARBOR_PASS_ID)?.priceVc

  /** VCoin price for a shop item, as advertised by vplay.gg. */
  const vcPriceOf = (item: { vcId?: string }): number | null => {
    if (!item.vcId || vplay?.mode !== 'vplay') return null
    return vplay.items.find((i) => i.id === item.vcId)?.priceVc ?? null
  }

  const equipItem = (id: string) => {
    const s = saveRef.current
    if (SKINS.some((k) => k.id === id)) s.skin = id
    else s.theme = id
    commit()
    engineRef.current?.applyLoadout()
  }

  const owned = (id: string) => isOwned(id)

  // Aurora Prime: earned prestige paint — all achievements + level 10
  useEffect(() => {
    const s = saveRef.current
    if (s.achievements.length >= ACHIEVEMENTS.length && s.level >= 10 && !s.owned.includes('aurora')) {
      s.owned.push('aurora')
      commit()
      pushToast('🏆 AURORA PRIME earned — the harbor bows to you!', 'good')
      engineRef.current?.applyLoadout()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [save.achievements.length, save.level])

  const resetProgress = () => {
    if (!confirmReset) {
      setConfirmReset(true)
      return
    }
    const fresh = defaultSave()
    fresh.muted = saveRef.current.muted
    saveRef.current = fresh
    persistSave(fresh)
    setSave({ ...fresh })
    engineRef.current?.applyLoadout()
    setConfirmReset(false)
    pushToast('Progress reset', 'info')
  }

  return (
    <div
      className="fixed inset-0 overflow-hidden bg-black font-game select-none"
      style={
        isTouch && isPortrait
          ? {
              // Present the game in landscape even while the phone is held
              // upright — the player never has to do anything.
              inset: 'auto',
              top: 0,
              left: 0,
              width: viewSize.h,
              height: viewSize.w,
              transform: 'rotate(90deg) translateY(-100%)',
              transformOrigin: 'left top',
            }
          : undefined
      }
    >
      {/* 3D canvas (live behind every screen) — photo filters tint only in photo mode */}
      <canvas
        ref={canvasRef}
        className="absolute inset-0 w-full h-full block"
        style={{ filter: photoMode ? PHOTO_FILTERS[photoFilter].css : undefined }}
      />

      {/* minimap canvas — always mounted, engine needs it before entering.
          TAP IT to expand the big AMap-style city map (CoD Mobile pattern:
          the minimap itself is the button — no hunting for a tiny icon). */}
      <canvas
        ref={minimapRef}
        width={180}
        height={180}
        onPointerDown={() => {
          if (screen === 'game') setOverlay((o) => (o === 'map' ? null : 'map'))
        }}
        className={`nh-minimap absolute z-20 rounded-lg border border-cyan-500/30 shadow-[0_0_20px_rgba(34,211,238,0.25)] cursor-pointer ${isTouch ? 'top-2 right-2 w-24 h-24 opacity-85' : 'top-4 right-4'} ${screen === 'game' && hud ? '' : 'hidden'}`}
      />

      {/* Harbor Rides dash GPS — small phone-style canvas the engine draws only
          in the in-car (cockpit) camera; hidden anywhere else. */}
      <canvas
        ref={gpsRef}
        width={168}
        height={112}
        className={`nh-gps absolute z-30 rounded-lg border border-cyan-400/40 shadow-[0_0_18px_rgba(53,240,255,0.2)] ${isTouch ? 'gps-touch' : 'gps-desk'} ${screen === 'game' && hud?.camMode === 2 && hud.mission ? '' : 'hidden'}`}
      />

      {/* ================= OPENING SPLASH (logos, tap to skip) ================= */}
      {splashStep < 2 && (
        <button
          onClick={() => setSplashStep(2)}
          className="absolute inset-0 z-[60] flex flex-col items-center justify-center bg-[#05060f] cursor-pointer overflow-hidden"
          aria-label="Skip intro"
        >
          {splashStep === 0 && (
            <div className="menu-in flex flex-col items-center px-6">
              <img
                src="logos/varygaming.png"
                alt="Vary Gaming"
                className="nh-splash-logo w-[78vw] max-w-xl md:max-w-2xl drop-shadow-[0_0_28px_rgba(34,211,238,0.35)]"
                draggable={false}
              />
              <div className="nh-splash-kicker text-slate-500 tracking-[0.55em] text-xs md:text-sm mt-6 animate-pulse">PRESENTS</div>
            </div>
          )}
          {splashStep === 1 && (
            <div className="menu-in flex flex-col items-center px-6">
              <img
                src="logos/vplaygg.svg"
                alt="vplay.gg"
                className="nh-splash-logo w-[70vw] max-w-lg md:max-w-xl drop-shadow-[0_0_28px_rgba(59,130,246,0.4)]"
                draggable={false}
              />
              <div className="nh-splash-sub text-slate-400 tracking-[0.55em] text-xs md:text-sm mt-6 animate-pulse">E X C L U S I V E</div>
            </div>
          )}
          <div className="absolute bottom-8 text-slate-600 text-[11px] tracking-[0.3em]">TAP TO SKIP</div>
        </button>
      )}

      {/* ================= BOOT ================= */}
      {screen === 'boot' && (
        <div className="absolute inset-0 z-40 flex flex-col items-center justify-center bg-gradient-to-b from-[#05060f]/85 via-[#0a0d1f]/70 to-[#05060f]/85">
          <h1 className="nh-title text-6xl md:text-8xl font-black text-white neon-cyan tracking-wider">{GAME_TITLE}</h1>
          <div className="text-fuchsia-500 tracking-[0.4em] mt-2 text-sm md:text-base">FIRST LIGHT</div>
          <img src="logos/vplaygg.svg" alt="vplay.gg exclusive" className="h-7 md:h-8 mt-4 opacity-95" draggable={false} />
          <p className="nh-boot-desc text-slate-300 mt-6 max-w-md text-center px-4 text-sm leading-relaxed">
            {isTouch
              ? 'An open-world neon port city. Run jobs, race, steal cars, fly the helicopter — outrun the Patrol and build your legend.'
              : 'An open-world neon port city. Run courier jobs, race the harbor, steal cars, fly the helicopter, outrun the Patrol — and build your legend.'}
          </p>
          <div className="mt-2 max-w-md px-4 text-center text-[10px] tracking-wider text-slate-500">
            {isTouch
              ? '🕹️ Left stick to drive · on-screen buttons for everything — 📱 phone · 🏠 homes · ⇄ weapons · F steals cars'
              : 'WASD drive · SHIFT nitro · SPACE handbrake · F on foot · TAB weapon wheel · O phone · Y radio · U home'}
          </div>
          {assetsReady ? (
            <>
              <button
                onClick={() => {
                  enterGame()
                  if (save.tutorialDone && startDistrict !== 'downtown') {
                    window.setTimeout(() => engineRef.current?.travelToDistrict(startDistrict), 700)
                  }
                }}
                className="nh-boot-btn mt-10 px-12 py-4 bg-cyan-500/20 border border-cyan-400 text-cyan-300 text-xl tracking-[0.3em] rounded hover:bg-cyan-400/30 hover:shadow-[0_0_30px_rgba(34,211,238,0.5)] transition-all btn-attend"
              >
                ENTER THE HARBOR
              </button>
              {save.tutorialDone && (
                <div className="nh-district-pick mt-4 flex flex-wrap items-center justify-center gap-1.5 px-3 max-w-xl">
                  <span className="text-[10px] tracking-[0.25em] text-slate-400 mr-1">START IN</span>
                  {DISTRICTS.map((d) => (
                    <button
                      key={d.id}
                      onClick={() => setStartDistrict(d.id)}
                      aria-pressed={startDistrict === d.id}
                      className={`px-2.5 py-1 rounded-full border text-[11px] font-bold transition-colors ${startDistrict === d.id ? 'border-cyan-300 bg-cyan-400/25 text-cyan-100' : 'border-slate-600 bg-slate-900/60 text-slate-300 hover:border-cyan-500/60'}`}
                    >
                      {d.name}
                    </button>
                  ))}
                </div>
              )}
            </>
          ) : (
            <div className="mt-10 w-72">
              <div className="text-cyan-300/80 text-xs tracking-[0.3em] mb-2 text-center">
                LOADING CITY MODELS — {loadPct}%
              </div>
              <div className="h-2 bg-cyan-950 border border-cyan-800 rounded overflow-hidden">
                <div
                  className="h-full bg-cyan-400 transition-all duration-200"
                  style={{ width: `${loadPct}%` }}
                />
              </div>
            </div>
          )}
          {/* One compact status row (fits a 640x320 phone): daily best, districts
              taken, Night Shift progress. The longer Night Shift line below is
              hidden on short screens (.nh-boot-long in index.css). */}
          {save.tutorialDone && (
            <div className="nh-boot-status mt-3 flex flex-wrap items-center justify-center gap-1.5 px-3 text-[11px] font-bold">
              <span className="px-2 py-0.5 rounded-full border border-amber-400/50 text-amber-200 bg-amber-500/10">
                ⭐ Daily {save.daily.day === dailyKey() && save.daily.best > 0 ? `$${save.daily.best.toLocaleString()}` : 'not run'}
              </span>
              <span className="px-2 py-0.5 rounded-full border border-fuchsia-400/50 text-fuchsia-200 bg-fuchsia-500/10">
                ⚔️ Districts {districtsOwned(save.crews)}/{CREWS.length}
              </span>
              {save.shift.goals.length > 0 && (
                <span className="px-2 py-0.5 rounded-full border border-indigo-400/50 text-indigo-200 bg-indigo-500/10">
                  🌙 Shift {save.shift.goals.filter((g) => g.done).length}/{save.shift.goals.length}
                </span>
              )}
            </div>
          )}
          {/* Night Shift on the FIRST screen too: a returning player sees
              tonight's goal (and how close they are) before they even drive. */}
          {save.tutorialDone && save.shift.goals.length > 0 && (
            <div className="nh-boot-long mt-3 text-xs text-indigo-300 tracking-wide text-center px-3 max-w-sm">
              🌙 Night Shift {save.shift.goals.filter((g) => g.done).length}/{save.shift.goals.length} done
              {save.shift.goals.find((g) => !g.done) && <> — next: {save.shift.goals.find((g) => !g.done)!.label}</>}
            </div>
          )}
          {/* Carried-over damage is said out loud on the FIRST screen every
              visit — a returning player never drives a dented car blind. */}
          {save.damage > 0 && (
            <div className="mt-4 px-4 py-2 rounded-lg border border-amber-400/50 bg-amber-500/10 text-amber-200 text-xs tracking-wide text-center max-w-sm">
              🔧 Your car needs a repair — body at {Math.round(save.damage)}%. Fix it in the GARAGE SHOP.
            </div>
          )}
          <p className="text-slate-500 text-xs mt-8">Headphones recommended — sound starts on entry</p>
        </div>
      )}

      {/* ================= MAIN MENU ================= */}
      {screen === 'menu' && (
        <div className="absolute inset-0 z-40 flex flex-col items-center justify-center bg-black/55 backdrop-blur-[2px]">
          <h1 className="nh-menu-title text-5xl md:text-7xl font-black text-white neon-cyan tracking-wider">{GAME_TITLE}</h1>
          <img src="logos/vplaygg.svg" alt="vplay.gg exclusive" className="nh-menu-tag h-5 mt-3 opacity-90" draggable={false} />
          <div className={`nh-menu-gap flex menu-in ${isTouch ? 'flex-col w-64 items-stretch gap-2 mt-6' : 'gap-3 mt-10'}`}>
            <button onClick={enterGame} className="menu-btn menu-btn-primary btn-attend">DRIVE</button>
            <button onClick={() => setOverlay('shop')} className="menu-btn">GARAGE SHOP</button>
            <button onClick={() => setOverlay('help')} className="menu-btn">HOW TO PLAY</button>
          </div>
          <div className={`nh-menu-gap flex menu-in ${isTouch ? 'flex-col w-64 items-stretch gap-2 mt-3' : 'gap-3 mt-3'}`}>
            <button onClick={() => { setProgressTab('trophies'); setOverlay('progress') }} className="menu-btn menu-btn-ghost">🏆 TROPHIES</button>
            <button onClick={() => { setProgressTab('districts'); setOverlay('progress') }} className="menu-btn menu-btn-ghost">🗺️ DISTRICTS</button>
            <button onClick={() => setOverlay('shop')} className="menu-btn menu-btn-ghost border-amber-400/60 text-amber-300 btn-attend-amber">🔓 HARBOR PASS</button>
          </div>
          <div className={`nh-menu-stats ${isTouch ? 'mt-6 text-xs flex flex-wrap justify-center gap-x-4 gap-y-1 px-3' : 'mt-10 text-sm flex gap-8'} text-slate-300`}>
            <span>Cash <b className="text-emerald-400">${save.cash}</b></span>
            <span>Level <b className="text-cyan-400">{save.level}</b></span>
            <span>Shards <b className="text-cyan-400">{Math.min(save.shards.length, 24)}/24</b></span>
            <span>Deliveries <b className="text-cyan-400">{save.stats.deliveries}</b></span>
            <span>Races <b className="text-cyan-400">{save.stats.races}</b></span>
            <span>Cred <b className="text-amber-300">{save.stats.cred.toLocaleString()}</b></span>
          </div>
          {/* Night Shift: a returning player sees tonight's goals before driving */}
          {save.tutorialDone && save.shift.goals.length > 0 && (
            <div className="menu-in mt-2 text-xs text-indigo-300 tracking-wide text-center px-3">
              🌙 Night Shift {save.shift.goals.filter((g) => g.done).length}/{save.shift.goals.length} done
              {save.shift.goals.find((g) => !g.done) && <> — next: {save.shift.goals.find((g) => !g.done)!.label}</>}
            </div>
          )}
          {/* Carried-over body damage is a feature — but never a mystery.
              Say it once, here on the title screen, before they drive. */}
          {save.damage > 0 && (
            <div className="menu-in mt-3 px-4 py-2 rounded-lg border border-amber-400/50 bg-amber-500/10 text-amber-200 text-xs tracking-wide text-center">
              🔧 Your car needs a repair — body at {Math.round(save.damage)}%. Fix it in the GARAGE SHOP.
            </div>
          )}
          <button onClick={toggleMute} className="nh-menu-gap mt-6 text-slate-500 text-xs underline hover:text-slate-300">
            {save.muted ? 'Unmute sound' : 'Mute sound'}
          </button>
          <button onClick={resetProgress} className="mt-2 text-slate-600 text-xs underline hover:text-red-400">
            {confirmReset ? 'Click again to CONFIRM reset (cannot be undone)' : 'Reset progress'}
          </button>
        </div>
      )}

      {/* ================= HUD ================= */}
      {screen === 'game' && hud && !photoMode && (
        <>
          {/* top-left: cash / level — one slim chip on mobile, full panel on desktop */}
          <div className={`absolute top-4 left-4 z-20 ${isTouch ? 'flex items-center gap-1.5' : 'space-y-2'}`}>
            <div className={`hud-panel font-bold text-emerald-400 ${isTouch ? 'text-sm px-2.5 py-1.5' : 'text-2xl'}`}>${hud.cash.toLocaleString()}</div>
            {(hud.bank > 0 || !isTouch) && (
              <div
                className={`hud-panel font-bold text-sky-300 ${isTouch ? 'text-[11px] px-2 py-1.5' : 'text-sm px-3 py-1'}`}
                title="Garage bank — surplus auto-deposits when you visit the garage"
              >
                🏦 ${hud.bank.toLocaleString()}
              </div>
            )}
            {hud.chainMult > 1 && (
              <div className="hud-panel border-fuchsia-400/60 text-fuchsia-300 text-xs font-black tracking-widest animate-pulse">
                STREET CRED ×{hud.chainMult.toFixed(2)}
              </div>
            )}
            {isTouch ? (
              <div className="hud-panel text-[11px] text-slate-300 px-2.5 py-1.5">
                LVL <b className="text-cyan-300">{hud.level}</b>
                <span className="mx-1 text-slate-600">|</span>◆ <b className="text-cyan-300">{Math.min(hud.shards, hud.totalShards)}/{hud.totalShards}</b>
              </div>
            ) : (
              <div className="hud-panel">
                <div className="flex justify-between text-[11px] text-slate-300">
                  <span>LVL {hud.level}</span>
                  <span>{hud.xp}/{hud.xpNext} XP</span>
                </div>
                <div className="w-44 h-2 bg-slate-800 rounded mt-1">
                  <div className="h-full bg-cyan-400 rounded" style={{ width: `${Math.min((hud.xp / hud.xpNext) * 100, 100)}%` }} />
                </div>
              </div>
            )}
          </div>

          {/* top-center notification stack — DESKTOP ONLY. On mobile nothing
              may sit in front of the car: every gameplay-time text lives in
              the right-side notification column under the minimap instead. */}
          {!isTouch && (
          <div className="absolute left-1/2 -translate-x-1/2 z-20 flex flex-col items-center gap-1.5 w-full px-3 pointer-events-none top-4">
            {hud.mission ? (
              <div className="hud-panel border-yellow-400/40 w-56 max-w-[62vw] sm:w-[26rem] sm:max-w-[80vw]">
                <div className="flex justify-between items-center">
                  <span className="text-yellow-300 font-bold text-sm">{hud.mission.name}</span>
                  {hud.mission.timer >= 0 ? (
                    <span className={`font-mono text-lg font-bold ${hud.mission.timer < 10 ? 'text-red-400 animate-pulse' : hud.mission.timer < 30 ? 'text-amber-300' : 'text-white'}`}>
                      {Math.max(0, hud.mission.timer).toFixed(1)}s
                    </span>
                  ) : (
                    <span className="font-mono text-lg font-bold text-red-400 animate-pulse">EVADE</span>
                  )}
                </div>
                <div className="flex justify-between text-[11px] text-slate-300 mt-1">
                  <span>{hud.mission.stage === 'pickup' ? 'Reach the pickup beacon' : hud.mission.stage}</span>
                  {hud.mission.timer >= 0 && <span>{Math.round(hud.mission.dist)}m</span>}
                </div>
                {/* live risk–reward: the payout explains itself as you drive */}
                <div className="text-[11px] mt-1 font-bold text-emerald-300">
                  PAYOUT ~${hud.mission.payoutEst.toLocaleString()}
                  {hud.mission.heatMult > 1 && <span className="text-red-300"> · HEAT ×{hud.mission.heatMult}</span>}
                  {hud.mission.credPct > 0 && <span className="text-amber-300"> · CRED +{hud.mission.credPct}%</span>}
                </div>
              </div>
            ) : hud.rival ? (
              /* crew boss rolled up beside you — street duel offer */
              <div className="hud-panel w-56 max-w-[62vw] sm:w-[22rem] sm:max-w-[80vw]" style={{ borderColor: `${hud.rival.color}66` }}>
                <div className="flex justify-between items-center">
                  <span className="font-bold text-sm" style={{ color: hud.rival.color }}>🏁 {hud.rival.name}</span>
                  <span className="text-[11px] text-slate-300">press <span className="key-cap">E</span> to race</span>
                </div>
                <div className="text-[10px] text-slate-400 mt-0.5">{hud.rival.crew}{hud.rival.beaten ? ' · beaten before — rematch' : ' · unbeaten boss'} · 6-gate duel</div>
              </div>
            ) : hud.marker ? (
              /* contract beacon accept card — drive in, read the terms, press E */
              <div className={`hud-panel ${JOB_BORDER_CLS[hud.marker.kind] ?? 'border-cyan-400/40'} w-56 max-w-[62vw] sm:w-[22rem] sm:max-w-[80vw]`}>
                <div className="flex justify-between items-center">
                  <span className={`font-bold text-sm ${JOB_TEXT_CLS[hud.marker.kind] ?? 'text-cyan-300'}`}>{JOB_LABEL[hud.marker.kind] ?? hud.marker.kind}</span>
                  <span className="text-[11px] text-slate-300">press <span className="key-cap">E</span> to accept</span>
                </div>
                {hud.marker.mods.length > 0 && (
                  <div className="flex flex-wrap gap-1 mt-1">
                    {hud.marker.mods.map((chip) => (
                      <span key={chip} className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-white/10 border border-white/20 text-slate-100">{chip}</span>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="hud-panel text-center text-[13px] text-slate-300">
                <>Free roam — drive into a <span className="text-cyan-300">colored beacon</span> for a job, or visit the <span className="text-cyan-300">garage</span> for the full board</>
              </div>
            )}
            {/* CREW WAR guidance — always points at the nearest unbeaten turf */}
            {hud.crewNext && !hud.mission && (
              <div className="hud-panel text-center text-[12px] mt-1.5 border-amber-400/50">
                <span className="text-amber-300 font-bold">⚔ {hud.crewNext.crew} hold this city</span>
                <span className="text-slate-300"> — challenge {hud.crewNext.step + 1}/5 · </span>
                <span className="text-white font-bold">{hud.crewNext.dist >= 1000 ? (hud.crewNext.dist / 1000).toFixed(1) + ' km' : hud.crewNext.dist + ' m'}</span>
                <span className="text-slate-400"> · follow the ⚔️ on the map</span>
              </div>
            )}

            {/* FIRST NIGHT objective — compact notification pill; ✕ dismisses for this run */}
            {hud.tutorial && !tutorialHidden && (
              <div key={hud.tutorial.step} className="tutorial-dim">
                <div className="hud-panel border-cyan-400/70 shadow-[0_0_28px_rgba(34,211,238,0.3)] w-64 max-w-[62vw] sm:w-[24rem] sm:max-w-[80vw]">
                  <div className="flex justify-between items-center text-[10px] tracking-[0.2em] text-cyan-300">
                    <span>FIRST NIGHT {hud.tutorial.step}/{hud.tutorial.total}</span>
                    <span className="flex items-center gap-2">
                      {!isTouch && <span className="text-slate-500 hidden sm:inline">press T to skip</span>}
                      <button
                        onClick={() => { engineRef.current?.skipTutorial(); setTutorialHidden(true) }}
                        className="text-slate-400 hover:text-white leading-none pointer-events-auto"
                        aria-label="Skip tutorial"
                      >✕</button>
                    </span>
                  </div>
                  <div className="text-white font-bold leading-snug text-xs mt-0.5 sm:text-base">{isTouch ? touchTitle(hud.tutorial.title) : hud.tutorial.title}</div>
                  <div className="text-slate-200 leading-relaxed text-[11px] sm:text-[13px]">{isTouch ? touchHint(hud.tutorial.hint) : hintWithKeys(hud.tutorial.hint)}</div>
                </div>
              </div>
            )}

          </div>
          )}

          {/* top-right (below minimap): CoDM-style dispatch feed — game info lands
              here, under the minimap, so it never covers the driving view — plus
              the heat panel with live police instructions (slim on mobile).
              ON MOBILE this column is THE notification shade: ACTION MODE, the
              mission tracker, the FIRST NIGHT guide, mission-complete and toasts
              all stack here at the edge — nothing ever floats in front of the car. */}
          <div className={`absolute z-20 flex flex-col items-end gap-2 ${isTouch ? `nc-col${save.controls === 'buttons' ? ' nc-pads' : ''}` : 'top-[196px] right-4'}`}>
            {/* BayDay route distance — tracks the live pink route (mission
                target or map-set destination); first item under the minimap. */}
            {hud.destDist != null && (
              <div className="hud-panel pointer-events-none rounded-full border-pink-400/60 text-pink-200 text-[11px] font-bold px-2.5 py-1 shadow-[0_0_14px_rgba(255,92,138,0.35)] tracking-wider">
                {hud.destDist >= 1000 ? `${(hud.destDist / 1000).toFixed(1)} km` : `${hud.destDist} m`}
              </div>
            )}
            {/* Harbor Rides route pill — destination + live tip for point-to-point fares */}
            {(hud.mission?.kind === 'delivery' || hud.mission?.kind === 'taxi') && (
              <div className="nc-route hud-panel px-2.5 py-1 pointer-events-none border-cyan-400/40">
                <span className="text-[10px] font-black tracking-[0.18em] text-cyan-300">
                  ROUTE ▸ {hud.mission.stage === 'pickup' ? 'PICKUP' : 'DROP'}
                </span>
                {hud.mission.kind === 'taxi' && (
                  <span className="text-[9px] font-bold ml-1.5 text-emerald-300">
                    {hud.ride ? `TIP ~$${Math.round(Math.max(0, hud.mission.timer) * 4 + hud.ride.tipBonus)}` : 'FARE'}
                    {hud.ride && hud.ride.violations > 0 && <span className="text-red-300"> · ⚠{hud.ride.violations}</span>}
                  </span>
                )}
              </div>
            )}
            {/* World Circuit (v2): current city zone + odometer — the endless-run
                pill. Always on, so the next destination is always in view. */}
            {hud.zone && (
              <div className="nc-zone hud-panel px-2.5 py-1.5 pointer-events-none flex flex-col items-end gap-0.5">
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] tracking-[0.22em] font-black text-cyan-300">🌍 {hud.zone.name.toUpperCase()}</span>
                  {hud.level < hud.zone.unlockLevel ? (
                    <span className="text-[9px] font-bold text-slate-400 border border-slate-500/70 rounded px-1 py-px">🔒 LV{hud.zone.unlockLevel}</span>
                  ) : (
                    <span className="text-[9px] font-bold text-emerald-300 border border-emerald-500/50 rounded px-1 py-px">OPEN</span>
                  )}
                </div>
                <div className="text-[9px] text-slate-400 leading-tight">
                  {hud.zone.kmToNext.toFixed(1)} km → {WORLD_ZONES[(hud.zone.index + 1) % WORLD_ZONES.length].name.toUpperCase()}
                  {hud.worldKm >= 1 && <span className="text-slate-500"> · {hud.worldKm.toFixed(1)} km total</span>}
                  <span className="text-cyan-300 font-bold"> · ◆ {Math.min(hud.shards, hud.totalShards)}/{hud.totalShards}</span>
                </div>
              </div>
            )}
            {/* broken part warning (v2): the penalty is live until the garage
                fixes it — the run continues either way */}
            {hud.breakdown && (() => {
              const b = breakdownById(hud.breakdown)
              return b ? (
                <div className="nc-bd hud-panel px-2.5 py-1.5 pointer-events-none border-red-400/40">
                  <div className="text-[10px] font-black text-red-300 tracking-widest">{b.icon} {b.name.toUpperCase()} — BROKEN</div>
                  <div className="text-[9px] text-slate-400">{b.effect}</div>
                </div>
              ) : null
            })()}
            {/* utility row — Map / Horn (+ contextual E / Reset) docked at the
                top of the notification column, right under the minimap */}
            {isTouch && (!overlay || overlay === 'map') && (
              <div className="flex gap-2 pointer-events-auto">
                {(hud.onFoot || hud.speedKmh < 25 || hud.fly) && <TouchBtn engine={engineRef.current} label="F" aria="Exit or enter vehicle" tap="f" small />}
                {hud.onFoot && <TouchBtn engine={engineRef.current} label={hud.weapon?.icon ?? '👊'} aria="Attack" tap="g" small />}
                {hud.onFoot && <TouchBtn engine={engineRef.current} label="⇄" aria="Switch weapon" tap="q" small />}
                {hud.fly?.mode === 'heli' && (
                  <>
                    <TouchBtn engine={engineRef.current} label="⬆" aria="Climb" hold=" " small />
                    <TouchBtn engine={engineRef.current} label="⬇" aria="Descend" hold="shift" small />
                  </>
                )}
                {!hud.onFoot && <TouchBtn engine={engineRef.current} label="📻" aria="Radio" tap="y" small />}
                {hud.onFoot && <TouchBtn engine={engineRef.current} label="⤴" aria="Jump" hold=" " small />}
                {hud.property && (
                  <TouchBtn
                    engine={engineRef.current}
                    label={hud.property.action === 'buy' ? '🏠💰' : '🏠💤'}
                    aria={hud.property.action === 'buy' ? `Buy ${hud.property.name}` : `Sleep at ${hud.property.name}`}
                    tap="u"
                    small
                  />
                )}
                {(hud.nearGarage || hud.marker || hud.rival) && <TouchBtn engine={engineRef.current} label="E" aria="Accept job" tap="e" small />}
                {hud.stuck && <TouchBtn engine={engineRef.current} label={<IcoReset />} aria="Reset car" tap="r" small />}
                <button onClick={() => setOverlay(overlay === 'map' ? null : 'map')} className="touch-btn touch-btn-sm" aria-label="Map"><IcoMap /></button>
                <button onClick={() => setOverlay((o) => (o === 'phone' ? null : 'phone'))} className="touch-btn touch-btn-sm" aria-label="Phone">📱</button>
                <TouchBtn engine={engineRef.current} label={<IcoHorn />} aria="Horn" tap="h" small />
              </div>
            )}
            {/* mobile pursuit warning now lives in the sci-fi pursuit panel
                (top-right, under the minimap) */}
            {/* mission tracker — compact edge card (mobile) */}
            {isTouch && hud.mission && (
              <div className="nc-mission hud-panel border-yellow-400/40 w-44 px-2 py-1.5 pointer-events-none">
                <div className="flex justify-between items-center gap-2">
                  <span className="text-yellow-300 font-bold text-[11px] leading-tight">{hud.mission.name}</span>
                  {hud.mission.timer >= 0 ? (
                    <span className={`font-mono text-sm font-bold shrink-0 ${hud.mission.timer < 10 ? 'text-red-400 animate-pulse' : hud.mission.timer < 30 ? 'text-amber-300' : 'text-white'}`}>
                      {Math.max(0, hud.mission.timer).toFixed(1)}s
                    </span>
                  ) : (
                    <span className="font-mono text-sm font-bold text-red-400 animate-pulse shrink-0">EVADE</span>
                  )}
                </div>
                <div className="nc-stage flex justify-between text-[10px] text-slate-300 mt-0.5 gap-2">
                  <span className="leading-tight">{hud.mission.stage === 'pickup' ? 'Reach the pickup beacon' : hud.mission.stage}</span>
                  {hud.mission.timer >= 0 && <span className="shrink-0">{Math.round(hud.mission.dist)}m</span>}
                </div>
                <div className="text-[10px] mt-0.5 font-bold text-emerald-300">
                  ~${hud.mission.payoutEst.toLocaleString()}
                  {hud.mission.heatMult > 1 && <span className="text-red-300"> ×{hud.mission.heatMult} heat</span>}
                  {hud.mission.credPct > 0 && <span className="text-amber-300"> +{hud.mission.credPct}% cred</span>}
                </div>
              </div>
            )}
            {/* contract beacon accept card — edge-docked like the mission tracker (mobile) */}
            {isTouch && !hud.mission && hud.marker && !hud.rival && !overlay && (
              <div className={`nc-mission hud-panel ${JOB_BORDER_CLS[hud.marker.kind] ?? 'border-cyan-400/40'} w-44 px-2 py-1.5 pointer-events-none`}>
                <div className={`font-bold text-[11px] leading-tight ${JOB_TEXT_CLS[hud.marker.kind] ?? 'text-cyan-300'}`}>
                  {JOB_LABEL[hud.marker.kind] ?? hud.marker.kind}
                </div>
                {hud.marker.mods.length > 0 && (
                  <div className="flex flex-wrap gap-1 mt-0.5">
                    {hud.marker.mods.map((chip) => (
                      <span key={chip} className="text-[9px] font-bold px-1 py-0.5 rounded bg-white/10 border border-white/20 text-slate-100">{chip}</span>
                    ))}
                  </div>
                )}
                <div className="text-[10px] text-slate-300 mt-0.5">Tap <span className="key-cap">E</span> to accept</div>
              </div>
            )}
            {/* crew boss duel offer — edge-docked (mobile) */}
            {isTouch && !hud.mission && hud.rival && !overlay && (
              <div className="nc-mission hud-panel w-44 px-2 py-1.5 pointer-events-none" style={{ borderColor: `${hud.rival.color}66` }}>
                <div className="font-bold text-[11px] leading-tight" style={{ color: hud.rival.color }}>🏁 {hud.rival.name}</div>
                <div className="text-[10px] text-slate-400 leading-tight">{hud.rival.crew}{hud.rival.beaten ? ' · rematch' : ''}</div>
                <div className="text-[10px] text-slate-300 mt-0.5">Tap <span className="key-cap">E</span> to race</div>
              </div>
            )}
            {/* FIRST NIGHT guide — same card, edge-docked with ✕ (mobile) */}
            {/* FIRST NIGHT guide — same card, edge-docked with ✕ (mobile).
                On short landscape screens a police chase takes priority:
                the card steps aside while pursued and resumes after. */}
            {isTouch && hud.tutorial && !tutorialHidden && !(compactHud && hud.pursued) && (
              <div key={hud.tutorial.step} className="nc-tut tutorial-dim w-48">
                <div className="hud-panel border-cyan-400/70 shadow-[0_0_28px_rgba(34,211,238,0.3)]" style={{ background: 'rgba(2,6,18,0.88)' }}>
                  <div className="flex justify-between items-center text-[9px] tracking-[0.2em] text-cyan-300">
                    <span>FIRST NIGHT {hud.tutorial.step}/{hud.tutorial.total}</span>
                    <button
                      onClick={() => { engineRef.current?.skipTutorial(); setTutorialHidden(true) }}
                      className="text-slate-400 hover:text-white leading-none pointer-events-auto"
                      aria-label="Skip tutorial"
                    >✕</button>
                  </div>
                  <div className="nc-title text-white font-bold leading-snug text-[11px] mt-0.5">{touchTitle(hud.tutorial.title)}</div>
                  <div className="nc-hint text-slate-200 leading-relaxed text-[10px]">{touchHint(hud.tutorial.hint)}</div>
                </div>
              </div>
            )}
            {/* mission-complete — compact edge card with photo + dismiss (mobile) */}
            {isTouch && winBanner && !overlay && !photoMode && (
              <div className="hud-panel border-emerald-400/70 shadow-[0_0_28px_rgba(52,211,153,0.35)] w-48 px-2.5 py-1.5 flex items-center gap-2">
                <div className="min-w-0">
                  <div className="text-[9px] tracking-[0.25em] text-emerald-300">MISSION COMPLETE</div>
                  <div className="text-white font-bold text-[11px] leading-tight truncate">{winBanner.name} <span className="text-emerald-400">+${winBanner.reward}</span></div>
                </div>
                <button
                  onClick={() => { setWinBanner(null); togglePhoto() }}
                  className="touch-btn touch-btn-sm shrink-0"
                  aria-label="Photo mode"
                >
                  <IcoCam />
                </button>
                <button
                  onClick={() => setWinBanner(null)}
                  className="text-slate-400 hover:text-white leading-none shrink-0"
                  aria-label="Dismiss"
                >✕</button>
              </div>
            )}
            {/* NIGHT SHIFT — 3 small goals, never expire; collapsible edge card */}
            {hud.shift && !overlay && (
              <div className={`hud-panel border-indigo-400/40 ${isTouch ? 'w-44 px-2 py-1' : 'w-56 px-3 py-2'}`}>
                <button
                  onClick={() => setShiftOpen(!shiftOpen)}
                  className="flex justify-between items-center w-full pointer-events-auto"
                  aria-label="Toggle Night Shift goals"
                >
                  <span className={`tracking-[0.2em] text-indigo-300 font-bold ${isTouch ? 'text-[9px]' : 'text-[10px]'}`}>
                    🌙 SHIFT {hud.shift.done}/{hud.shift.total}
                  </span>
                  <span className="text-slate-500 text-[10px]">{shiftOpen ? '▾' : '▸'}</span>
                </button>
                {shiftOpen && (
                  <div className="mt-1 flex flex-col gap-0.5">
                    {hud.shift.goals.map((g) => (
                      <div key={g.label} className={`flex justify-between gap-2 leading-tight ${isTouch ? 'text-[9px]' : 'text-[11px]'} ${g.done ? 'text-emerald-300 line-through opacity-70' : 'text-slate-200'}`}>
                        <span>{g.label}</span>
                        <span className="shrink-0 font-mono">{g.progress}/{g.target}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
            {!isTouch && toasts.length > 0 && (
              <div className="flex flex-col items-end gap-1 pointer-events-none">
                {/* BayDay rule: during a chase the HUD is ONE card, not a feed —
                    only the latest toast survives; off-chase keep latest 3. */}
                {(hud.heatStars > 0 ? toasts.slice(-1) : toasts.slice(-3)).map((t) => (
                  <div key={t.id} className={`toast toast-feed toast-${t.kind}`}>
                    <span className="toast-tag">[{t.kind === 'cash' ? 'PAYOUT' : t.kind === 'warn' ? 'ALERT' : t.kind === 'good' ? 'HARBOR RADIO' : 'DISPATCH'}]</span>
                    <span>{t.msg}</span>
                  </div>
                ))}
              </div>
            )}
            {/* CHASE CARD — the single source of truth while wanted (BayDay
                rule: one clean card per topic). Stars + nearest unit + ONE
                contextual hint; replaces the old stacked pursuit panel. */}
            {hud.heatStars > 0 && (
            <div className={`hud-panel flex flex-col items-end gap-1 ${isTouch ? 'px-2 py-1' : ''} border-red-500/70 shadow-[0_0_18px_rgba(255,50,80,0.4)]`}>
              <div className="flex gap-1 items-center">
                <span className={`text-slate-400 mr-1 tracking-widest ${isTouch ? 'text-[10px]' : 'text-xs'}`}>PATROL</span>
                {[1, 2, 3, 4, 5].map((i) => (
                  <span key={i} className={`${isTouch ? 'text-xs' : 'text-base'} ${hud.heat >= i ? 'text-red-500 drop-shadow-[0_0_6px_rgba(255,50,80,0.9)]' : 'text-slate-700'}`}>★</span>
                ))}
              </div>
              {hud.pursuit && !hud.busted && (
                <div className="text-[10px] text-slate-300 font-mono">
                  NEAREST UNIT <b className="text-white">{hud.pursuit.nearest >= 900 ? '—' : `${hud.pursuit.nearest}m`}</b>
                </div>
              )}
              {!(isTouch && hud.bustedProgress > 0.08) && (
                <div className={`nc-patrol-cap text-xs text-red-200 text-right leading-snug ${isTouch ? 'max-w-[9.5rem] text-[11px]' : 'max-w-[13rem]'}`}>
                  {hud.bustedProgress > 0.25 ? (
                    <span className="text-red-400 font-bold animate-pulse text-[13px]">
                      {isTouch ? '⚠ MASH THE BUTTON!' : <>⚠ GRABBED — MASH <span className="key-cap key-cap-amber" style={{ animationDuration: '0.4s' }}>SPACE</span> to break free!</>}
                    </span>
                  ) : hud.bustedProgress > 0.08 ? (
                    <span className="text-red-400 font-bold animate-pulse text-[13px]">
                      ⚠ DON'T STOP — floor it or they'll box you in!
                    </span>
                  ) : hud.pursuit?.close && !hud.busted ? (
                    <span className="text-red-300 font-black animate-pulse text-[13px]">
                      {isTouch ? 'SAVE YOURSELF — MASH DRIFT!' : 'SAVE YOURSELF — MASH SPACE!'}
                    </span>
                  ) : hud.pursuit?.airUnit && !hud.busted ? (
                    <span className="text-amber-300 font-black animate-pulse">
                      🚁 AIR UNIT — stay fast or hide!
                    </span>
                  ) : hud.pursued ? (
                    <span className="text-amber-300 font-bold text-[13px]">
                      {isTouch ? '★ CHASED — tap NITRO to boost and keep driving!' : <>★ CHASED — you're faster: hold <span className="key-cap key-cap-amber">SHIFT</span> and keep driving to shake them!</>}
                    </span>
                  ) : (
                    <span>EVADE — keep 60m+ from patrol drones until the stars fade</span>
                  )}
                </div>
              )}
            </div>
            )}
            {/* Shards live inside the zone pill now — one less panel in the
                notification column (BayDay-minimal right side) */}
          </div>

          {/* touch toasts — slim left-edge chips under the cash/level chips
              (notification style), latest 2, never behind the pedals */}
          {isTouch && toasts.length > 0 && (
            <div className="nc-toasts absolute z-20 flex flex-col items-start gap-1 pointer-events-none">
              {toasts.slice(-2).map((t) => (
                <div key={t.id} className={`toast toast-feed toast-${t.kind}`}>
                  <span className="toast-tag">[{t.kind === 'cash' ? 'PAYOUT' : t.kind === 'warn' ? 'ALERT' : t.kind === 'good' ? 'HARBOR RADIO' : 'DISPATCH'}]</span>
                  <span>{t.msg}</span>
                </div>
              ))}
            </div>
          )}

          {/* bottom-left: desktop speed panel (mobile: joystick owns this corner, speed sits bottom-right) */}
          {!isTouch && (
            <div className="absolute left-4 bottom-4 z-20">
              <div className="hud-panel">
                <div className="text-4xl font-black text-white font-mono">{hud.speedKmh}<span className="text-base text-slate-400 font-normal"> km/h</span></div>
                <div className="w-48 h-2 bg-slate-800 rounded mt-2">
                  <div className={`h-full rounded ${hud.boosting ? 'bg-fuchsia-400 shadow-[0_0_12px_rgba(232,121,249,0.9)]' : 'bg-cyan-500'}`} style={{ width: `${hud.boost}%` }} />
                </div>
                <div className="text-[10px] text-slate-400 mt-1">NITRO — hold SHIFT{hud.drift > 0 && <span className="text-yellow-300 ml-2">DRIFT {hud.drift}</span>}</div>
                {/* Street Cred chain pill: unbanked cred, multiplier, bank timer */}
                {hud.cred && (
                  <div className="mt-1.5">
                    <div className="text-xs font-black text-amber-300 tracking-widest">
                      CRED {hud.cred.chain} <span className="text-fuchsia-300">×{hud.cred.mult}</span>
                    </div>
                    <div className="w-48 h-1 bg-slate-800 rounded mt-0.5">
                      <div className="h-full rounded bg-amber-400 transition-none" style={{ width: `${hud.cred.idle01 * 100}%` }} />
                    </div>
                  </div>
                )}
                {hud.damage > 0 && (
                  <div className="mt-1.5">
                    <div className="w-48 h-1.5 bg-slate-800 rounded">
                      <div className={`h-full rounded ${hud.damage > 80 ? 'bg-red-500 nh-dmg-bar-crit' : hud.damage > 50 ? 'bg-amber-400' : 'bg-slate-400'}`} style={{ width: `${hud.damage}%` }} />
                    </div>
                    <div className={`text-[10px] mt-0.5 ${hud.damage > 80 ? 'text-red-400 font-bold nh-dmg-text-crit' : hud.damage > 50 ? 'text-amber-300' : 'text-slate-400'}`}>
                      {hud.damage > 80 ? `🔧 BODY ${hud.damage}% — CRITICAL: one hard hit and she burns` : hud.damage > 50 ? `🔧 BODY ${hud.damage}% — repair at the garage` : `🔧 BODY ${hud.damage}%`}
                    </div>
                  </div>
                )}
                {/* on-foot player health — cop gunfire drains it; 0 = WASTED */}
                {(hud.hp < 100 || hud.heat > 0) && (
                  <div className="mt-1.5">
                    <div className="w-48 h-1.5 bg-slate-800 rounded">
                      <div className={`h-full rounded ${hud.hp < 30 ? 'bg-red-500 nh-dmg-bar-crit' : 'bg-rose-400'}`} style={{ width: `${hud.hp}%` }} />
                    </div>
                    <div className={`text-[10px] mt-0.5 ${hud.hp < 30 ? 'text-red-400 font-bold nh-dmg-text-crit' : 'text-rose-300'}`}>
                      {hud.hp < 30 ? `❤️ HEALTH ${hud.hp}% — GET TO THE CAR OR YOU'RE WASTED` : `❤️ HEALTH ${hud.hp}%`}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* mobile: compact odometer speed just above the joystick — the digits
              roll like a mechanical counter; slim nitro line underneath */}
          {isTouch && (
            <div
              className="nc-odo absolute left-4 z-20 flex flex-col items-start gap-0.5 pointer-events-none"
            >
              <div className="flex items-baseline gap-1">
                <SpeedDigits value={hud.speedKmh} boosting={hud.boosting} />
                <span className="text-[9px] text-slate-300/90 tracking-[0.25em] font-semibold">KM/H</span>
              </div>
              <div className="w-24 h-1 bg-white/10 rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${hud.boosting ? 'bg-fuchsia-400 shadow-[0_0_10px_rgba(232,121,249,0.9)]' : hud.boost >= 95 ? 'bg-cyan-300 shadow-[0_0_8px_rgba(103,232,249,0.8)]' : 'bg-cyan-500/80'}`}
                  style={{ width: `${hud.boost}%` }}
                />
              </div>
              {hud.drift > 0 && <div className="text-yellow-300 text-[11px] font-black drop-shadow-[0_1px_4px_rgba(0,0,0,0.9)]">DRIFT +{hud.drift}</div>}
              {/* Street Cred chain pill (mobile): same info, one slim line */}
              {hud.cred && (
                <>
                  <div className="text-[11px] font-black text-amber-300 drop-shadow-[0_1px_4px_rgba(0,0,0,0.9)] tracking-widest">
                    CRED {hud.cred.chain} <span className="text-fuchsia-300">×{hud.cred.mult}</span>
                  </div>
                  <div className="w-24 h-0.5 bg-white/10 rounded-full overflow-hidden">
                    <div className="h-full bg-amber-400" style={{ width: `${hud.cred.idle01 * 100}%` }} />
                  </div>
                </>
              )}
              {hud.damage > 0 && (
                <div className="flex items-center gap-1 pointer-events-none">
                  <span className="text-[10px]">🔧</span>
                  <div className="w-16 h-1 bg-white/10 rounded-full overflow-hidden">
                    <div className={`h-full rounded-full ${hud.damage > 80 ? 'bg-red-500 nh-dmg-bar-crit' : hud.damage > 50 ? 'bg-amber-400' : 'bg-slate-300/70'}`} style={{ width: `${hud.damage}%` }} />
                  </div>
                  <span className={`text-[9px] font-bold drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)] ${hud.damage > 80 ? 'text-red-400 nh-dmg-text-crit' : hud.damage > 50 ? 'text-amber-300' : 'text-slate-300'}`}>{hud.damage}%</span>
                </div>
              )}
              {(hud.hp < 100 || (hud.heat > 0 && hud.onFoot)) && (
                <div className="flex items-center gap-1 pointer-events-none">
                  <span className="text-[10px]">❤️</span>
                  <div className="w-16 h-1 bg-white/10 rounded-full overflow-hidden">
                    <div className={`h-full rounded-full ${hud.hp < 30 ? 'bg-red-500 nh-dmg-bar-crit' : 'bg-rose-400'}`} style={{ width: `${hud.hp}%` }} />
                  </div>
                  <span className={`text-[9px] font-bold drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)] ${hud.hp < 30 ? 'text-red-400 nh-dmg-text-crit' : 'text-rose-300'}`}>{hud.hp}%</span>
                </div>
              )}
            </div>
          )}

          {/* bottom-right: keyboard hints (desktop only) */}
          {!isTouch && (
            <div className="absolute bottom-4 right-4 z-20 hud-panel text-[11px] text-slate-400 leading-relaxed">
              <b className="text-slate-200">WASD</b> drive · <b className="text-slate-200">SHIFT</b> nitro · <b className="text-slate-200">SPACE</b> handbrake · <b className="text-slate-200">R</b> unstuck<br />
              <b className="text-slate-200">E</b> job board · <b className="text-slate-200">F</b> on foot / enter car · <b className="text-slate-200">N</b> steal · <b className="text-slate-200">B</b> bullet time · <b className="text-slate-200">H</b> horn · <b className="text-slate-200">C</b> camera · <b className="text-slate-200">O</b> phone · <b className="text-slate-200">Y</b> radio · <b className="text-slate-200">U</b> home · <b className="text-slate-200">G</b> attack · <b className="text-slate-200">Q</b>/<b className="text-slate-200">TAB</b> weapon · <b className="text-slate-200">M</b> map · <b className="text-slate-200">ESC</b> menu
            </div>
          )}

          {/* ======== TOUCH CONTROLS (mobile / tablet) ========
              Two schemes: virtual joystick (default) or classic buttons */}
          {isTouch && (!overlay || overlay === 'map') && save.controls !== 'buttons' && (
            <div className="absolute inset-0 z-30 pointer-events-none">
              <div
                className="touch-cluster absolute inset-x-0 bottom-0 flex justify-between items-end gap-3 px-3 sm:px-4"
              >
                {/* virtual joystick: push forward = gas, side = steer, back = brake */}
                <div className="pointer-events-auto">
                  <Joystick engine={engineRef.current} rotated={isPortrait} />
                </div>
                {/* actions + nitro/drift/brake */}
                <div className="flex flex-col items-end gap-2 pointer-events-auto">
                  <div className="flex items-end gap-2">
                    <TouchBtn engine={engineRef.current} label={<IcoDrift />} aria="Drift" hold=" " variant="drift" />
                    <TouchBtn engine={engineRef.current} label={<IcoBolt />} aria="Nitro" hold="shift" variant="nitro" ready={hud.boost >= 95} lit={hud.boosting} />
                    <TouchBtn engine={engineRef.current} label={<IcoBrake />} aria="Brake" hold="s" variant="pedal" />
                  </div>
                </div>
              </div>
              {/* big mash button when the Patrol grabs the car */}
              {hud.bustedProgress > 0.2 && (
                <div className="absolute inset-0 flex items-center justify-center pointer-events-auto">
                  <TouchBtn engine={engineRef.current} label={<><IcoMash /><span className="text-[9px] tracking-[0.2em] font-black mt-0.5">MASH</span></>} aria="Mash to break free" tap=" " mash />
                </div>
              )}
            </div>
          )}

          {/* CoD-style swipe steering — right half of the screen is a drag surface.
              Only for the joystick scheme; sits under the buttons so button
              touches never steer. */}
          {isTouch && (!overlay || overlay === 'map') && save.controls !== 'buttons' && !photoMode && (
            <SwipeSteerZone engine={engineRef.current} enabled rotated={isPortrait} />
          )}

          {/* classic button scheme (opt-in from the pause menu) */}
          {isTouch && (!overlay || overlay === 'map') && save.controls === 'buttons' && (
            <div className="absolute inset-0 z-30 pointer-events-none">
              <div
                className="touch-cluster absolute inset-x-0 bottom-0 flex justify-between items-end gap-3 px-3 sm:px-4"
              >
                {/* steering */}
                <div className="flex gap-3 pointer-events-auto">
                  <TouchBtn engine={engineRef.current} label="◀" hold="a" />
                  <TouchBtn engine={engineRef.current} label="▶" hold="d" />
                  {hud.onFoot && <TouchBtn engine={engineRef.current} label="RUN" aria="Sprint" hold="shift" small />}
                </div>
                {/* actions (top-right) + pedals (2x2 grid, bottom-right) */}
                <div className="flex flex-col items-end gap-2 pointer-events-auto">
                  <div className="flex items-end gap-2">
                    <div className="flex flex-col gap-2">
                      <TouchBtn engine={engineRef.current} label={<IcoBolt />} aria="Nitro" hold="shift" variant="nitro" ready={hud.boost >= 95} lit={hud.boosting} />
                      <TouchBtn engine={engineRef.current} label={<IcoDrift />} aria="Drift" hold=" " variant="drift" />
                    </div>
                    <div className="flex flex-col gap-2">
                      <TouchBtn engine={engineRef.current} label="▲" hold="w" variant="pedal" tall />
                      <TouchBtn engine={engineRef.current} label="▼" hold="s" variant="pedal" />
                    </div>
                  </div>
                </div>
              </div>
              {/* big mash button when the Patrol grabs the car */}
              {hud.bustedProgress > 0.2 && (
                <div className="absolute inset-0 flex items-center justify-center pointer-events-auto">
                  <TouchBtn engine={engineRef.current} label={<><IcoMash /><span className="text-[9px] tracking-[0.2em] font-black mt-0.5">MASH</span></>} aria="Mash to break free" tap=" " mash />
                </div>
              )}
            </div>
          )}

          {/* pause — top CENTER on mobile (CoD-style), keyboard ESC on desktop */}
          {isTouch && !hostPaused && (
            <button
              onClick={() => setOverlay(overlay === 'pause' ? null : 'pause')}
              className="touch-btn touch-btn-sm absolute top-2 left-1/2 -translate-x-1/2 z-30"
              aria-label="Pause"
            >
              <IcoPause />
            </button>
          )}

          {/* ACTION MODE — red edge vignette on every platform; the text banner
              itself is desktop-only (mobile gets the pinned pill in the
              right-side notification column, so nothing blocks the drive view). */}
          {hud.pursued && !hud.busted && !overlay && (
            <>
              <div
                className="absolute inset-0 z-10 pointer-events-none animate-pulse"
                style={{ boxShadow: 'inset 0 0 80px rgba(255,30,60,0.35)' }}
              />
              {/* the warning TEXT now lives in the sci-fi pursuit panel (below
                  the minimap) — this block keeps only the felt red vignette */}
            </>
          )}

          {/* E prompt — job board at the garage / contract at a beacon */}
          {!overlay && !isTouch && hud.nearGarage && (
            <div className="nh-prompt absolute bottom-24 left-1/2 -translate-x-1/2 z-20 px-4 py-2.5 bg-cyan-500/20 border border-cyan-400 rounded text-cyan-100 text-base animate-pulse">
              Press <span className="key-cap">E</span> — open the Job Board
            </div>
          )}
          {!overlay && !isTouch && !hud.nearGarage && hud.marker && (
            <div className={`nh-prompt absolute bottom-24 left-1/2 -translate-x-1/2 z-20 px-4 py-2.5 bg-white/10 border rounded text-base animate-pulse ${JOB_BORDER_CLS[hud.marker.kind] ?? 'border-cyan-400'} ${JOB_TEXT_CLS[hud.marker.kind] ?? 'text-cyan-100'}`}>
              Press <span className="key-cap">E</span> — take the {JOB_LABEL[hud.marker.kind] ?? 'contract'}
            </div>
          )}

          {/* stuck recovery is fully automatic: the engine detects a wedged car
              and respawns it on the road with a toast. The only manual affordance
              is the small RESET touch button (mobile) / R key (desktop) — no
              center-screen banner interrupting the drive. */}

          {/* World Circuit (v2): cinematic city-entrance banner — the horizon
              changes, the game announces WHERE you are now */}
          {zoneBanner && !overlay && (
            <div key={zoneBanner.id} className="nh-zone-in absolute top-[18%] left-0 right-0 z-40 flex flex-col items-center pointer-events-none px-4">
              <div className="nh-zone-card text-center">
                <div className="text-[10px] tracking-[0.5em] text-cyan-300/90 font-black mb-1">WORLD CIRCUIT</div>
                <div className="text-4xl sm:text-5xl font-black tracking-[0.14em] text-white drop-shadow-[0_0_28px_rgba(34,211,238,0.55)]">{zoneBanner.name.toUpperCase()}</div>
                <div className="mt-1 text-cyan-200/90 text-sm font-bold tracking-widest">🏛 {zoneBanner.landmark}</div>
                {zoneBanner.locked ? (
                  <div className="mt-2 inline-block px-3 py-1 rounded-md border border-slate-500/70 bg-black/40 text-slate-300 text-xs font-bold tracking-widest">
                    🔒 LOCKED — claim this city at Level {zoneBanner.unlockLevel}
                  </div>
                ) : (
                  <div className="mt-2 inline-block px-3 py-1 rounded-md border border-emerald-400/60 bg-black/40 text-emerald-300 text-xs font-bold tracking-widest">
                    ✓ CITY OPEN
                  </div>
                )}
              </div>
            </div>
          )}

          {/* build badge — version + git hash, ALWAYS visible (tiny, corner):
              this is how anyone testing on any device proves which build they
              are actually running. If the hash doesn't match the latest
              deploy, the phone is showing a stale cached page. */}
          <div className={`absolute z-10 text-[9px] tracking-[0.25em] text-slate-500 pointer-events-none ${isTouch ? 'bottom-0.5 left-1' : 'bottom-1 left-1/2 -translate-x-1/2 text-[10px] tracking-[0.4em] text-slate-600'}`}>
            {GAME_VERSION} · {BUILD_HASH}{isTouch ? '' : ' — progress is saved locally'}
          </div>

          {/* ============ PURSUIT SEQUENCE (sci-fi chase UX) ============
              ① chase starts → full-width cinematic warning banner
              ② during the chase → compact pursuit panel under the minimap
                 (units, distance, SAVE YOURSELF when they're on you)
              ③ heat dies     → EVADED banner */}
          {hud?.pursuit && hud.pursuit.t < 3 && !hud.busted && (
            <div className="pursuit-banner absolute top-[17%] left-1/2 -translate-x-1/2 z-30 pointer-events-none max-w-[92vw]">
              <div className="pursuit-scan" />
              <div className="px-5 py-2 md:px-8 md:py-3 text-center">
                <div className="text-[9px] md:text-[10px] tracking-[0.4em] md:tracking-[0.5em] text-red-300/90 font-bold">⚠ PURSUIT INITIATED</div>
                <div className="text-base md:text-2xl font-black text-white tracking-[0.12em] md:tracking-[0.25em] mt-0.5 drop-shadow-[0_0_14px_rgba(255,45,85,0.9)]">
                  PATROL UNITS FOLLOWING YOU
                </div>
                <div className="text-[11px] tracking-[0.35em] text-cyan-300 font-bold mt-1">SAVE YOURSELF — DO NOT STOP</div>
              </div>
            </div>
          )}
          {hud?.evaded && !hud.busted && (
            <div className="absolute top-[12%] left-1/2 -translate-x-1/2 z-30 pointer-events-none px-8 py-2.5 rounded-xl border border-emerald-400/60 bg-emerald-950/70 backdrop-blur-sm">
              <div className="text-[10px] tracking-[0.5em] text-emerald-300 font-bold">✓ PURSUIT EVADED</div>
              <div className="text-lg font-black text-white tracking-[0.25em] mt-0.5">YOU'RE A GHOST</div>
            </div>
          )}

          {/* RMB aim crosshair — 4 ticks + center dot, only while aiming */}
          {hud.aiming && (
            <div className="absolute inset-0 z-30 pointer-events-none flex items-center justify-center">
              <div className="relative w-7 h-7">
                <span className="absolute left-1/2 top-0 -translate-x-1/2 w-px h-2 bg-white/90 shadow-[0_0_4px_rgba(0,0,0,0.9)]" />
                <span className="absolute left-1/2 bottom-0 -translate-x-1/2 w-px h-2 bg-white/90 shadow-[0_0_4px_rgba(0,0,0,0.9)]" />
                <span className="absolute top-1/2 left-0 -translate-y-1/2 h-px w-2 bg-white/90 shadow-[0_0_4px_rgba(0,0,0,0.9)]" />
                <span className="absolute top-1/2 right-0 -translate-y-1/2 h-px w-2 bg-white/90 shadow-[0_0_4px_rgba(0,0,0,0.9)]" />
                <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-1 h-1 rounded-full bg-red-400 shadow-[0_0_6px_rgba(255,60,60,0.9)]" />
              </div>
            </div>
          )}

          {/* ARRESTED — sci-fi booking card. Auto-dismisses as the engine
              releases you at the garage; tap to skip on touch. */}
          {bustedFlash && (
            <div
              className="absolute inset-0 z-40 bg-red-950/60 backdrop-blur-[2px] flex items-center justify-center pointer-events-none"
              onClick={() => setBustedFlash(false)}
            >
              <div className="text-center arrest-card busted-anim px-6">
                <div className="arrest-scan" />
                <div className="text-[10px] tracking-[0.55em] text-red-300/80 font-bold">HARBOR PATROL · DETENTION UNIT</div>
                <div className="text-5xl md:text-6xl font-black text-red-400 tracking-[0.3em] mt-1 drop-shadow-[0_0_26px_rgba(255,45,85,0.9)]">ARRESTED</div>
                <div className="mt-2 text-[11px] font-mono tracking-[0.25em] text-slate-300">
                  CASE #NH-{String(Date.now()).slice(-6)} · CHARGE: RECKLESS FLIGHT{hud?.arrest ? ` · HEAT ${'★'.repeat(Math.min(5, hud.arrest.stars))}` : ''}
                </div>
                <div className="mt-3 text-slate-200 text-sm max-w-sm mx-auto leading-relaxed">
                  Hauled to the impound and released at Garage 97.
                  {hud?.arrest && hud.arrest.fine > 0 && (
                    <span className="text-red-300 font-bold"> Fine paid: −${hud.arrest.fine}.</span>
                  )}
                  <br />
                  <span className="text-cyan-300">
                    {isTouch
                      ? 'Next time: when a drone grabs you, MASH the DRIFT button rapidly to break free — and never stop moving.'
                      : 'Next time: when a drone grabs you, MASH SPACE to break free — and never stop moving.'}
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* WASTED — gunned down on foot. Mirrors the ARRESTED card: the
              engine has already respawned you at the garage; tap to skip. */}
          {wastedFlash && (
            <div
              className="absolute inset-0 z-40 bg-red-950/60 backdrop-blur-[2px] flex items-center justify-center pointer-events-none"
              onClick={() => setWastedFlash(false)}
            >
              <div className="text-center arrest-card busted-anim px-6">
                <div className="arrest-scan" />
                <div className="text-[10px] tracking-[0.55em] text-red-300/80 font-bold">HARBOR PATROL · SHOTS FIRED</div>
                <div className="text-5xl md:text-6xl font-black text-red-400 tracking-[0.3em] mt-1 drop-shadow-[0_0_26px_rgba(255,45,85,0.9)]">WASTED</div>
                <div className="mt-2 text-[11px] font-mono tracking-[0.25em] text-slate-300">GUNFIRE DOWN · REVIVED AT GARAGE 97 · CARRIED CASH FINED −$200</div>
                <div className="mt-3 text-slate-200 text-sm max-w-sm mx-auto leading-relaxed">
                  The Patrol answers street gunfire with gunfire.
                  <br />
                  <span className="text-cyan-300">
                    {isTouch
                      ? 'Stay in the car at ★3+ — on foot you are a target. Grab street cash before it fades.'
                      : 'Stay in the car at ★3+ — on foot you are a target. Grab street cash before it fades.'}
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* crash feedback: a short red rim flash on every damaging hit —
              felt at the edges of vision, never covering the road */}
          {dmgFlash > 0 && (
            <div key={dmgFlash} className="nh-dmg-flash absolute inset-0 z-30 pointer-events-none" />
          )}
          {/* critical body (>80%): soft pulsing red rim until repaired */}
          {hud && hud.damage > 80 && !hud.wrecked && (
            <div className="nh-dmg-crit absolute inset-0 z-30 pointer-events-none" />
          )}

          {/* WRECKED — explosion flash, then the game-over tow card */}
          {wreckFlash && (
            <div className="absolute inset-0 z-30 bg-orange-500/30 pointer-events-none" />
          )}
          {hud?.wrecked && (
            <div className="nh-wreck-in absolute inset-0 z-40 bg-black/60 flex items-center justify-center">
              <div className="text-center busted-anim px-6">
                <div className="text-6xl font-black text-orange-400 tracking-[0.3em] drop-shadow-[0_0_24px_rgba(255,122,26,0.8)]">WRECKED</div>
                <div className="mt-3 text-slate-200 text-sm max-w-sm mx-auto leading-relaxed">
                  She took too much and went up in flames. The tow truck drags her back to the garage — patched up enough to limp, but she needs real repairs.
                </div>
                {hud.lastHitCause && (
                  <div className="mt-3 text-orange-300/90 text-xs font-bold tracking-wider">
                    💥 The killing blow — {hud.lastHitCause}{hud.lastHitKmh > 0 ? ` at ~${hud.lastHitKmh} km/h` : ''}.
                  </div>
                )}
                {/* World Circuit (v2): every WRECK breaks something — the card
                    names the part so the garage trip has a purpose */}
                {hud.breakdown && (() => {
                  const b = breakdownById(hud.breakdown)
                  return b ? (
                    <div className="mt-3 mx-auto max-w-xs rounded-xl border border-red-400/50 bg-red-950/60 px-4 py-2.5 text-left">
                      <div className="text-red-300 font-black tracking-widest text-xs">🔧 WHAT BROKE — {b.icon} {b.name.toUpperCase()}</div>
                      <div className="text-slate-300 text-xs mt-0.5 leading-relaxed">{b.desc}</div>
                      <div className="text-orange-300/90 text-[11px] font-bold mt-1">{b.effect} — fix it at the garage, then keep driving this same run.</div>
                    </div>
                  ) : null
                })()}
                <button
                  onClick={() => {
                    engineRef.current?.towToGarage()
                    setSave({ ...saveRef.current })
                  }}
                  className="mt-5 px-6 py-3 text-sm font-black border border-orange-400 text-orange-200 rounded-xl hover:bg-orange-400/20 tracking-widest"
                >
                  🚛 {save.stats.tows === 0 ? 'TOW TO GARAGE — FREE (first one)' : 'TOW TO GARAGE — $150'}
                </button>
              </div>
            </div>
          )}

          {/* mission-complete result banner — DESKTOP center-top. On mobile it
              lives in the right-side notification column (with photo + ✕). */}
          {winBanner && !overlay && !photoMode && !isTouch && (
            <div className="absolute left-1/2 -translate-x-1/2 z-30 pointer-events-auto top-24">
              <div className="hud-panel border-emerald-400/70 shadow-[0_0_28px_rgba(52,211,153,0.35)] flex items-center gap-3 px-4 py-2.5">
                <div>
                  <div className="text-[10px] tracking-[0.25em] text-emerald-300">MISSION COMPLETE</div>
                  <div className="text-white font-bold text-sm leading-tight">{winBanner.name} <span className="text-emerald-400">+${winBanner.reward}</span></div>
                </div>
                <button
                  onClick={() => { setWinBanner(null); togglePhoto() }}
                  className="touch-btn touch-btn-sm shrink-0"
                  aria-label="Photo mode"
                >
                  <IcoCam />
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {/* ================= FIRST-RUN ONBOARDING (once per device) =================
          Touch: strategy-game style — a cartoon hand SHOWS each action over the
          live controls and the step advances when the player actually DOES it:
          push joystick → swipe to steer → tap nitro → follow the beam.
          Desktop: short card flow with key caps. */}
      {screen === 'game' && onboardStep !== null && (
        <div className="absolute inset-0 z-40 pointer-events-none select-none">
          {/* dim layer — controls stay live beneath (pointer-events none) */}
          {(isTouch ? onboardStep >= 1 && onboardStep <= 3 : onboardStep > 0 && onboardStep < 4) && (
            <div className="absolute inset-0 onboard-dim" />
          )}
          {/* spotlight rings over the live controls */}
          {onboardStep === 1 && (
            <div
              className="spotlight"
              style={
                isTouch
                  ? { left: '0.35rem', bottom: '2.7rem', width: '8.6rem', height: '8.6rem', borderRadius: '9999px' }
                  : { left: '0.6rem', bottom: '0.6rem', width: '9.6rem', height: '9.6rem', borderRadius: '9999px' }
              }
            />
          )}
          {((isTouch && onboardStep === 3) || (!isTouch && onboardStep === 2)) && (
            <div
              className="spotlight"
              style={
                isTouch
                  ? { right: '0.35rem', bottom: '2.9rem', width: '13.8rem', height: '5.4rem', borderRadius: '1.2rem' }
                  : { right: '0.6rem', bottom: '0.6rem', width: '12rem', height: '6rem', borderRadius: '1.2rem' }
              }
            />
          )}

          {/* step 0 — welcome (both platforms) */}
          {onboardStep === 0 && (
            <div className="onboard-card">
              <div className="text-[11px] tracking-[0.35em] text-cyan-300 font-bold">WELCOME TO</div>
              <div className="text-3xl font-black text-white tracking-wide mt-1">NIGHTHAWK</div>
              <div className="text-slate-300 text-sm mt-2 leading-relaxed">
                One city. One night. Your legend.<br />Drive, earn, unlock — and don't stop when the patrol shows up.
              </div>
              <div className="flex gap-2 mt-4 text-[11px] font-bold text-slate-200">
                <span className="px-2.5 py-1.5 rounded-lg bg-cyan-500/10 border border-cyan-400/40">JOBS &amp; RACES</span>
                <span className="px-2.5 py-1.5 rounded-lg bg-red-500/10 border border-red-400/40">PATROL CHASES</span>
                <span className="px-2.5 py-1.5 rounded-lg bg-fuchsia-500/10 border border-fuchsia-400/40">24 SHARDS</span>
              </div>
              <button className="onboard-next mt-5" onClick={() => setOnboardStep(1)}>LET'S RIDE →</button>
            </div>
          )}

          {/* ================= TOUCH FLOW — show, don't tell ================= */}

          {/* touch step 1 — BayDay start: ON FOOT first. Hand points at the F
              button until the player walks to the car and taps it; then it
              becomes the classic push-to-drive step. */}
          {isTouch && onboardStep === 1 && (
            hud?.onFoot ? (
              <>
                <GuideHand variant="tap" style={{ right: '0.9rem', top: '11.4rem' }} />
                <div className="gchip" style={{ right: '1rem', top: '15.6rem' }}>
                  WALK to your car — tap F
                </div>
              </>
            ) : (
              <>
                {(hud?.speedKmh ?? 0) <= 8 && <GuideHand variant="push" style={{ left: '2.85rem', bottom: '5rem' }} />}
                <div className={`gchip${(hud?.speedKmh ?? 0) > 8 ? ' gchip-done' : ''}`} style={{ left: '1rem', bottom: '12.3rem' }}>
                  {(hud?.speedKmh ?? 0) > 8 ? '✓ GO!' : 'PUSH UP — DRIVE'}
                </div>
                {obFallback && (
                  <button className="gskip" style={{ left: '50%', transform: 'translateX(-50%)', bottom: '1.2rem' }} onClick={() => setOnboardStep(2)}>
                    SKIP →
                  </button>
                )}
              </>
            )
          )}

          {/* touch step 2 — hand swipes the right half: SWIPE = STEER.
              Hand disappears the instant a real swipe lands. */}
          {isTouch && onboardStep === 2 && (
            <>
              {!obSwiped && <GuideHand variant="swipe" style={{ right: '16%', top: '38%' }} />}
              <div className={`gchip${obSwiped ? ' gchip-done' : ''}`} style={{ right: '9%', top: '30%' }}>{obSwiped ? '✓ STEERING!' : 'SWIPE — STEER'}</div>
              {obFallback && (
                <button className="gskip" style={{ left: '50%', transform: 'translateX(-50%)', bottom: '1.2rem' }} onClick={() => setOnboardStep(3)}>
                  SKIP →
                </button>
              )}
            </>
          )}

          {/* touch step 3 — hand taps the nitro bolt: TAP = BOOST.
              Hand vanishes the second nitro fires. */}
          {isTouch && onboardStep === 3 && (
            <>
              {!(hud && (hud.boosting || hud.boost < 95)) && <GuideHand variant="tap" style={{ right: '5.6rem', bottom: '5.4rem' }} />}
              <div className={`gchip gchip-fuchsia${hud && (hud.boosting || hud.boost < 95) ? ' gchip-done' : ''}`} style={{ right: '1rem', bottom: '12.3rem' }}>
                {hud && (hud.boosting || hud.boost < 95) ? '✓ BOOM!' : 'TAP ⚡ — NITRO'}
              </div>
              <div className="gchip" style={{ right: '1rem', bottom: '15.4rem', opacity: 0.85, fontSize: '0.68rem' }}>
                DRIFT SLIDES REFILL IT
              </div>
              {obFallback && (
                <button className="gskip" style={{ left: '50%', transform: 'translateX(-50%)', bottom: '1.2rem' }} onClick={() => setOnboardStep(4)}>
                  SKIP →
                </button>
              )}
            </>
          )}

          {/* touch step 4 — the objective, while driving: beam = work.
              The pointing hand leaves once the garage beam is reached. */}
          {isTouch && onboardStep === 4 && (
            <>
              <div className="gchip" style={{ left: '0.9rem', top: '3.1rem' }}>
                <span className="gbeam" /> BEAM = WORK
              </div>
              {!hud?.nearGarage && <GuideHand variant="point" style={{ left: '46%', top: '18%' }} />}
              {hud?.nearGarage && (
                <div className="gchip gchip-done" style={{ left: '50%', transform: 'translateX(-50%)', bottom: '9.5rem' }}>
                  ✓ THAT'S THE SPOT
                </div>
              )}
              {obFallback && (
                <button className="gskip" style={{ left: '50%', transform: 'translateX(-50%)', bottom: '1.2rem' }} onClick={() => setOnboardStep(5)}>
                  NEXT →
                </button>
              )}
            </>
          )}

          {/* touch step 5 — ready: full control handed over */}
          {isTouch && onboardStep === 5 && (
            <div className="onboard-card items-center">
              <div className="text-2xl font-black text-white tracking-wide">READY?</div>
              <div className="text-slate-300 text-sm mt-1 text-center">
                Follow the beam. Take the job.<br />The FIRST NIGHT guide rides with you, live.
              </div>
              <button
                className="onboard-next onboard-start mt-5"
                onClick={() => {
                  try { window.localStorage.setItem(ONBOARD_KEY, '1') } catch { /* ignore */ }
                  setOnboardStep(null)
                }}
              >
                TAP TO START
              </button>
            </div>
          )}

          {/* ================= DESKTOP FLOW — key-cap cards ================= */}

          {/* desktop step 1 — BayDay start: on foot first, then the wheel */}
          {!isTouch && onboardStep === 1 && (
            <div className="onboard-card onboard-card-low">
              {hud?.onFoot ? (
                <>
                  <div className="text-[11px] tracking-[0.3em] text-cyan-300 font-bold">YOUR RIDE</div>
                  <div className="text-white font-bold mt-1 text-sm leading-snug">
                    You start on foot — walk with <span className="key-cap">W</span><span className="key-cap">A</span><span className="key-cap">S</span><span className="key-cap">D</span>, then press <span className="key-cap">F</span> at your car to get in.
                  </div>
                  <button className="onboard-next mt-3" onClick={() => setOnboardStep(2)}>GOT IT →</button>
                </>
              ) : (
                <>
                  <div className="text-[11px] tracking-[0.3em] text-cyan-300 font-bold">YOUR WHEEL</div>
                  <div className="text-white font-bold mt-1 text-sm leading-snug">
                    Hold <span className="key-cap">W</span> to speed up, steer with <span className="key-cap">A</span>/<span className="key-cap">D</span> — try it!
                  </div>
                  <button className="onboard-next mt-3" onClick={() => setOnboardStep(2)}>GOT IT →</button>
                </>
              )}
            </div>
          )}

          {/* desktop step 2 — power keys */}
          {!isTouch && onboardStep === 2 && (
            <div className="onboard-card onboard-card-low">
              <div className="text-[11px] tracking-[0.3em] text-cyan-300 font-bold">POWER KEYS</div>
              <div className="mt-2 space-y-1.5 text-left">
                <div className="flex items-center gap-2.5 text-slate-200 text-sm">
                  <span className="onboard-ico text-fuchsia-300"><IcoBolt /></span>
                  <span><b className="text-white">NITRO</b> — hold <span className="key-cap">SHIFT</span> for a burst of speed. Drifting refills it.</span>
                </div>
                <div className="flex items-center gap-2.5 text-slate-200 text-sm">
                  <span className="onboard-ico text-amber-300"><IcoDrift /></span>
                  <span><b className="text-white">DRIFT</b> — hold <span className="key-cap">SPACE</span> while turning to slide. Builds nitro.</span>
                </div>
                <div className="flex items-center gap-2.5 text-slate-200 text-sm">
                  <span className="onboard-ico text-sky-300"><IcoBrake /></span>
                  <span><b className="text-white">BRAKE</b> — hold <span className="key-cap">S</span> to stop hard and swing the car around.</span>
                </div>
              </div>
              <button className="onboard-next mt-3" onClick={() => setOnboardStep(3)}>GOT IT →</button>
            </div>
          )}

          {/* desktop step 3 — your goal */}
          {!isTouch && onboardStep === 3 && (
            <div className="onboard-card">
              <div className="text-[11px] tracking-[0.3em] text-cyan-300 font-bold">YOUR GOAL</div>
              <div className="text-slate-200 text-sm mt-2 leading-relaxed text-left">
                • Take <b className="text-cyan-300">jobs</b> at the glowing garage beam — earn cash, level up<br />
                • All five districts are <b className="text-amber-300">open</b> — pick one on the map<br />
                • <b className="text-fuchsia-300">Map icon</b> = tactical view · pause sits top-center<br />
                • If the <b className="text-red-400">PATROL ★</b> light up… <b className="text-red-300">don't stop</b>
              </div>
              <button className="onboard-next mt-4" onClick={() => setOnboardStep(4)}>ALMOST THERE →</button>
            </div>
          )}

          {/* desktop step 4 — ready */}
          {!isTouch && onboardStep === 4 && (
            <div className="onboard-card items-center">
              <div className="text-2xl font-black text-white tracking-wide">READY?</div>
              <div className="text-slate-300 text-sm mt-1">The FIRST NIGHT guide will walk you through it, live.</div>
              <button
                className="onboard-next onboard-start mt-5"
                onClick={() => {
                  try { window.localStorage.setItem(ONBOARD_KEY, '1') } catch { /* ignore */ }
                  setOnboardStep(null)
                }}
              >
                CLICK TO START
              </button>
            </div>
          )}
        </div>
      )}

      {/* ================= PHOTO MODE ================= */}
      {screen === 'game' && photoMode && (
        <div className="absolute inset-0 z-30 pointer-events-none">
          <div className="absolute top-4 left-1/2 -translate-x-1/2 hud-panel text-[11px] text-slate-300 text-center">
            📸 PHOTO MODE — {isTouch ? 'drag to orbit' : 'drag to orbit · scroll to zoom'} · world is frozen
          </div>
          <div
            className="absolute bottom-4 left-1/2 -translate-x-1/2 flex items-center gap-2 pointer-events-auto"
            style={{ paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom))' }}
          >
            <button
              onClick={() => setPhotoFilter((f) => (f + 1) % PHOTO_FILTERS.length)}
              className="px-4 py-3 rounded-xl bg-slate-900/70 border border-cyan-500/50 text-cyan-200 text-xs font-bold tracking-widest hover:bg-slate-800/80"
            >
              FILTER: {PHOTO_FILTERS[photoFilter].name}
            </button>
            <button
              onClick={savePhoto}
              className="px-5 py-3 rounded-xl bg-cyan-500/25 border border-cyan-400 text-cyan-100 text-xs font-black tracking-widest hover:bg-cyan-400/35"
            >
              ⬇ SAVE
            </button>
            <button
              onClick={togglePhoto}
              className="px-4 py-3 rounded-xl bg-slate-900/70 border border-slate-600 text-slate-300 text-xs font-bold tracking-widest hover:bg-slate-800/80"
            >
              EXIT {isTouch ? '' : '(P)'}
            </button>
          </div>
        </div>
      )}

      {/* ================= PAUSE ================= */}
      {screen === 'game' && overlay === 'pause' && (
        <div
          className="absolute inset-0 z-40 bg-black/70 backdrop-blur-sm pause-overlay"
          onClick={() => setOverlay(null)} /* tap the dimmed background to resume */
        >
          <h2 className="text-4xl font-black text-white tracking-[0.3em] mb-8 shrink-0">PAUSED</h2>
          <div className="flex flex-col gap-3 w-64 shrink-0 menu-col" onClick={(e) => e.stopPropagation()}>
            <button onClick={() => setOverlay(null)} className="menu-btn menu-btn-primary btn-attend">RESUME</button>
            <button onClick={() => setOverlay('syndicate')} className="menu-btn border-cyan-400/60 text-cyan-200">👑 SYNDICATE &amp; HEISTS (L)</button>
            <button onClick={() => { setProgressTab('districts'); setOverlay('progress') }} className="menu-btn border-amber-400/60 text-amber-200">⚔️ DISTRICTS &amp; CREWS</button>
            <button onClick={() => setOverlay('shop')} className="menu-btn">GARAGE SHOP</button>
            <button onClick={() => setOverlay('help')} className="menu-btn">HOW TO PLAY</button>
            <button onClick={() => { setSettingsTab('graphics'); setOverlay('settings') }} className="menu-btn">SETTINGS</button>
            <button
              onClick={() => {
                // Full FTUE replay: clears both gates (tap-through onboarding
                // flag + in-game FIRST NIGHT tutorial) so every hand-guided
                // step can be re-verified on demand — QA shortcut.
                try { window.localStorage.removeItem(ONBOARD_KEY) } catch { /* ignore */ }
                saveRef.current.tutorialDone = false
                commit()
                setTutorialHidden(false)
                setObFallback(false)
                setOnboardStep(0)
                setOverlay(null)
              }}
              className="menu-btn"
            >
              REPLAY TUTORIAL
            </button>
            <button onClick={toggleMute} className="menu-btn">{save.muted ? 'UNMUTE' : 'MUTE'}</button>
            <button onClick={toggleCycle} className="menu-btn">ENVIRONMENT CYCLE: {save.autoCycle ? 'ON' : 'OFF'}</button>
            <button onClick={exportSave} className="menu-btn">EXPORT SAVE</button>
            <button onClick={() => fileRef.current?.click()} className="menu-btn">IMPORT SAVE</button>
            <input
              ref={fileRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) importSaveFile(f)
                e.target.value = ''
              }}
            />
            <button onClick={quitToMenu} className="menu-btn">QUIT TO MENU</button>
            <div className="text-center text-[10px] tracking-[0.2em] text-slate-500 pt-1 select-none">
              {GAME_VERSION} · build {BUILD_HASH} · {BUILD_TIME}
            </div>
          </div>
        </div>
      )}

      {/* ================= SETTINGS (BayDay parity — live over the game) =================
          Graphics/Audio/Controls tabs; brightness and quality preview instantly
          because the game keeps running behind this panel. Esc or ✕ closes. */}
      {screen === 'game' && overlay === 'settings' && (
        <div
          className="absolute inset-0 z-40 bg-black/60 backdrop-blur-sm overflow-y-auto settings-overlay"
          onClick={() => setOverlay(null)}
        >
          <div className="min-h-full flex items-center justify-center py-6 px-3" onClick={(e) => e.stopPropagation()}>
            <div className="w-full max-w-xl rounded-2xl border border-slate-600/60 bg-slate-950/90 shadow-[0_8px_60px_rgba(0,0,0,0.7)] overflow-hidden">
              <div className="flex items-center justify-between px-5 pt-4">
                <h2 className="text-xl font-black text-white tracking-[0.25em]">SETTINGS</h2>
                <button onClick={() => setOverlay(null)} className="text-slate-400 hover:text-white text-2xl leading-none px-2" aria-label="Close settings">✕</button>
              </div>
              <div className="flex gap-5 px-5 mt-3 border-b border-slate-700/60">
                {(['graphics', 'audio', 'controls'] as const).map((t) => (
                  <button
                    key={t}
                    onClick={() => setSettingsTab(t)}
                    className={`pb-2 text-sm font-bold tracking-[0.2em] uppercase transition-colors ${settingsTab === t ? 'text-fuchsia-400 border-b-2 border-fuchsia-500' : 'text-slate-400 hover:text-slate-200'}`}
                  >
                    {t}
                  </button>
                ))}
              </div>

              <div className="px-5 py-5 flex flex-col gap-5">
                {settingsTab === 'graphics' && (
                  <>
                    <div>
                      <div className="text-[11px] tracking-[0.2em] text-slate-400 mb-2">QUALITY PRESET</div>
                      <div className="flex gap-2">
                        {(['auto', 'low', 'medium', 'high'] as const).map((q) => (
                          <button
                            key={q}
                            onClick={() => updateSettings({ quality: q })}
                            className={`flex-1 py-2 rounded-lg text-xs font-bold tracking-widest uppercase border transition-colors ${
                              save.settings.quality === q
                                ? 'bg-fuchsia-500/20 border-fuchsia-500 text-fuchsia-300'
                                : 'border-slate-600 text-slate-400 hover:border-slate-400 hover:text-slate-200'
                            }`}
                          >
                            {q}
                          </button>
                        ))}
                      </div>
                      <p className="text-[11px] text-slate-500 mt-2">
                        Auto steps down if your machine can't hold the frame rate. Low cools hot laptops; High is the full neon look.
                      </p>
                    </div>
                    <div>
                      <div className="flex justify-between text-[11px] tracking-[0.2em] text-slate-400 mb-2">
                        <span>BRIGHTNESS</span>
                        <span className="text-slate-300">{Math.round(save.settings.brightness * 100)}%</span>
                      </div>
                      <input
                        type="range" min={60} max={140} step={5}
                        value={Math.round(save.settings.brightness * 100)}
                        onChange={(e) => updateSettings({ brightness: Number(e.target.value) / 100 })}
                        className="w-full accent-cyan-400"
                      />
                      <p className="text-[11px] text-slate-500 mt-2">Raise it if the night streets feel too dark — applies instantly.</p>
                    </div>
                  </>
                )}

                {settingsTab === 'audio' && (
                  <>
                    {([
                      ['MASTER VOLUME', 'masterVol'],
                      ['MUSIC', 'musicVol'],
                      ['SOUND EFFECTS', 'sfxVol'],
                    ] as const).map(([label, key]) => (
                      <div key={key}>
                        <div className="flex justify-between text-[11px] tracking-[0.2em] text-slate-400 mb-2">
                          <span>{label}</span>
                          <span className="text-slate-300">{Math.round(save.settings[key] * 100)}%</span>
                        </div>
                        <input
                          type="range" min={0} max={100} step={5}
                          value={Math.round(save.settings[key] * 100)}
                          onChange={(e) => updateSettings({ [key]: Number(e.target.value) / 100 })}
                          className="w-full accent-cyan-400"
                        />
                      </div>
                    ))}
                    <button onClick={toggleMute} className="menu-btn">{save.muted ? 'UNMUTE ALL' : 'MUTE ALL'}</button>
                  </>
                )}

                {settingsTab === 'controls' && (
                  <>
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] tracking-[0.2em] text-slate-400">CAMERA SHAKE</span>
                      <button
                        onClick={() => updateSettings({ camShake: !save.settings.camShake })}
                        className={`px-4 py-1.5 rounded-lg text-xs font-bold tracking-widest border transition-colors ${
                          save.settings.camShake
                            ? 'bg-cyan-500/20 border-cyan-500 text-cyan-300'
                            : 'border-slate-600 text-slate-400'
                        }`}
                      >
                        {save.settings.camShake ? 'ON' : 'OFF'}
                      </button>
                    </div>
                    {isTouch && (
                      <div>
                        <div className="text-[11px] tracking-[0.2em] text-slate-400 mb-2">TOUCH CONTROLS</div>
                        <div className="flex gap-2">
                          {(['joystick', 'buttons'] as const).map((c) => (
                            <button
                              key={c}
                              onClick={() => { if (save.controls !== c) toggleControls() }}
                              className={`flex-1 py-2 rounded-lg text-xs font-bold tracking-widest uppercase border transition-colors ${
                                save.controls === c
                                  ? 'bg-fuchsia-500/20 border-fuchsia-500 text-fuchsia-300'
                                  : 'border-slate-600 text-slate-400 hover:border-slate-400 hover:text-slate-200'
                              }`}
                            >
                              {c}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                    <div>
                      <div className="text-[11px] tracking-[0.2em] text-slate-400 mb-2">KEYBOARD</div>
                      <div className="grid grid-cols-2 gap-x-6 gap-y-1.5 text-xs text-slate-300">
                        <span><b className="text-cyan-300">W A S D</b> — drive / walk</span>
                        <span><b className="text-cyan-300">SHIFT</b> — nitro / sprint</span>
                        <span><b className="text-cyan-300">SPACE</b> — handbrake</span>
                        <span><b className="text-cyan-300">F</b> — exit / enter / jack</span>
                        <span><b className="text-cyan-300">E</b> — take job</span>
                        <span><b className="text-cyan-300">C</b> — camera</span>
                        <span><b className="text-cyan-300">M</b> — map</span>
                        <span><b className="text-cyan-300">B</b> — bullet time</span>
                        <span><b className="text-cyan-300">R</b> — back on road (unstick)</span>
                        <span><b className="text-cyan-300">H</b> — horn</span>
                        <span><b className="text-cyan-300">ESC</b> — pause</span>
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Host-requested pause (vplay.gg) — tap to resume */}
      {screen === 'game' && hostPaused && (
        <button
          onClick={() => {
            setHostPaused(false)
            engineRef.current?.setPaused(false)
            engineRef.current?.resumeAudio()
            VPlay.gameplayStart()
          }}
          className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-black/70 backdrop-blur-sm cursor-pointer"
        >
          <h2 className="text-3xl font-black text-white tracking-[0.3em] mb-3">PAUSED</h2>
          <p className="text-cyan-300 text-sm tracking-widest animate-pulse">TAP TO CONTINUE</p>
        </button>
      )}

      {/* ================= CITY MAP (CoD Mobile pattern) =================
          Tap the minimap (or the map icon) to expand. Touch: a large RIGHT-side
          panel — the game keeps running behind it and the map redraws live, so
          you can navigate while driving. Desktop: fullscreen modal (pauses). */}
      {overlay === 'syndicate' && screen === 'game' && (() => {
        const board = engineRef.current?.getSyndicateBoard()
        if (!board) return null
        const top10 = board.entries.slice(0, 10)
        const playerInTop10 = top10.some((e) => e.isPlayer)
        const playerRow = board.entries.find((e) => e.isPlayer)
        return (
          <div
            className="absolute inset-0 z-40 bg-black/75 backdrop-blur-md flex items-center justify-center p-4"
            onClick={() => setOverlay(null)}
          >
            <div
              className="w-full max-w-lg rounded-2xl border border-cyan-400/35 bg-slate-950/95 p-5 text-white shadow-2xl max-h-[88vh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-2 mb-4">
                <div>
                  <div className="text-[11px] uppercase tracking-[0.22em] text-cyan-300/80">Harbor Most Wanted · AI Bot Syndicate</div>
                  <h3 className="text-2xl font-black tracking-wider">RANK #{board.playerRank} <span className="text-sm font-bold text-slate-400">/ {board.totalCount}</span></h3>
                </div>
                <button onClick={() => setOverlay(null)} className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-bold tracking-wider">CLOSE</button>
              </div>

              <div className="grid grid-cols-2 gap-3 mb-4">
                <div className="rounded-xl border border-white/10 bg-white/5 p-3">
                  <div className="text-[10px] uppercase tracking-widest text-slate-400">Syndicate Rank</div>
                  <div className="text-lg font-black mt-0.5" style={{ color: board.rankInfo.badgeColor }}>{board.rankInfo.title}</div>
                  <div className="text-xs text-cyan-300 mt-0.5">+{board.rankInfo.payoutBonusPct}% Contract Payout Perk</div>
                </div>
                <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 p-3 flex flex-col justify-between">
                  <div>
                    <div className="text-[10px] uppercase tracking-widest text-amber-300/90">Tier {board.heistTier.tier} Vault Heist</div>
                    <div className="text-sm font-black text-white mt-0.5">{board.heistTier.name}</div>
                    <div className="text-[11px] text-amber-200/80">${board.heistTier.basePay.toLocaleString()} base · {board.heistTier.heatLabel}</div>
                  </div>
                  <button
                    onClick={() => {
                      engineRef.current?.startMission('heist')
                      setOverlay(null)
                    }}
                    className="mt-2 w-full py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs tracking-wider"
                  >
                    LAUNCH HEIST
                  </button>
                </div>
              </div>

              <div className="mb-4">
                <div className="text-[11px] uppercase tracking-widest text-slate-400 mb-2 flex justify-between">
                  <span>Session Ops · Auto-Pay Bonuses</span>
                  <span className="text-emerald-300 font-bold">{board.ops.filter((o) => o.done).length} / {board.ops.length} DONE</span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {board.ops.map((op) => (
                    <div
                      key={op.id}
                      className={`rounded-xl border p-2.5 flex flex-col justify-between ${op.done ? 'border-emerald-400/50 bg-emerald-500/15' : 'border-white/10 bg-white/5'}`}
                    >
                      <div>
                        <div className="text-xs font-black text-white leading-tight">{op.title}</div>
                        <div className="text-[10px] text-slate-300/80 mt-0.5 leading-snug">{op.desc}</div>
                      </div>
                      <div className={`mt-2 text-[11px] font-black tracking-wide ${op.done ? 'text-emerald-300' : 'text-amber-300'}`}>
                        {op.done ? '✓ PAID' : `+$${op.reward}`}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="text-[11px] uppercase tracking-widest text-slate-400 mb-2 flex justify-between">
                <span>Live Syndicate Standings (Bots + You)</span>
                <span>Bounties: {board.bountiesClaimed}</span>
              </div>
              <div className="flex flex-col gap-1.5">
                {top10.map((entry) => (
                  <div
                    key={entry.id}
                    className={`flex items-center justify-between px-3 py-1.5 rounded-lg text-xs ${entry.isPlayer ? 'bg-cyan-500/20 border border-cyan-400/60 font-bold' : 'bg-white/5 border border-white/5'}`}
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="w-6 text-slate-400 font-mono">#{entry.rank}</span>
                      <span className="w-2 h-2 rounded-full" style={{ background: entry.color }} />
                      <span className="text-white">{entry.handle}</span>
                      <span className="text-[10px] text-slate-400 uppercase">{entry.crew}</span>
                    </div>
                    <span className="font-mono text-cyan-200">${entry.score.toLocaleString()}</span>
                  </div>
                ))}
                {!playerInTop10 && playerRow && (
                  <div className="flex items-center justify-between px-3 py-1.5 rounded-lg text-xs bg-cyan-500/20 border border-cyan-400/60 font-bold mt-1">
                    <div className="flex items-center gap-2.5">
                      <span className="w-6 text-cyan-300 font-mono">#{playerRow.rank}</span>
                      <span className="w-2 h-2 rounded-full bg-cyan-400" />
                      <span className="text-white">{playerRow.handle}</span>
                      <span className="text-[10px] text-cyan-200 uppercase">{playerRow.crew}</span>
                    </div>
                    <span className="font-mono text-cyan-200">${playerRow.score.toLocaleString()}</span>
                  </div>
                )}
              </div>
              <div className="mt-3 text-[11px] text-slate-400 text-center">
                Ram or shoot cruising rival bosses to claim $600 Bounties · Press <span className="text-cyan-300 font-bold">L</span> anytime
              </div>
            </div>
          </div>
        )
      })()}

      {overlay === 'map' && screen === 'game' && (
        isTouch ? (
          <div className="absolute inset-0 z-40 pointer-events-none">
            <div
              className="absolute right-2 top-2 pointer-events-auto rounded-xl border border-slate-500/70 bg-slate-950/92 shadow-[0_8px_40px_rgba(0,0,0,0.6)] overflow-hidden"
              style={{ width: 'min(56vw, 72vh)' }}
            >
              <div className="flex items-center justify-between px-2 py-1 bg-slate-900/95 border-b border-slate-700">
                <span className="text-[10px] tracking-[0.25em] text-slate-300 font-bold">CITY MAP</span>
                <span className="text-[10px] font-bold text-cyan-200 tracking-widest">{hud?.clock ?? ''}</span>
                <button
                  onClick={() => setOverlay(null)}
                  className="text-slate-400 hover:text-white text-base leading-none px-1"
                  aria-label="Close map"
                >
                  ✕
                </button>
              </div>
              <canvas
                ref={tacMapRef}
                className="block w-full cursor-crosshair"
                style={{ aspectRatio: '1 / 1' }}
                onPointerDown={setDestFromMap}
              />
              <div className="flex gap-1 p-1.5 bg-slate-900/95 border-t border-slate-700 overflow-x-auto flex-nowrap" style={{ scrollbarWidth: 'none' }}>
                {engineRef.current?.getMapPois().map((poi) => (
                  <button
                    key={poi.id}
                    onClick={() => goPoi(poi)}
                    className={`shrink-0 px-2 py-1 rounded-full text-[10px] font-bold ${
                      poi.kind === 'garage' ? 'bg-emerald-600/90 text-white'
                      : poi.kind === 'job' ? 'bg-cyan-600/90 text-white'
                      : poi.kind === 'crew' ? 'bg-amber-600/90 text-white'
                      : poi.kind === 'service' ? 'bg-teal-600/90 text-white'
                      : 'bg-violet-700/90 text-white'
                    }`}
                  >
                    {poi.label}
                  </button>
                ))}
                <button onClick={() => { setProgressTab('districts'); setOverlay('progress') }} className="px-2 py-1 rounded-full bg-rose-700/90 text-white text-[10px] font-bold">
                  ⚔️ Crews {districtsOwned(save.crews)}/{CREWS.length}
                </button>
                {engineRef.current?.getDestination() && (
                  <button onClick={clearDest} className="px-2 py-1 rounded-full bg-pink-600/90 text-white text-[10px] font-bold">
                    ✕ CLEAR ROUTE
                  </button>
                )}
                <button
                  onClick={() => { engineRef.current?.resetToRoad(); setOverlay(null) }}
                  className="px-2 py-1 rounded-full bg-slate-600/90 text-white text-[10px] font-bold"
                  title="Free unstick — snap back onto the nearest road"
                >
                  ⟲ RESPAWN
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/80 backdrop-blur-sm">
            <div className="relative flex items-center justify-center w-full h-full p-3 sm:p-6">
              <canvas
                ref={tacMapRef}
                className="rounded-xl border border-slate-500/70 shadow-[0_0_60px_rgba(255,92,138,0.12)] cursor-crosshair"
                style={{ width: 'min(94vw, 86vh)', height: 'min(94vw, 86vh)' }}
                onPointerDown={setDestFromMap}
              />
              <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex flex-wrap items-center justify-center gap-2 px-3 py-2 rounded-xl bg-slate-950/90 border border-slate-600/80 max-w-[94vw]">
                <span className="text-[10px] tracking-[0.25em] text-slate-400">TAP MAP TO SET ROUTE</span>
                <span className="text-[10px] font-bold text-cyan-200 tracking-widest border border-cyan-400/40 rounded-full px-2 py-0.5">{hud?.clock ?? ''}</span>
                {engineRef.current?.getMapPois().map((poi) => (
                  <button
                    key={poi.id}
                    onClick={() => goPoi(poi)}
                    className={`px-3 py-1.5 rounded-full border text-xs font-bold ${
                      poi.kind === 'garage' ? 'border-emerald-400/70 text-emerald-200 hover:bg-emerald-400/20'
                      : poi.kind === 'job' ? 'border-cyan-400/70 text-cyan-200 hover:bg-cyan-400/20'
                      : poi.kind === 'crew' ? 'border-amber-400/70 text-amber-200 hover:bg-amber-400/20'
                      : poi.kind === 'service' ? 'border-teal-400/70 text-teal-200 hover:bg-teal-400/20'
                      : 'border-violet-400/70 text-violet-200 hover:bg-violet-400/20'
                    }`}
                  >
                    {poi.label}
                  </button>
                ))}
                <button onClick={() => { setProgressTab('districts'); setOverlay('progress') }} className="px-3 py-1.5 rounded-full border border-rose-400/70 text-rose-200 text-xs font-bold hover:bg-rose-400/20">
                  ⚔️ Crews {districtsOwned(save.crews)}/{CREWS.length}
                </button>
                {engineRef.current?.getDestination() && (
                  <button onClick={clearDest} className="px-3 py-1.5 rounded-full border border-pink-400/70 text-pink-200 text-xs font-bold hover:bg-pink-400/20">
                    ✕ CLEAR ROUTE
                  </button>
                )}
                <button
                  onClick={() => { engineRef.current?.resetToRoad(); setOverlay(null) }}
                  className="px-3 py-1.5 rounded-full border border-slate-400/70 text-slate-200 text-xs font-bold hover:bg-slate-400/20"
                  title="Free unstick — snap back onto the nearest road"
                >
                  ⟲ RESPAWN
                </button>
              </div>
              <button
                onClick={() => setOverlay(null)}
                className="absolute top-3 right-3 sm:top-5 sm:right-5 w-10 h-10 rounded-full bg-slate-900/80 border border-slate-600 text-slate-300 hover:text-white text-xl"
                aria-label="Close map"
              >
                ✕
              </button>
            </div>
          </div>
        )
      )}

      {/* ================= PROGRESS (trophies + districts) ================= */}
      {overlay === 'progress' && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/60 backdrop-blur-sm">
          <div className="w-[42rem] max-w-[92vw] max-h-[80vh] overflow-y-auto bg-slate-900/90 border border-cyan-500/30 rounded-2xl p-6 shadow-[0_0_60px_rgba(34,211,238,0.15)]">
            <div className="flex justify-between items-center mb-4">
              <h2 className="text-2xl font-black text-white tracking-widest">YOUR LEGEND</h2>
              <button onClick={() => setOverlay(null)} className="text-slate-400 hover:text-white text-xl">✕</button>
            </div>
            <div className="flex gap-2 mb-4">
              <button onClick={() => setProgressTab('trophies')} className={`shop-tab ${progressTab === 'trophies' ? 'shop-tab-on' : ''}`}>TROPHIES</button>
              <button onClick={() => setProgressTab('districts')} className={`shop-tab ${progressTab === 'districts' ? 'shop-tab-on' : ''}`}>DISTRICTS</button>
            </div>
            {progressTab === 'trophies' && (
              <>
                <div className="text-xs text-slate-400 mb-3">
                  {save.achievements.length}/{ACHIEVEMENTS.length} unlocked — each trophy pays a $150 bonus
                </div>
                <div className="grid sm:grid-cols-2 gap-2">
                  {ACHIEVEMENTS.map((a) => {
                    const got = save.achievements.includes(a.id)
                    return (
                      <div key={a.id} className={`rounded-lg border p-3 ${got ? 'border-amber-400/60 bg-amber-400/10' : 'border-slate-700 bg-slate-800/40 opacity-55'}`}>
                        <div className="flex items-center gap-2">
                          <span className="text-xl">{got ? a.icon : '🔒'}</span>
                          <span className={`font-bold text-sm ${got ? 'text-amber-300' : 'text-slate-400'}`}>{a.name}</span>
                        </div>
                        <div className="text-[11px] text-slate-400 mt-1">{a.desc}</div>
                      </div>
                    )
                  })}
                </div>
              </>
            )}
            {progressTab === 'districts' && (
              <>
                <div className="text-xs text-slate-400 mb-3">
                  All five districts are open. Each outer district is run by a rival crew — beat its {CREW_STEPS} challenges to take it
                  ({districtsOwned(save.crews)}/{CREWS.length} taken). A district you own pays +{Math.round(HOME_TURF_BONUS * 100)}% on every contract there.
                </div>
                <div className="flex flex-col gap-2">
                  {DISTRICTS.map((d) => {
                    const visited = save.districts.includes(d.id)
                    return (
                      <div key={d.id} className={`rounded-lg border p-3 flex items-center justify-between gap-3 ${visited ? 'border-cyan-400/60 bg-cyan-400/10' : 'border-slate-600 bg-slate-800/60'}`}>
                        <div className="min-w-0">
                          <div className={`font-bold text-sm ${visited ? 'text-cyan-300' : 'text-slate-200'}`}>
                            {d.name} {visited && <span className="text-[10px] text-emerald-400 ml-1">✓ VISITED</span>}
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5">{d.desc}</div>
                          {(() => {
                            const crew = crewFor(d.id)
                            if (!crew) return <div className="text-[11px] text-cyan-300/80 mt-1">Garage 97 — your home base</div>
                            const rep = crewRep(save.crews, d.id)
                            const owned = districtOwned(save.crews, d.id)
                            return (
                              <div className="mt-1.5 flex items-center gap-2 flex-wrap">
                                <span className="flex gap-1" aria-label={`${rep} of ${CREW_STEPS} challenges beaten`}>
                                  {Array.from({ length: CREW_STEPS }, (_, i) => (
                                    <span key={i} className="w-2.5 h-2.5 rounded-full border" style={{ borderColor: crew.color, background: i < rep ? crew.color : 'transparent' }} />
                                  ))}
                                </span>
                                <span className="text-[11px] font-bold" style={{ color: owned ? '#34d399' : crew.color }}>
                                  {owned ? '👑 YOURS — Home Turf bonus active' : `${crew.name} · boss ${crew.boss} · next: ${crew.steps[rep].title}`}
                                </span>
                              </div>
                            )
                          })()}
                        </div>
                        {screen === 'game' ? (
                          <div className="shrink-0 flex flex-col gap-1.5 items-stretch">
                            {crewFor(d.id) && !districtOwned(save.crews, d.id) && (
                              <button onClick={() => challengeCrew(d.id)} className="px-3 py-1.5 text-[11px] font-black tracking-wider border border-amber-400/80 text-amber-200 rounded-lg hover:bg-amber-400/15">
                                ⚔️ CHALLENGE {crewRep(save.crews, d.id) + 1}/{CREW_STEPS}
                              </button>
                            )}
                            <button onClick={() => goDistrict(d.id)} className="px-3 py-1.5 text-[11px] font-black tracking-wider border border-cyan-400/70 text-cyan-200 rounded-lg hover:bg-cyan-400/15">
                              DRIVE HERE
                            </button>
                          </div>
                        ) : (
                          <span className="shrink-0 text-[11px] font-bold text-emerald-400">{districtOwned(save.crews, d.id) ? 'YOURS' : 'OPEN'}</span>
                        )}
                      </div>
                    )
                  })}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ================= JOB BOARD ================= */}
      {screen === 'game' && overlay === 'jobs' && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/60 backdrop-blur-sm">
          <div className="w-[42rem] max-w-[92vw] bg-slate-900/90 border border-cyan-500/30 rounded-2xl p-6 shadow-[0_0_60px_rgba(34,211,238,0.15)]">
            <div className="flex justify-between items-center mb-5">
              <h2 className="text-2xl font-black text-white tracking-widest">JOB BOARD</h2>
              <button onClick={() => setOverlay(null)} className="text-slate-400 hover:text-white text-xl">✕</button>
            </div>
            <button
              onClick={() => { if (engineRef.current?.startDailyContract()) setOverlay(null) }}
              className="w-full mb-4 p-3 rounded-xl border border-amber-400/60 bg-gradient-to-r from-amber-500/15 to-fuchsia-500/10 hover:from-amber-500/25 text-left flex items-center justify-between gap-3"
            >
              <span>
                <span className="block text-amber-300 font-black tracking-widest text-sm">⭐ DAILY HARBOR CONTRACT</span>
                <span className="block text-xs text-slate-300 mt-0.5">One job a day, the same for every player. Your payout is your score — run it again to beat it.</span>
              </span>
              <span className="shrink-0 text-right text-xs font-bold text-amber-200">
                {save.daily.day === dailyKey() && save.daily.best > 0 ? <>BEST TODAY<br />${save.daily.best.toLocaleString()}</> : <>NOT RUN<br />TODAY</>}
              </span>
            </button>
            <button
              onClick={() => { if (engineRef.current?.startWeeklyRace()) setOverlay(null) }}
              className="w-full mb-4 p-3 rounded-xl border border-fuchsia-400/60 bg-gradient-to-r from-fuchsia-500/15 to-cyan-500/10 hover:from-fuchsia-500/25 text-left flex items-center justify-between gap-3"
            >
              <span>
                <span className="block text-fuchsia-300 font-black tracking-widest text-sm">🏁 WEEKLY HARBOR GP</span>
                <span className="block text-xs text-slate-300 mt-0.5">One race route a week, the same for every player. Fastest time wins — your best run races you as a ghost.</span>
              </span>
              <span className="shrink-0 text-right text-xs font-bold text-fuchsia-200">
                {save.weekly.key === weekKey() && save.weekly.best > 0 ? <>BEST<br />{save.weekly.best.toFixed(1)}s</> : <>NO TIME<br />YET</>}
              </span>
            </button>
            <div className="grid md:grid-cols-2 gap-4">
              <button
                onClick={() => { engineRef.current?.startMission('delivery'); setOverlay(null) }}
                className="job-card border-cyan-500/40 hover:border-cyan-300"
              >
                <div className="text-3xl mb-2">📦</div>
                <div className="text-lg font-bold text-cyan-300">Courier Run</div>
                <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                  Grab the package at the yellow beacon and deliver it before the clock dies. Pay scales with distance and speed.
                </p>
                <div className="text-emerald-400 text-sm font-bold mt-3">~$200–600 + XP</div>
              </button>
              <button
                onClick={() => { engineRef.current?.startMission('race'); setOverlay(null) }}
                className="job-card border-fuchsia-500/40 hover:border-fuchsia-300"
              >
                <div className="text-3xl mb-2">🏁</div>
                <div className="text-lg font-bold text-fuchsia-300">Harbor GP</div>
                <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                  8 gates across the city, 14 seconds each. Chain them fast — leftover time is pure profit. Nitro recommended.
                </p>
                <div className="text-emerald-400 text-sm font-bold mt-3">~$380+ + big XP</div>
              </button>
              <button
                onClick={() => { engineRef.current?.startMission('taxi'); setOverlay(null) }}
                className="job-card border-amber-500/40 hover:border-amber-300"
              >
                <div className="text-3xl mb-2">🚕</div>
                <div className="text-lg font-bold text-amber-300">Taxi Fare</div>
                <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                  A passenger is waiting at the beacon. Pick them up and get them there fast — the meter pays a speed tip on whatever time is left.
                </p>
                <div className="text-emerald-400 text-sm font-bold mt-3">~$250–550 + XP</div>
              </button>
              <button
                onClick={() => { engineRef.current?.startMission('getaway'); setOverlay(null) }}
                className="job-card border-red-500/40 hover:border-red-300"
              >
                <div className="text-3xl mb-2">🚨</div>
                <div className="text-lg font-bold text-red-300">Getaway Contract</div>
                <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                  The Patrol is already hunting you. No timer — just stay free and out of their grasp until the heat bleeds away. Busted means no pay.
                </p>
                <div className="text-emerald-400 text-sm font-bold mt-3">~$700 + big XP</div>
              </button>
              <button
                onClick={() => { engineRef.current?.startMission('heist'); setOverlay(null) }}
                disabled={save.level < 3}
                className={`job-card border-yellow-400/40 hover:border-yellow-200 ${save.level < 3 ? 'opacity-40 cursor-not-allowed' : ''}`}
              >
                <div className="text-3xl mb-2">🎯</div>
                <div className="text-lg font-bold text-yellow-300">Harbor Heist</div>
                <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                  The big one, in four moves: case the score, crack it on site, lose the Patrol heat spike, then fence the loot across town. The heat you survive raises the pay.
                </p>
                <div className="text-emerald-400 text-sm font-bold mt-3">{save.level < 3 ? '🔒 Unlocks at LVL 3' : '~$1,000+ × heat & cred'}</div>
              </button>
            </div>
            {hud?.mission && (
              <button
                onClick={() => { engineRef.current?.cancelMission(); setOverlay(null) }}
                className="mt-4 w-full py-2 border border-red-500/40 text-red-400 rounded hover:bg-red-500/10 text-sm"
              >
                Abandon current job ({hud.mission.name})
              </button>
            )}
          </div>
        </div>
      )}

      {/* ================= WEAPON WHEEL (hold TAB on foot) =================
          GTA radial selector: pointer picks a sector, releasing TAB equips.
          Clicking a sector equips immediately. */}
      {wheelOpen && screen === 'game' && (() => {
        const list = engineRef.current?.weaponsInfo() ?? []
        const N = Math.max(list.length, 1)
        return (
          <div
            className="absolute inset-0 z-40 flex items-center justify-center bg-black/40 backdrop-blur-[2px]"
            onPointerMove={(e) => {
              const r = e.currentTarget.getBoundingClientRect()
              const dx = e.clientX - r.left - r.width / 2
              const dy = e.clientY - r.top - r.height / 2
              if (Math.hypot(dx, dy) < 40) return
              const deg = ((Math.atan2(dy, dx) * 180) / Math.PI + 90 + 360) % 360
              const idx = Math.round(deg / (360 / N)) % N
              const id = list[idx]?.id
              if (id && id !== wheelHiRef.current) {
                wheelHiRef.current = id
                setWheelHi(id)
              }
            }}
            onClick={() => {
              const id = wheelHiRef.current
              if (id) engineRef.current?.equipWeapon(id)
              if (engineRef.current) engineRef.current.wheelOpen = false
              setWheelOpen(false)
            }}
          >
            <div className="relative w-[300px] h-[300px] select-none">
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
                {(() => {
                  const cur = list.find((w) => w.id === wheelHi) ?? list.find((w) => w.equipped)
                  return cur ? (
                    <>
                      <div className="text-3xl">{cur.icon}</div>
                      <div className="text-xs font-black tracking-widest text-white mt-1">{cur.name}</div>
                      <div className="text-[9px] text-slate-400 mt-0.5 max-w-[9rem]">{cur.owned ? cur.tag : `🔒 $${cur.price} — garage shop`}</div>
                    </>
                  ) : null
                })()}
                <div className="text-[8px] text-slate-500 mt-2 tracking-widest">RELEASE TAB TO EQUIP</div>
              </div>
              {list.map((w, i) => {
                const deg = -90 + i * (360 / N)
                const hi = wheelHi === w.id
                return (
                  <div
                    key={w.id}
                    className={`absolute left-1/2 top-1/2 w-16 h-16 -ml-8 -mt-8 rounded-full flex items-center justify-center text-2xl border-2 transition-all ${hi ? 'border-cyan-300 bg-cyan-400/20 shadow-[0_0_20px_rgba(34,211,238,0.5)]' : 'border-slate-600 bg-slate-900/80'} ${!w.owned ? 'opacity-40 grayscale' : ''}`}
                    style={{ transform: `rotate(${deg}deg) translate(115px) rotate(${-deg}deg)` }}
                  >
                    {w.icon}
                    {w.equipped && <span className="absolute -bottom-1 w-1.5 h-1.5 rounded-full bg-emerald-400" />}
                  </div>
                )
              })}
            </div>
          </div>
        )
      })()}

      {/* ================= PHONE (O) — GTA-style handset =================
          Remote jobs, car delivery and the contacts feed. Pauses the world
          like every modal overlay; Escape/O dismisses. */}
      {overlay === 'phone' && screen === 'game' && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/60 backdrop-blur-sm" onClick={() => setOverlay(null)}>
          <div
            className="w-[22rem] max-w-[92vw] rounded-[1.8rem] border border-slate-600 bg-slate-950/95 p-4 shadow-[0_0_50px_rgba(34,211,238,0.2)]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* status bar */}
            <div className="flex items-center justify-between border-b border-slate-800 px-2 pb-2">
              <span className="text-[10px] font-black tracking-[0.25em] text-slate-400">NIGHTHAWK OS</span>
              <span className="text-[10px] font-bold text-cyan-300">{hud?.clock ?? ''}</span>
              <button onClick={() => setOverlay(null)} className="text-slate-500 hover:text-white text-sm" aria-label="Close phone">✕</button>
            </div>

            {phoneApp === null && (
              <div className="grid grid-cols-4 gap-3 py-5">
                <button onClick={() => setPhoneApp('jobs')} className="rounded-2xl bg-cyan-600/20 border border-cyan-400/40 p-3 text-center hover:bg-cyan-600/30">
                  <div className="text-2xl">📋</div>
                  <div className="mt-1 text-[10px] font-black tracking-widest text-cyan-200">JOBS</div>
                </button>
                <button onClick={() => setPhoneApp('car')} className="rounded-2xl bg-emerald-600/20 border border-emerald-400/40 p-3 text-center hover:bg-emerald-600/30">
                  <div className="text-2xl">🚗</div>
                  <div className="mt-1 text-[10px] font-black tracking-widest text-emerald-200">MY CAR</div>
                </button>
                <button onClick={() => setPhoneApp('msgs')} className="relative rounded-2xl bg-amber-600/20 border border-amber-400/40 p-3 text-center hover:bg-amber-600/30">
                  <div className="text-2xl">✉️</div>
                  <div className="mt-1 text-[10px] font-black tracking-widest text-amber-200">MESSAGES</div>
                  {phoneMsgs.length > 0 && (
                    <span className="absolute -top-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-rose-500 text-[9px] font-black text-white">{Math.min(phoneMsgs.length, 9)}</span>
                  )}
                </button>
                <button onClick={() => setPhoneApp('props')} className="rounded-2xl bg-violet-600/20 border border-violet-400/40 p-3 text-center hover:bg-violet-600/30">
                  <div className="text-2xl">🏠</div>
                  <div className="mt-1 text-[10px] font-black tracking-widest text-violet-200">PROPERTY</div>
                </button>
              </div>
            )}

            {phoneApp === 'jobs' && (
              <div className="py-3">
                <button onClick={() => setPhoneApp(null)} className="mb-2 text-[10px] font-bold text-slate-400 hover:text-white">‹ BACK</button>
                {hud?.mission && (
                  <div className="mb-2 rounded-lg border border-rose-400/40 bg-rose-950/30 px-3 py-1.5 text-[10px] text-rose-200">
                    A job is running ({hud.mission.name}) — starting a new one abandons it.
                  </div>
                )}
                <div className="space-y-1.5">
                  {([
                    { kind: 'delivery', icon: '📦', label: 'Courier Run', pay: '~$200–600', cls: 'text-cyan-300' },
                    { kind: 'taxi', icon: '🚕', label: 'Taxi Fare', pay: '~$250–550', cls: 'text-amber-300' },
                    { kind: 'race', icon: '🏁', label: 'Harbor GP', pay: '~$380+', cls: 'text-pink-300' },
                    { kind: 'getaway', icon: '🚨', label: 'Getaway', pay: '~$700', cls: 'text-red-300' },
                    { kind: 'heist', icon: '🎯', label: 'Harbor Heist', pay: '~$1,000+', cls: 'text-yellow-300', locked: save.level < 3 },
                  ] as const).map((j) => (
                    <button
                      key={j.kind}
                      disabled={'locked' in j && j.locked}
                      onClick={() => { engineRef.current?.startMission(j.kind); setOverlay(null) }}
                      className={`flex w-full items-center justify-between rounded-xl border border-slate-700 bg-slate-900/80 px-3 py-2 text-left hover:border-slate-500 ${'locked' in j && j.locked ? 'opacity-40 cursor-not-allowed' : ''}`}
                    >
                      <span className="flex items-center gap-2">
                        <span className="text-lg">{j.icon}</span>
                        <span className={`text-xs font-black tracking-wider ${j.cls}`}>{j.label}</span>
                      </span>
                      <span className="text-[10px] font-bold text-emerald-400">{'locked' in j && j.locked ? '🔒 LVL 3' : j.pay}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {phoneApp === 'car' && (
              <div className="py-3">
                <button onClick={() => setPhoneApp(null)} className="mb-2 text-[10px] font-bold text-slate-400 hover:text-white">‹ BACK</button>
                <button
                  disabled={!hud?.onFoot}
                  onClick={() => { if (engineRef.current?.deliverCar()) setOverlay(null) }}
                  className={`flex w-full items-center justify-between rounded-xl border border-emerald-400/40 bg-emerald-950/30 px-3 py-2.5 text-left ${!hud?.onFoot ? 'opacity-40 cursor-not-allowed' : 'hover:bg-emerald-900/30'}`}
                >
                  <span className="flex items-center gap-2">
                    <span className="text-lg">🚗</span>
                    <span className="text-xs font-black tracking-wider text-emerald-200">DELIVER MY CAR</span>
                  </span>
                  <span className="text-[10px] font-bold text-slate-400">{hud?.onFoot ? 'VALET' : 'ON FOOT ONLY'}</span>
                </button>
                <button
                  onClick={() => { engineRef.current?.resetToRoad(); setOverlay(null) }}
                  className="mt-1.5 flex w-full items-center justify-between rounded-xl border border-slate-600 bg-slate-900/80 px-3 py-2.5 text-left hover:border-slate-500"
                >
                  <span className="flex items-center gap-2">
                    <span className="text-lg">⟲</span>
                    <span className="text-xs font-black tracking-wider text-slate-200">RESPAWN TO ROAD</span>
                  </span>
                  <span className="text-[10px] font-bold text-slate-400">FREE</span>
                </button>
              </div>
            )}

            {phoneApp === 'msgs' && (
              <div className="py-3">
                <button onClick={() => setPhoneApp(null)} className="mb-2 text-[10px] font-bold text-slate-400 hover:text-white">‹ BACK</button>
                <div className="space-y-1.5 max-h-56 overflow-y-auto">
                  {phoneMsgs.map((m, i) => (
                    <div key={i} className="rounded-xl border border-slate-800 bg-slate-900/80 px-3 py-2">
                      <div className="text-[10px] font-black tracking-widest text-amber-300">{m.from}</div>
                      <div className="mt-0.5 text-xs leading-snug text-slate-300">{m.text}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {phoneApp === 'props' && (
              <div className="py-3">
                <button onClick={() => setPhoneApp(null)} className="mb-2 text-[10px] font-bold text-slate-400 hover:text-white">‹ BACK</button>
                {(() => {
                  const props = engineRef.current?.safehousesInfo() ?? []
                  const owned = props.filter((p) => p.owned)
                  const income = owned.reduce((a, p) => a + p.income, 0)
                  return (
                    <>
                      <div className="mb-2 rounded-lg border border-violet-400/40 bg-violet-950/30 px-3 py-1.5 text-[10px] text-violet-200">
                        Portfolio: {owned.length}/{props.length} homes · ${income}/night · rent pays at each day rollover
                      </div>
                      <div className="space-y-1.5">
                        {props.map((p) => (
                          <div
                            key={p.id}
                            className={`flex items-center justify-between rounded-xl border px-3 py-2 ${p.owned ? 'border-emerald-400/40 bg-emerald-950/20' : 'border-slate-700 bg-slate-900/80'}`}
                          >
                            <div>
                              <div className={`text-xs font-black tracking-wider ${p.owned ? 'text-emerald-300' : 'text-violet-200'}`}>
                                {p.owned ? '🏠 ' : '🏷️ '}{p.name}
                              </div>
                              <div className="text-[10px] text-slate-500">{p.tag}</div>
                            </div>
                            <div className="text-right">
                              {p.owned ? (
                                <div className="text-[10px] font-bold text-emerald-400">OWNED · ${p.income}/night</div>
                              ) : (
                                <>
                                  <div className="text-[10px] font-bold text-amber-300">${p.price}</div>
                                  <div className="text-[9px] text-slate-500">earns ${p.income}/night</div>
                                </>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                      <div className="mt-2 text-[9px] text-slate-500 leading-snug">
                        Buy and sleep happen AT the door — drive to a gold glow and press U. Owned homes glow emerald. Sleeping wakes you at 08:00 with zero Patrol heat.
                      </div>
                    </>
                  )
                })()}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================= SHOP ================= */}
      {overlay === 'shop' && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/70 backdrop-blur-sm">
          <div className="shop-panel w-[52rem] max-w-[94vw] max-h-[86vh] overflow-y-auto bg-slate-900/95 border border-fuchsia-500/30 rounded-2xl p-6 shadow-[0_0_60px_rgba(232,121,249,0.15)]">
            <h2 className="shop-title text-2xl font-black text-white tracking-widest mb-1">GARAGE SHOP</h2>
            <div className="shop-head flex justify-between items-start mb-4">
              <div className="text-slate-400 text-xs pt-1">
                Balance: <span className="text-emerald-400 font-bold">${save.cash.toLocaleString()}</span> · Level {save.level}
                {vplay?.mode === 'vplay' && (
                  <span className="ml-3">VCoins: <span className="text-amber-300 font-bold">◈ {vcBalance.toLocaleString()}</span></span>
                )}
              </div>
              <button onClick={() => setOverlay(null)} className="text-slate-400 hover:text-white text-xl">✕</button>
            </div>

            {/* BANK TELLER — BayDay's ATM: move money deliberately. Carried cash
                is what fines bite; the bank is safe. Auto-deposit above $500
                on arrival still runs — this is the manual counter. */}
            <div className="w-full mb-4 p-4 rounded-xl border border-emerald-400/40 bg-emerald-950/30">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-emerald-300 font-black tracking-widest text-sm">🏦 HARBOR BANK — TELLER</div>
                  <div className="text-[11px] text-slate-400 mt-1">
                    On you <span className="text-emerald-300 font-bold">${save.cash.toLocaleString()}</span>
                    <span className="mx-1.5 text-slate-600">·</span>
                    Banked <span className="text-cyan-300 font-bold">${save.bank.toLocaleString()}</span>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[9px] tracking-widest text-slate-500 mr-0.5">DEPOSIT</span>
                  {[100, 500].map((amt) => (
                    <button key={`in${amt}`} onClick={() => bankMove('in', amt)} disabled={save.cash <= 0}
                      className="px-2.5 py-1 rounded-lg text-[11px] font-black border border-emerald-400/60 text-emerald-200 hover:bg-emerald-400/15 disabled:opacity-35">
                      +${amt}
                    </button>
                  ))}
                  <button onClick={() => bankMove('in', save.cash)} disabled={save.cash <= 0}
                    className="px-2.5 py-1 rounded-lg text-[11px] font-black border border-emerald-300 text-emerald-100 bg-emerald-500/15 hover:bg-emerald-400/25 disabled:opacity-35">
                    ALL
                  </button>
                  <span className="text-[9px] tracking-widest text-slate-500 ml-2 mr-0.5">WITHDRAW</span>
                  {[100, 500].map((amt) => (
                    <button key={`out${amt}`} onClick={() => bankMove('out', amt)} disabled={save.bank <= 0}
                      className="px-2.5 py-1 rounded-lg text-[11px] font-black border border-cyan-400/60 text-cyan-200 hover:bg-cyan-400/15 disabled:opacity-35">
                      −${amt}
                    </button>
                  ))}
                  <button onClick={() => bankMove('out', save.bank)} disabled={save.bank <= 0}
                    className="px-2.5 py-1 rounded-lg text-[11px] font-black border border-cyan-300 text-cyan-100 bg-cyan-500/15 hover:bg-cyan-400/25 disabled:opacity-35">
                    ALL
                  </button>
                </div>
              </div>
              <div className="text-[10px] text-slate-500 mt-2">Fines and repairs bite carried cash first — banked money is untouchable.</div>
            </div>

            {/* World Circuit (v2): broken-part repair — the named part, its live
                penalty, and a bill that grows the further from home you are.
                Driven by `save` (not `hud`) so the block disappears the instant
                the fix lands — hud freezes while the shop overlay pauses the loop. */}
            {save.breakdown && (() => {
              const b = breakdownById(save.breakdown)
              if (!b) return null
              const bdCost = engineRef.current?.breakdownCost() ?? 0
              const first = save.stats.repairs === 0
              return (
                <div className="shop-bd w-full mb-3 p-4 rounded-xl border border-red-400/50 bg-red-950/40">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="repair-title text-red-300 font-black tracking-widest">{b.icon} {b.name.toUpperCase()} — BROKEN</div>
                      <div className="repair-desc text-slate-400 text-xs mt-1 leading-relaxed">{b.desc}<br /><span className="text-orange-300/90 font-bold">{b.effect}</span></div>
                    </div>
                    <button
                      onClick={() => {
                        engineRef.current?.repair()
                        setSave({ ...saveRef.current })
                      }}
                      disabled={save.cash < (engineRef.current?.totalRepairCost() ?? Infinity)}
                      className="px-4 py-2 text-sm font-black border border-red-400 text-red-200 rounded-lg hover:bg-red-400/20 whitespace-nowrap disabled:opacity-40"
                    >
                      {first ? 'FIX — FREE' : `FIX — $${bdCost.toLocaleString()}`}
                    </button>
                  </div>
                  <div className="text-[10px] text-slate-500 mt-1.5">Your run is NOT reset — repair the part and keep driving the same city.</div>
                </div>
              )
            })()}

            {/* Body repair — visible the moment the car has any damage (save-driven,
                same reason as above: it must clear instantly on repair) */}
            {save.damage > 0 && (
              <div className="shop-repair w-full mb-5 p-4 rounded-xl border border-cyan-400/40 bg-cyan-500/10">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="repair-title text-cyan-300 font-black tracking-widest">🔧 BODY REPAIR</div>
                    <div className="repair-bar mt-2 w-56 max-w-full h-2 bg-slate-800 rounded-full overflow-hidden">
                      <div className={`h-full rounded-full ${save.damage > 80 ? 'bg-red-500' : save.damage > 50 ? 'bg-amber-400' : 'bg-cyan-400'}`} style={{ width: `${save.damage}%` }} />
                    </div>
                    <div className="repair-desc text-slate-400 text-xs mt-1">Damage {save.damage}% — a clean body turns heads again</div>
                  </div>
                  <button
                    onClick={() => {
                      engineRef.current?.repair()
                      setSave({ ...saveRef.current })
                    }}
                    disabled={save.cash < (engineRef.current?.repairCost() ?? Infinity)}
                    className="px-4 py-2 text-sm font-black border border-cyan-400 text-cyan-200 rounded-lg hover:bg-cyan-400/20 whitespace-nowrap disabled:opacity-40"
                  >
                    {(engineRef.current?.repairCost() ?? 0) === 0 ? 'REPAIR — FREE' : `REPAIR — $${(engineRef.current?.repairCost() ?? 0).toLocaleString()}`}
                  </button>
                </div>
              </div>
            )}

            {/* Harbor Pass banner */}
            {isOwned(HARBOR_PASS_ID) ? (
              <div className="shop-pass w-full mb-5 p-3 rounded-xl border border-emerald-400/40 bg-emerald-500/10 text-emerald-300 text-sm text-center">
                🔓 HARBOR PASS owned — all premium content unlocked
              </div>
            ) : vplay?.mode === 'vplay' ? (
              <div className="shop-pass w-full mb-5 p-4 rounded-xl border border-amber-400/50 bg-gradient-to-r from-amber-500/15 to-fuchsia-500/15">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="shop-pass-title text-amber-300 font-black tracking-widest">HARBOR PASS</div>
                    <div className="shop-pass-desc text-slate-300 text-xs mt-1">Unlocks all {HARBOR_PASS_ITEMS.length} premium cars and environments (Ghost, Royal, Solar, Oni, Sakura Dusk, Acid Rain) in one go.</div>
                  </div>
                  <button
                    onClick={() => buyVc(HARBOR_PASS_ID, HARBOR_PASS_ID)}
                    disabled={passPrice == null}
                    className="px-4 py-2 text-sm font-black border border-amber-400 text-amber-200 rounded-lg hover:bg-amber-400/20 whitespace-nowrap disabled:opacity-40"
                  >
                    ◈ {passPrice != null ? passPrice.toLocaleString() : '—'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="shop-pass w-full mb-5 p-4 rounded-xl border border-amber-400/50 bg-gradient-to-r from-amber-500/15 to-fuchsia-500/15">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="shop-pass-title text-amber-300 font-black tracking-widest">HARBOR PASS</div>
                    <div className="shop-pass-desc text-slate-300 text-xs mt-1">Unlocks all premium cars and environments with one purchase on vplay.gg.</div>
                  </div>
                  <button
                    onClick={() => VPlay.openOnVplay()}
                    className="px-4 py-2 text-sm font-black border border-amber-400 text-amber-200 rounded-lg hover:bg-amber-400/20 whitespace-nowrap"
                  >
                    UNLOCK ON VPLAY.GG
                  </button>
                </div>
              </div>
            )}

            {/* Tabs */}
            <div className="shop-tabs flex gap-2 mb-4 flex-wrap">
              <button onClick={() => setShopTab('skins')} className={`shop-tab ${shopTab === 'skins' ? 'shop-tab-on' : ''}`}>CARS &amp; PAINT</button>
              <button onClick={() => setShopTab('garage')} className={`shop-tab ${shopTab === 'garage' ? 'shop-tab-on' : ''}`}>🏁 MY GARAGE</button>
              <button onClick={() => setShopTab('themes')} className={`shop-tab ${shopTab === 'themes' ? 'shop-tab-on' : ''}`}>CITY THEMES</button>
              <button onClick={() => setShopTab('upgrades')} className={`shop-tab ${shopTab === 'upgrades' ? 'shop-tab-on' : ''}`}>UPGRADES</button>
              <button onClick={() => setShopTab('weapons')} className={`shop-tab ${shopTab === 'weapons' ? 'shop-tab-on' : ''}`}>⚔️ WEAPONS</button>
            </div>

            {/* MY GARAGE — BayDay-style collection: every car in the game,
                owned ones fully lit with handling stats, locked ones
                silhouetted with their price. Tap an owned car to drive it. */}
            {shopTab === 'garage' && (() => {
              const ownedCount = SKINS.filter((s) => owned(s.id)).length
              const bar = (label: string, v: number) => (
                <div className="flex items-center gap-1.5">
                  <span className="text-[8px] tracking-widest text-slate-500 w-9">{label}</span>
                  <div className="h-1 flex-1 rounded-full bg-slate-700 overflow-hidden">
                    <div className="h-full rounded-full bg-cyan-400" style={{ width: `${Math.round(Math.min(1, v / 1.3) * 100)}%` }} />
                  </div>
                </div>
              )
              return (
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <div className="text-xs text-slate-400 tracking-widest">COLLECTED <span className="text-cyan-300 font-black">{ownedCount} / {SKINS.length}</span></div>
                    <div className="h-1.5 w-40 max-w-[40%] rounded-full bg-slate-700 overflow-hidden">
                      <div className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-fuchsia-400" style={{ width: `${Math.round((ownedCount / SKINS.length) * 100)}%` }} />
                    </div>
                  </div>
                  <div className="grid md:grid-cols-3 grid-cols-2 gap-3">
                    {SKINS.map((item) => {
                      const f = feelForSkin(item)
                      const isOwn = owned(item.id)
                      const isEq = save.skin === item.id
                      const locked = !isOwn
                      return (
                        <div
                          key={item.id}
                          onClick={() => { setShowSkinId(item.id); if (isOwn && !isEq) equipItem(item.id) }}
                          className={`rounded-xl border p-3 flex flex-col transition-all cursor-pointer ${
                            isEq ? 'border-cyan-400 bg-cyan-500/10 shadow-[0_0_18px_rgba(34,211,238,0.25)]'
                            : isOwn ? 'border-slate-600 bg-slate-800/80 hover:border-cyan-400/60'
                            : 'border-slate-800 bg-slate-900/70 opacity-55 hover:opacity-80'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <div className="w-8 h-8 rounded-lg border border-white/15" style={{ background: `#${item.body.toString(16).padStart(6, '0')}`, boxShadow: locked ? 'none' : `0 0 10px #${item.glow.toString(16).padStart(6, '0')}` }} />
                            {isEq && <span className="text-[9px] font-black tracking-widest text-cyan-300 border border-cyan-400/60 rounded-full px-2 py-0.5">DRIVING</span>}
                            {locked && <span className="text-[9px] font-black tracking-widest text-slate-500">🔒 {item.earned ? 'EARN IT' : item.premium ? 'VPLAY' : item.minLevel > save.level ? `LVL ${item.minLevel}` : `$${item.price.toLocaleString()}`}</span>}
                          </div>
                          <div className={`font-black tracking-wide mt-2 text-sm ${locked ? 'text-slate-500' : 'text-white'}`}>{item.name}</div>
                          <div className="mt-2 space-y-1">
                            {bar('TOP', f.top)}
                            {bar('ACCEL', f.accel)}
                            {bar('GRIP', f.grip)}
                            {bar('DRIFT', f.drift)}
                          </div>
                          <div className={`text-[10px] mt-2 flex-1 ${locked ? 'text-slate-600' : 'text-slate-400'}`}>{item.desc}</div>
                          {isOwn && !isEq && <div className="mt-2 text-center text-[10px] font-black tracking-widest text-cyan-300/90 border border-cyan-400/40 rounded-lg py-1">TAP TO DRIVE</div>}
                        </div>
                      )
                    })}
                  </div>
                </div>
              )
            })()}

            {shopTab === 'skins' && (
              <ShowroomPanel skin={getSkin(showSkinId ?? save.skin)} />
            )}

            {shopTab === 'upgrades' && (
              <div className="grid md:grid-cols-3 gap-3 mb-1">
                {UPGRADES.map((u) => {
                  const lv = save.upgrades[u.id] ?? 0
                  const maxed = lv >= u.max
                  const price = maxed ? null : u.prices[lv]
                  return (
                    <div key={u.id} className="rounded-xl border border-cyan-400/25 bg-slate-800/70 p-4 flex flex-col">
                      <div className="text-3xl">{u.icon}</div>
                      <div className="text-white font-black tracking-wide mt-2">{u.name}</div>
                      <div className="text-slate-400 text-xs mt-1 flex-1">{u.desc}</div>
                      {/* level pips */}
                      <div className="flex gap-1.5 mt-3">
                        {Array.from({ length: u.max }, (_, i) => (
                          <div key={i} className={`h-1.5 flex-1 rounded-full ${i < lv ? 'bg-cyan-400 shadow-[0_0_8px_rgba(34,211,238,0.8)]' : 'bg-slate-700'}`} />
                        ))}
                      </div>
                      <button
                        onClick={() => buyUpgrade(u.id)}
                        disabled={maxed || (price != null && save.cash < price)}
                        className="mt-3 w-full py-2 rounded-lg text-sm font-black border border-emerald-400 text-emerald-300 hover:bg-emerald-400/15 disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        {maxed ? 'MAXED OUT' : `BUY Lv${lv + 1} — $${price!.toLocaleString()}`}
                      </button>
                    </div>
                  )
                })}
              </div>
            )}

            {shopTab === 'weapons' && (
              <div>
                <div className="text-[10px] text-slate-500 mb-3 leading-snug">
                  On-foot gear for the weapon wheel — hold <b className="text-slate-300">TAB</b> on foot to pick, <b className="text-slate-300">G</b> swings. Reach and knock grow with the weapon; swings get slower.
                </div>
                <div className="grid md:grid-cols-2 gap-3 mb-1">
                  {(engineRef.current?.weaponsInfo() ?? []).map((w) => (
                    <div key={w.id} className={`rounded-xl border p-4 flex flex-col ${w.equipped ? 'border-emerald-400/60 bg-emerald-950/20' : 'border-cyan-400/25 bg-slate-800/70'}`}>
                      <div className="flex items-center justify-between">
                        <div className="text-3xl">{w.icon}</div>
                        {w.equipped && <span className="text-[9px] font-black tracking-widest text-emerald-300 border border-emerald-400/60 rounded-full px-2 py-0.5">EQUIPPED</span>}
                      </div>
                      <div className="text-white font-black tracking-wide mt-2">{w.name}</div>
                      <div className="text-slate-400 text-xs mt-1 flex-1">{w.tag}</div>
                      {w.owned ? (
                        <button
                          onClick={() => engineRef.current?.equipWeapon(w.id)}
                          disabled={w.equipped}
                          className="mt-3 w-full py-2 rounded-lg text-sm font-black border border-cyan-400 text-cyan-300 hover:bg-cyan-400/15 disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          {w.equipped ? 'IN HAND' : 'EQUIP'}
                        </button>
                      ) : (
                        <button
                          onClick={() => buyWeaponApp(w.id)}
                          disabled={save.cash + save.bank < w.price}
                          className="mt-3 w-full py-2 rounded-lg text-sm font-black border border-emerald-400 text-emerald-300 hover:bg-emerald-400/15 disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          BUY — ${w.price.toLocaleString()}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="grid md:grid-cols-3 gap-3">
              {shopTab === 'skins' && SKINS.map((item: Skin) => (
                <ShopCard
                  key={item.id}
                  name={item.name}
                  desc={item.desc}
                  swatch={item.body}
                  glow={item.glow}
                  price={item.price}
                  premium={item.premium}
                  earned={item.earned}
                  minLevel={item.minLevel}
                  isOwned={owned(item.id)}
                  isEquipped={save.skin === item.id}
                  level={save.level}
                  standalone={vplay?.mode !== 'vplay'}
                  vcPrice={vcPriceOf(item)}
                  onBuy={() => buyItem(item.id, item.price, item.premium, item.minLevel)}
                  onBuyVc={item.vcId ? () => buyVc(item.id, item.vcId!) : undefined}
                  onEquip={() => equipItem(item.id)}
                  onSelect={() => setShowSkinId(item.id)}
                />
              ))}
              {shopTab === 'themes' && THEMES.map((item: Theme) => (
                <ShopCard
                  key={item.id}
                  name={item.name}
                  desc={item.desc}
                  swatch={item.fog}
                  glow={item.moon}
                  price={item.price}
                  premium={item.premium}
                  minLevel={1}
                  isOwned={owned(item.id)}
                  isEquipped={save.theme === item.id}
                  level={save.level}
                  standalone={vplay?.mode !== 'vplay'}
                  vcPrice={vcPriceOf(item)}
                  preview={<ThemePreview theme={item} />}
                  onBuy={() => buyItem(item.id, item.price, item.premium, 1)}
                  onBuyVc={item.vcId ? () => buyVc(item.id, item.vcId!) : undefined}
                  onEquip={() => equipItem(item.id)}
                />
              ))}
            </div>
            <p className="text-slate-600 text-[11px] mt-5 text-center">
              {vplay?.mode === 'vplay'
                ? 'Green buttons use earned cash · ◈ prices are VCoins — purchases are confirmed by vplay.gg'
                : 'Green buttons use earned cash · Premium items unlock on vplay.gg'}
            </p>
          </div>
        </div>
      )}


      {/* ================= HELP — interactive guide (AAA-style FTUE) ================= */}
      {overlay === 'help' && <HowToPlay isTouch={isTouch} onClose={() => setOverlay(null)} />}

      {/* Mobile portrait: no "rotate your device" wall — the root div above is
          already CSS-rotated into landscape, so the game just launches. */}
    </div>
  )
}

// ---------- Guide hand — the strategy-game style cartoon pointer that
// SHOWS each action over the live controls during the mobile FTUE ----------
function GuideHand({ variant, style }: { variant: 'push' | 'swipe' | 'tap' | 'point'; style?: React.CSSProperties }) {
  return (
    <div className={`ghand ghand-${variant}`} style={style}>
      {variant === 'tap' && <div className="ghand-ripple" />}
      <svg viewBox="0 0 64 64" aria-hidden>
        {/* cartoon glove — rounded palm, finger bumps along the top edge and a
            side thumb, so the silhouette can only read as a friendly hand */}
        {/* side thumb (left) */}
        <ellipse cx="13" cy="38" rx="6.5" ry="4.6" fill="#f8fafc" stroke="#0f172a" strokeWidth="2.4" transform="rotate(-30 13 38)" />
        {/* palm */}
        <rect x="16" y="28" width="32" height="26" rx="12" fill="#f8fafc" stroke="#0f172a" strokeWidth="2.4" />
        {/* four finger bumps along the top of the palm */}
        <circle cx="21" cy="28" r="4.6" fill="#f8fafc" stroke="#0f172a" strokeWidth="2.2" />
        <circle cx="29" cy="27" r="4.6" fill="#f8fafc" stroke="#0f172a" strokeWidth="2.2" />
        <circle cx="37" cy="27" r="4.6" fill="#f8fafc" stroke="#0f172a" strokeWidth="2.2" />
        <circle cx="44.5" cy="28" r="4.4" fill="#f8fafc" stroke="#0f172a" strokeWidth="2.2" />
        {/* index finger — raised and gently angled, clearly coming off the palm */}
        <g transform="rotate(8 21 29)">
          <rect x="17.5" y="8" width="8.6" height="22" rx="4.3" fill="#f8fafc" stroke="#0f172a" strokeWidth="2.4" />
        </g>
        {/* wrist cuff */}
        <rect x="20" y="51" width="24" height="8" rx="3.5" fill="#22d3ee" stroke="#155e75" strokeWidth="2.2" />
      </svg>
    </div>
  )
}

// ---------- On-screen touch button (mobile controls) ----------
function TouchBtn(props: {
  engine: GameEngine | null
  label: React.ReactNode
  aria?: string
  hold?: string // key fed to the engine while pressed
  tap?: string // one-shot action fired on press
  small?: boolean
  wide?: boolean
  tall?: boolean
  mash?: boolean
  variant?: 'nitro' | 'drift' | 'pedal'
  /** nitro state: fully charged (pulses) and/or currently firing (hard glow) */
  ready?: boolean
  lit?: boolean
}) {
  const cls = `touch-btn${props.variant ? ` touch-btn-${props.variant}` : ''}${props.small ? ' touch-btn-sm' : ''}${props.wide ? ' touch-btn-wide' : ''}${props.tall ? ' touch-btn-tall' : ''}${props.mash ? ' touch-btn-mash' : ''}${props.ready && props.variant === 'nitro' ? ' ready' : ''}${props.lit && props.variant === 'nitro' ? ' lit' : ''}`
  const start = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault()
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      /* pointer capture unsupported — hold still works, just drift-sensitive */
    }
    if (!props.engine) return
    if (props.hold) props.engine.touchDown(props.hold)
    if (props.tap) props.engine.touchTap(props.tap)
  }
  const end = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault()
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
    } catch {
      /* ignore */
    }
    if (props.engine && props.hold) props.engine.touchUp(props.hold)
  }
  return (
    <button
      className={cls}
      aria-label={props.aria}
      onPointerDown={start}
      onPointerUp={end}
      onPointerLeave={end}
      onPointerCancel={end}
      onContextMenu={(e) => e.preventDefault()}
    >
      {props.label}
    </button>
  )
}

// ---------- Clean white HUD icons (CoD-mobile style — icons, not emoji) ----------
function Ico({ d, children, filled = true }: { d?: string; children?: React.ReactNode; filled?: boolean }) {
  return (
    <svg className="btn-ico" viewBox="0 0 24 24" aria-hidden="true">
      {d && <path d={d} fill={filled ? 'currentColor' : 'none'} stroke={filled ? 'none' : 'currentColor'} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />}
      {children}
    </svg>
  )
}
const IcoBolt = () => <Ico d="M13 2 4.6 13.4h5.8L9.6 22l8.4-11.4h-5.8L13 2z" />
const IcoDrift = () => <Ico d="M6.5 3.5c-2.2 5-2.2 12 0 17M12 3.5c-2.2 5-2.2 12 0 17M17.5 3.5c-2.2 5-2.2 12 0 17" filled={false} />
const IcoBrake = () => (
  <Ico>
    <circle cx="12" cy="12" r="8.6" fill="none" stroke="currentColor" strokeWidth="2.4" />
    <circle cx="12" cy="12" r="3.1" fill="currentColor" />
  </Ico>
)
const IcoMap = () => <Ico d="M9 3 3 5.4v15.2L9 18.2l6 2.4 6-2.4V3.2L15 5.6 9 3zm0 .2v15m6-12.4v15" filled={false} />
const IcoHorn = () => (
  <Ico>
    <path d="M4 9.2v5.6h3.6L13 19.4V4.6L7.6 9.2H4z" fill="currentColor" />
    <path d="M16.4 8.6a5 5 0 0 1 0 6.8M19 6a8.6 8.6 0 0 1 0 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
  </Ico>
)
const IcoPause = () => <Ico d="M7 4.5h3.6v15H7zM13.4 4.5H17v15h-3.6z" />
const IcoCam = () => (
  <Ico>
    <path d="M8.6 6.4 10 4.5h4l1.4 1.9H19a1.6 1.6 0 0 1 1.6 1.6v9.4A1.6 1.6 0 0 1 19 19H5a1.6 1.6 0 0 1-1.6-1.6V8A1.6 1.6 0 0 1 5 6.4h3.6z" fill="currentColor" />
    <circle cx="12" cy="12.6" r="3.6" fill="rgba(6,10,22,0.55)" />
  </Ico>
)
const IcoReset = () => (
  <Ico>
    <path d="M20.4 12a8.4 8.4 0 1 1-2.5-6" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" />
    <path d="M20.7 3.4v5h-5" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" />
  </Ico>
)
const IcoMash = () => <Ico d="M12 1.8l1.9 5.3 5.3-1.9-2.9 4.5 4.9 2.2-5.9 2.6 2.9 4.8-5.3-2.1L12 22.2l-1.9-4-5.3 2.1 2.9-4.8L2.8 13l4.9-2.2-2.9-4.5 5.3 1.9L12 1.8z" />

// ---------- Virtual joystick (MOB-1) ----------
// Floating analog stick: push forward = gas, pull back = brake/reverse,
// left/right = steering. Pointer capture keeps the hold through thumb drift.
/** Call of Duty-style swipe steering: the right half of the screen is a drag
    surface — the car turns WHILE the finger moves, exactly like aiming in CoD
    Mobile. A fast flick throws the car into the turn, a slow drag eases it,
    and a held-still finger goes straight. The joystick keeps throttle; the
    right thumb owns direction. Sits below the on-screen buttons so touches
    that start on a button never steer. */
/** Upright phones show the whole game CSS-rotated 90° clockwise, but pointer
    events stay in screen space. Game-frame x is the screen's y, and game-frame
    y is the screen's -x — without this the joystick read "push up" as "steer
    right" and swipes steered with the wrong axis. */
function toGameDelta(sx: number, sy: number, rotated: boolean): [number, number] {
  return rotated ? [sy, -sx] : [sx, sy]
}

function SwipeSteerZone({ engine, enabled, rotated }: { engine: GameEngine | null; enabled: boolean; rotated: boolean }) {
  const [active, setActive] = useState(false)
  const lastX = useRef(0)
  const mag = useRef(0)
  const sign = useRef(1)
  const trackRef = useRef<HTMLDivElement | null>(null)
  const fillRef = useRef<HTMLDivElement | null>(null)

  // Indicator decay runs on rAF and writes styles directly — no re-renders.
  useEffect(() => {
    if (!enabled) return
    let raf = 0
    const tick = () => {
      mag.current *= 0.8
      const el = trackRef.current
      const f = fillRef.current
      if (el && f) {
        if (mag.current < 0.04) {
          el.style.opacity = '0'
        } else {
          el.style.opacity = '1'
          f.style.width = `${Math.min(100, mag.current * 100)}%`
          f.style.left = sign.current >= 0 ? '50%' : ''
          f.style.right = sign.current < 0 ? '50%' : ''
        }
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [enabled])

  const end = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!active) return
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
    } catch {
      /* ignore */
    }
    setActive(false)
    engine?.touchSwipeSteer(null)
  }
  if (!enabled) return null
  return (
    <>
      <div
        className="swipe-zone"
        onPointerDown={(e) => {
          e.preventDefault()
          try {
            e.currentTarget.setPointerCapture(e.pointerId)
          } catch {
            /* pointer capture unsupported */
          }
          lastX.current = rotated ? e.clientY : e.clientX
          setActive(true)
        }}
        onPointerMove={(e) => {
          if (!active) return
          const x = rotated ? e.clientY : e.clientX
          const dx = x - lastX.current
          lastX.current = x
          if (Math.abs(dx) < 0.5) return
          engine?.touchSwipeDelta(dx)
          if (Math.abs(dx) > 1) sign.current = Math.sign(dx)
          mag.current = Math.min(1, mag.current + Math.abs(dx) / 16)
        }}
        onPointerUp={end}
        onPointerCancel={end}
        onContextMenu={(e) => e.preventDefault()}
      />
      <div className="steer-indicator" ref={trackRef} style={{ opacity: 0 }} aria-hidden="true">
        <div className="steer-indicator-track">
          <div className="steer-indicator-fill" ref={fillRef} />
        </div>
      </div>
    </>
  )
}

function Joystick({ engine, rotated }: { engine: GameEngine | null; rotated: boolean }) {
  const R = 44
  const DEADZONE = 0.1
  const [knob, setKnob] = useState({ x: 0, y: 0, active: false })
  const apply = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const cx = rect.left + rect.width / 2
    const cy = rect.top + rect.height / 2
    let [dx, dy] = toGameDelta(e.clientX - cx, e.clientY - cy, rotated)
    const len = Math.hypot(dx, dy)
    if (len > R) {
      dx = (dx / len) * R
      dy = (dy / len) * R
    }
    setKnob({ x: dx, y: dy, active: true })
    // Radial deadzone + smooth progressive curve (preserves exact left/right polarity)
    const norm = Math.min(1, len / R)
    if (norm <= DEADZONE) {
      engine?.touchAnalog(0, 0)
      return
    }
    const remapped = (norm - DEADZONE) / (1 - DEADZONE)
    const curved = 0.55 * remapped + 0.45 * remapped * remapped
    const nx = len > 1e-4 ? (dx / len) * curved : 0
    const ny = len > 1e-4 ? (-dy / len) * curved : 0
    engine?.touchAnalog(nx, ny)
  }
  const release = (e: React.PointerEvent<HTMLDivElement>) => {
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
    } catch {
      /* ignore */
    }
    setKnob({ x: 0, y: 0, active: false })
    engine?.touchAnalog(null, null)
  }
  return (
    <div
      className="joy-base pointer-events-auto touch-none select-none"
      onPointerDown={(e) => {
        e.preventDefault()
        try {
          e.currentTarget.setPointerCapture(e.pointerId)
        } catch {
          /* pointer capture unsupported */
        }
        apply(e)
      }}
      onPointerMove={(e) => {
        if (knob.active) apply(e)
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div
        className="joy-knob"
        style={{
          transform: `translate(${knob.x}px, ${knob.y}px)${knob.active ? ' scale(1.06)' : ''}`,
          transition: knob.active ? 'none' : 'transform 90ms cubic-bezier(0.22, 1, 0.36, 1)',
          boxShadow: knob.active ? '0 0 14px rgba(34, 211, 238, 0.55)' : undefined,
        }}
      />
      {/* gamepad-style direction chevrons around the rim */}
      <svg className="joy-chev joy-chev-n" viewBox="0 0 10 6" aria-hidden="true"><path d="M5 0l5 6H0z" fill="currentColor" /></svg>
      <svg className="joy-chev joy-chev-s" viewBox="0 0 10 6" aria-hidden="true"><path d="M5 6L0 0h10z" fill="currentColor" /></svg>
      <svg className="joy-chev joy-chev-w" viewBox="0 0 6 10" aria-hidden="true"><path d="M0 5l6-5v10z" fill="currentColor" /></svg>
      <svg className="joy-chev joy-chev-e" viewBox="0 0 6 10" aria-hidden="true"><path d="M6 5L0 0v10z" fill="currentColor" /></svg>
    </div>
  )
}


// ---------- Touch-aware tutorial text (mobile shows touch controls, not keys) ----------
/** Rolling mechanical-counter speed: each digit is a 0-9 column that springs
    into place when the speed changes — small, fixed width, no layout shift. */
function SpeedDigits({ value, boosting }: { value: number; boosting: boolean }) {
  const digits = String(Math.min(Math.max(Math.round(value), 0), 999)).padStart(3, '0').slice(-3).split('')
  return (
    <div className={`speed-digits ${boosting ? 'speed-digits-boost' : ''}`} aria-label={`${value} km/h`}>
      {digits.map((d, i) => (
        <div className="speed-digit" key={i}>
          <div className="speed-digit-col" style={{ transform: `translateY(-${Number(d)}em)` }}>
            {'0123456789'.split('').map((n) => (
              <span key={n}>{n}</span>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

// Strip desktop-keyboard phrasing out of any engine toast before it reaches a
// touch player — mobile must never see "press E / ESC / SHIFT / SPACE / WASD".
function sanitizeForTouch(msg: string) {
  return msg
    .replace(/press E\b/gi, 'tap E')
    .replace(/\bESC opens the menu\b/gi, 'tap ⏸ for the menu')
    .replace(/\bESC\b/g, '⏸')
    .replace(/hold SHIFT/gi, 'hold NITRO')
    .replace(/\bSHIFT\b/g, 'NITRO')
    .replace(/press R\b/gi, 'tap RESET')
    .replace(/MASH SPACE/gi, 'MASH THE BUTTON')
    .replace(/\bSPACE\b/g, 'DRIFT')
    .replace(/press T\b/gi, 'tap ✕')
    .replace(/\bWASD\b/g, 'the joystick')
    .replace(/arrow keys/gi, 'the joystick')
}

function touchTitle(t: string) {
  if (/HOLD W|accelerate/i.test(t)) return 'DRIVE'
  if (/STEER/i.test(t)) return 'STEER'
  if (/SHIFT|nitro/i.test(t)) return 'NITRO BOOST'
  if (/DRIFT|SPACE/i.test(t)) return 'DRIFT'
  if (/press E|GARAGE|Job/i.test(t)) return t.replace(/press E/i, 'Tap E')
  return t
}

// Contract beacons on the map (Phase 1 step 3): per-job labels and colors for
// the accept card that appears when you drive into one.
const JOB_LABEL: Record<string, string> = { delivery: 'COURIER RUN', taxi: 'TAXI FARE', race: 'STREET RACE', getaway: 'GETAWAY', heist: 'HEIST' }
const JOB_TEXT_CLS: Record<string, string> = { delivery: 'text-cyan-300', taxi: 'text-amber-300', race: 'text-pink-300', getaway: 'text-red-300', heist: 'text-yellow-300' }
const JOB_BORDER_CLS: Record<string, string> = { delivery: 'border-cyan-400/40', taxi: 'border-amber-400/40', race: 'border-pink-400/40', getaway: 'border-red-400/40', heist: 'border-yellow-400/40' }
function touchHint(h: string) {
  if (/WASD|arrow keys|HOLD W/i.test(h)) return 'Push the joystick UP to drive — steer by swiping the RIGHT side of the screen'
  if (/Tap A or D/i.test(h)) return 'Swipe LEFT or RIGHT on the right side to turn — flick for sharp turns. Try a corner'
  if (/SHIFT/i.test(h)) return 'Tap NITRO on the right to boost — it recharges on its own'
  if (/SPACE|Handbrake/i.test(h)) return 'Hold DRIFT in a turn to slide. Drifts earn cash chains'
  if (/press E/i.test(h)) return 'Tap the E button at the garage — jobs, races, taxi fares and getaways await'
  return h
}

// Wrap key names (W, E, SPACE, SHIFT...) in an animated key-cap badge so the
// instruction "press E" visually points at the exact key to hit.
const KEY_TOKENS = /\b(WASD|SPACE|SHIFT|ENTER|ESCAPE|ESC|ARROW KEYS|UP|DOWN|LEFT|RIGHT|[WASDECRTHZ])\b/gi
function hintWithKeys(text: string, amber = false) {
  const parts = text.split(KEY_TOKENS)
  return parts.map((part, i) =>
    i % 2 === 1 ? (
      <span key={i} className={`key-cap ${amber ? 'key-cap-amber' : ''}`}>{part.toUpperCase()}</span>
    ) : (
      <span key={i}>{part}</span>
    )
  )
}

// ---------- Live environment preview (animated mini-scene for theme cards) ----------
function ThemePreview({ theme }: { theme: Theme }) {
  const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`
  return (
    <div
      className="relative h-14 rounded-lg mb-2 overflow-hidden"
      style={{ background: `linear-gradient(180deg, ${hex(theme.sky)} 0%, ${hex(theme.fog)} 78%)` }}
    >
      {/* sun / moon */}
      <div
        className="absolute rounded-full"
        style={{
          width: 14, height: 14, right: 12, top: 6,
          background: hex(theme.moon),
          boxShadow: `0 0 14px 3px ${hex(theme.moon)}`,
        }}
      />
      {/* skyline silhouette */}
      <div className="absolute bottom-2 left-2 right-2 flex items-end gap-[3px] opacity-70">
        {[10, 16, 8, 13, 18, 9, 14, 11].map((h, i) => (
          <div key={i} className="flex-1 rounded-[1px]" style={{ height: h, background: hex(theme.sky), filter: 'brightness(1.6)' }} />
        ))}
      </div>
      {/* water line */}
      <div className="absolute bottom-0 inset-x-0 h-2" style={{ background: hex(theme.water), opacity: 0.9 }} />
      {/* rain streaks */}
      {theme.rain && <div className="theme-rain absolute inset-0" />}
    </div>
  )
}

// ---------- Shop item card ----------
// ---------- Garage showroom: the selected car on a live turntable ----------
function ShowroomPanel({ skin }: { skin: Skin }) {
  return (
    <div className="showroom-panel relative rounded-xl border border-cyan-400/25 bg-slate-900/70 overflow-hidden mb-4">
      <CarShowroom skin={skin} />
      <div className="absolute left-4 bottom-3 pointer-events-none">
        <div className="text-white font-black tracking-[0.25em] text-lg drop-shadow-[0_0_12px_rgba(34,211,238,0.5)]">{skin.name.toUpperCase()}</div>
        <div className="text-cyan-300/80 text-[11px] tracking-wider mt-0.5">{skin.desc}</div>
      </div>
      <div className="absolute right-4 top-3 text-[10px] tracking-[0.2em] text-slate-400/80 pointer-events-none">TAP A CARD TO PREVIEW</div>
    </div>
  )
}

function ShopCard(props: {
  name: string
  desc: string
  swatch: number
  glow: number
  price: number // in-game cash; 0 = not sold for cash
  premium: boolean
  earned?: boolean // prestige item unlocked by in-game feats
  minLevel: number
  isOwned: boolean
  isEquipped: boolean
  level: number
  standalone: boolean // true when running outside vplay.gg
  vcPrice: number | null // VCoin price advertised by vplay.gg
  preview?: React.ReactNode // replaces the swatch block (e.g. live environment preview)
  onBuy: () => void
  onBuyVc?: () => void
  onEquip: () => void
  onSelect?: () => void // tap the card to put this car on the showroom turntable
}) {
  const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`
  const levelBlocked = props.level < props.minLevel
  const vcBtn = props.vcPrice != null && (
    <button
      onClick={props.onBuyVc}
      title="Unlock instantly with VCoins on vplay.gg"
      className="px-2.5 py-1.5 text-xs font-black border border-amber-500/60 text-amber-300 rounded hover:bg-amber-500/10 whitespace-nowrap"
    >
      ◈ {props.vcPrice.toLocaleString()}
    </button>
  )
  return (
    <div
      onClick={props.onSelect}
      className={`shop-item relative rounded-xl border p-3 bg-slate-800/60 transition-all ${props.isEquipped ? 'border-cyan-400 shadow-[0_0_16px_rgba(34,211,238,0.35)]' : 'border-slate-700 hover:border-slate-500'} ${props.onSelect ? 'cursor-pointer' : ''}`}
    >
      {props.earned && (
        <div className="absolute -top-2 -right-2 bg-cyan-400 text-black text-[10px] font-black px-2 py-0.5 rounded-full">🏆 EARNED</div>
      )}
      {!props.earned && props.premium && (
        <div className="absolute -top-2 -right-2 bg-amber-500 text-black text-[10px] font-black px-2 py-0.5 rounded-full">PREMIUM</div>
      )}
      {props.preview ?? (
        <div className="shop-item-preview h-14 rounded-lg mb-2 flex items-end justify-center" style={{ background: `linear-gradient(135deg, ${hex(props.swatch)}, #0b0d14)` }}>
          <div className="w-24 h-2 rounded-full mb-2" style={{ background: hex(props.glow), boxShadow: `0 0 14px ${hex(props.glow)}` }} />
        </div>
      )}
      <div className="text-white font-bold text-sm">{props.name}</div>
      <div className="shop-item-desc text-slate-300 text-[13px] mt-0.5 leading-snug min-h-[2rem]">{props.desc}</div>
      <div className="mt-2">
        {props.isEquipped ? (
          <div className="text-center text-cyan-300 text-xs font-bold py-1.5 border border-cyan-500/50 rounded">EQUIPPED</div>
        ) : props.isOwned ? (
          <button onClick={props.onEquip} className="w-full py-1.5 text-xs font-bold border border-slate-500 text-slate-200 rounded hover:bg-slate-700">EQUIP</button>
        ) : props.earned ? (
          <div className="text-center text-cyan-200/80 text-[11px] py-1.5 border border-cyan-500/30 rounded bg-cyan-500/5">Unlock by playing — earn every trophy, reach level 10</div>
        ) : levelBlocked ? (
          <div className="flex items-center gap-1.5">
            <div className="flex-1 text-center text-slate-500 text-[11px] py-1.5 border border-slate-800 rounded">Requires level {props.minLevel}</div>
            {vcBtn}
          </div>
        ) : props.vcPrice != null ? (
          props.price > 0 ? (
            <div className="flex gap-1.5">
              <button onClick={props.onBuy} className="flex-1 py-1.5 text-xs font-bold border border-emerald-500/60 text-emerald-300 rounded hover:bg-emerald-500/10">
                BUY — ${props.price.toLocaleString()}
              </button>
              {vcBtn}
            </div>
          ) : (
            <div className="flex gap-1.5">
              <button onClick={props.onBuyVc} className="flex-1 py-1.5 text-xs font-black border border-amber-500/70 text-amber-300 rounded hover:bg-amber-500/15">
                ◈ {props.vcPrice.toLocaleString()}
              </button>
            </div>
          )
        ) : props.premium && props.standalone ? (
          <button
            onClick={() => VPlay.openOnVplay()}
            className="w-full py-1.5 text-xs font-bold border border-amber-500/60 text-amber-300 rounded hover:bg-amber-500/10"
          >
            UNLOCK ON VPLAY.GG
          </button>
        ) : props.price > 0 ? (
          <button onClick={props.onBuy} className="w-full py-1.5 text-xs font-bold border border-emerald-500/60 text-emerald-300 rounded hover:bg-emerald-500/10">
            BUY — ${props.price.toLocaleString()}
          </button>
        ) : (
          <div className="text-center text-slate-600 text-[11px] py-1.5">Available on vplay.gg</div>
        )}
      </div>
    </div>
  )
}
