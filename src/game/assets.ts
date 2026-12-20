// Asset pipeline: loads the CC0 Kenney GLB models (city buildings, cars)
// and prepares them for fast rendering — one merged geometry per building
// model (instanced across the whole city) and clone-ready car templates.
// ============================================================

import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js'

export interface CityModel {
  geometry: THREE.BufferGeometry
  /** base footprint/height before scaling (for fitting lots) */
  size: THREE.Vector3
  minY: number
}

export interface GameAssets {
  city: Record<string, CityModel>
  cityMaterial: THREE.MeshStandardMaterial
  cars: Record<string, THREE.Object3D>
  /** animated pedestrian templates (Kenney mini characters, 32 clips each) */
  chars: Record<string, THREE.Object3D>
  charClips: Record<string, THREE.AnimationClip[]>
  /** kit-cidade CC0 pack: vertex-colored merged geometry + lit-glass layer */
  kit: Record<string, KitModel>
  /** The protagonist: realistic adult character (Quaternius 'Man', CC0) with
      walk/run/jump/punch/death clips — KayKit's hooded rogue stays as the
      fallback rig. Null if both downloads failed. */
  hero: { obj: THREE.Object3D; clips: THREE.AnimationClip[] } | null
}

/** A kit-cidade model baked for the night city: all opaque parts merged into
    ONE vertex-colored geometry (one draw call), window glass split out into a
    second geometry so the engine can light it warm/cool. */
export interface KitModel {
  body: THREE.BufferGeometry
  glass: THREE.BufferGeometry | null
  size: THREE.Vector3
  minY: number
}

const CITY_BASE = import.meta.env.BASE_URL + 'models/city/'
const CAR_BASE = import.meta.env.BASE_URL + 'models/cars/'

// Curated model lists (packs contain more, these cover every district)
const SKYSCRAPERS = ['building-skyscraper-a', 'building-skyscraper-b', 'building-skyscraper-c', 'building-skyscraper-d', 'building-skyscraper-e']
const MIDRISE = [
  'building-a', 'building-b', 'building-c', 'building-d', 'building-e', 'building-f', 'building-g',
  'building-h', 'building-i', 'building-j', 'building-k', 'building-l', 'building-m', 'building-n',
]
const LOWRISE = ['low-detail-building-a', 'low-detail-building-b', 'low-detail-building-c', 'low-detail-building-d', 'low-detail-building-e', 'low-detail-building-f', 'low-detail-building-g', 'low-detail-building-h', 'low-detail-building-wide-a', 'low-detail-building-wide-b']
const DETAILS = ['detail-awning-wide', 'detail-awning', 'detail-overhang-wide', 'detail-overhang', 'detail-parasol-a', 'detail-parasol-b']

const CITY_MODELS = [...SKYSCRAPERS, ...MIDRISE, ...LOWRISE, ...DETAILS]

const CAR_MODELS = [
  'sedan', 'sedan-sports', 'hatchback-sports', 'taxi', 'police', 'suv', 'suv-luxury',
  'van', 'race', 'delivery', 'ambulance', 'firetruck',
  // The showroom fleet (CC0, Grab3D Cozy kits): real PBR paint + separate wheels.
  'autobahn', 'trailmark', 'muscle', 'lowrider', 'rally', 'voltdragon',
  'bavaria', 'hauler', 'limo', 'futureliner',
  // kit-cidade street vehicles (CC0): everyday traffic filler — commuter car,
  // city bus, box truck, EV hatch — so the roads stop repeating the same sedan.
  'kc-car', 'kc-bus', 'kc-truck', 'kc-ev',
]

const CHAR_BASE = import.meta.env.BASE_URL + 'models/chars/'
const CHAR_MODELS = [
  'character-male-a', 'character-male-b', 'character-male-c', 'character-male-d', 'character-male-e', 'character-male-f',
  'character-female-a', 'character-female-b', 'character-female-c', 'character-female-d', 'character-female-e', 'character-female-f',
]
// Upgraded cast (CC0, Quaternius via poly.pizza): articulated modern people with
// full walk/idle/sit animation sets — mixed into the crowd with the Kenney kit.
const CHAR2_BASE = import.meta.env.BASE_URL + 'models/chars2/'
const CHAR2_MODELS = ['animated-human', 'man', 'woman-casual']
export const CHAR_KEYS = CHAR_MODELS

// kit-cidade (CC0, kayquer/kit-cidade-lowpoly) — real architecture + street
// furniture for the home city. Buildings carry semantic material names
// (vidro = glass, telhado = roof, grama = grass…) which the night repaint
// below turns into lit windows / dark roofs / cool masonry.
const KIT_BASE = import.meta.env.BASE_URL + 'models/kit/'
const KIT_MODELS = [
  // buildings
  'market', 'office', 'hotel', 'diner', 'corner-shop', 'bank', 'mall',
  'tower', 'apartments', 'terraces', 'townhouse',
  'warehouse', 'factory', 'workshop', 'dockyard',
  // street furniture
  'streetlamp', 'hydrant', 'bin', 'signal', 'bus-stop', 'bench', 'kiosk', 'planter',
]

/** Night-repaint rule for one kit-cidade flat color, keyed by material name.
    Returns the RGB to bake into vertex colors (cool, moonlit, slightly muted). */
function kitNightColor(matName: string, base: THREE.Color): THREE.Color {
  const c = base.clone()
  const n = matName.toLowerCase()
  // roofs go dark slate — flat-color red/green roofs scream "toy" at night
  if (n.startsWith('telhado')) return new THREE.Color(0x2c313c)
  // vegetation: deep cool green
  if (n === 'grama' || n === 'verde' || n === 'verde_escuro' || n === 'folha') return new THREE.Color(0x1e3d2a)
  if (n === 'terra') return new THREE.Color(0x4a3b2c)
  // water features
  if (n.startsWith('agua')) return new THREE.Color(0x16324a)
  // asphalt / concrete / stone: cool night gray
  if (n === 'asfalto') return new THREE.Color(0x272c35)
  if (n.startsWith('concreto')) return c.lerp(new THREE.Color(0x6e7787), 0.55)
  if (n === 'pedra' || n === 'piso') return c.lerp(new THREE.Color(0x7d8494), 0.45)
  // walls: keep the hue family, pull toward moonlit cool
  if (n === 'parede' || n === 'creme') return c.lerp(new THREE.Color(0x9aa2b4), 0.4)
  if (n === 'madeira' || n === 'madeira_escura' || n === 'marrom') return new THREE.Color(0x4d3a2c)
  // metals stay dark
  if (n.startsWith('metal') || n === 'escuro' || n === 'cano') return new THREE.Color(0x333a44)
  // accent paints (vermelho, amarelo, laranja, dourado…): muted but alive
  return c.lerp(new THREE.Color(0x8a92a4), 0.25).multiplyScalar(0.85)
}

/** Bake a kit-cidade GLB scene into a KitModel: merge every opaque mesh into
    one vertex-colored geometry; collect vidro* (glass) meshes separately. */
function bakeKitModel(scene: THREE.Object3D): KitModel {
  scene.updateMatrixWorld(true)
  const bodyParts: THREE.BufferGeometry[] = []
  const glassParts: THREE.BufferGeometry[] = []
  scene.traverse((obj) => {
    const mesh = obj as THREE.Mesh
    if (!mesh.isMesh) return
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    const src = mesh.geometry
    // split by group when a mesh carries several materials
    const groups = src.groups.length ? src.groups : [{ start: 0, count: src.getIndex() ? src.getIndex()!.count : src.getAttribute('position').count, materialIndex: 0 }]
    for (const g of groups) {
      const mat = mats[Math.min(g.materialIndex ?? 0, mats.length - 1)] as THREE.MeshStandardMaterial
      const name = (mat?.name ?? '').toLowerCase()
      const isGlass = name === 'vidro' || name === 'vidro_escuro'
      // slice the group into its own geometry
      let geo = src
      if (src.groups.length || groups.length > 1) {
        geo = new THREE.BufferGeometry()
        const idx = src.getIndex()
        for (const att of ['position', 'normal'] as const) {
          const a = src.getAttribute(att)
          if (a) geo.setAttribute(att, a.clone())
        }
        if (idx) {
          const sub = idx.array.slice(g.start, g.start + g.count)
          geo.setIndex(new THREE.BufferAttribute(sub, 1))
        } else {
          // non-indexed: slice the attribute ranges
          for (const att of ['position', 'normal'] as const) {
            const a = src.getAttribute(att)
            if (!a) continue
            const item = a.itemSize
            geo.setAttribute(att, new THREE.BufferAttribute((a.array as Float32Array).slice(g.start * item, (g.start + g.count) * item), item))
          }
        }
      } else {
        geo = new THREE.BufferGeometry()
        geo.setAttribute('position', (src.getAttribute('position') as THREE.BufferAttribute).clone())
        if (src.getAttribute('normal')) geo.setAttribute('normal', (src.getAttribute('normal') as THREE.BufferAttribute).clone())
        if (src.getIndex()) geo.setIndex((src.getIndex() as THREE.BufferAttribute).clone())
      }
      const baked = geo.index ? geo.toNonIndexed() : geo
      baked.deleteAttribute('uv')
      baked.deleteAttribute('uv1')
      baked.applyMatrix4(mesh.matrixWorld)
      if (!isGlass) {
        // bake the night-repainted flat color into vertex colors
        const col = kitNightColor(mat?.name ?? '', mat?.color ?? new THREE.Color(0x808080))
        const count = baked.getAttribute('position').count
        const colors = new Float32Array(count * 3)
        for (let i = 0; i < count; i++) {
          colors[i * 3] = col.r
          colors[i * 3 + 1] = col.g
          colors[i * 3 + 2] = col.b
        }
        baked.setAttribute('color', new THREE.BufferAttribute(colors, 3))
        bodyParts.push(baked)
      } else {
        glassParts.push(baked)
      }
    }
  })
  const body = bodyParts.length ? mergeGeometries(bodyParts, false) : null
  const glass = glassParts.length ? mergeGeometries(glassParts, false) : null
  const bb = new THREE.Box3()
  if (body) { body.computeBoundingBox(); bb.union(body.boundingBox!) }
  if (glass) { glass.computeBoundingBox(); bb.union(glass.boundingBox!) }
  const size = new THREE.Vector3()
  bb.getSize(size)
  return { body: body ?? new THREE.BoxGeometry(0.01, 0.01, 0.01), glass, size, minY: bb.min.y }
}

export type CityKind = 'skyscraper' | 'midrise' | 'lowrise' | 'detail'

export function cityKind(model: string): CityKind {
  if (model.startsWith('building-skyscraper')) return 'skyscraper'
  if (model.startsWith('low-detail')) return 'lowrise'
  if (model.startsWith('detail')) return 'detail'
  return 'midrise'
}

export const CITY_BY_KIND: Record<CityKind, string[]> = {
  skyscraper: SKYSCRAPERS,
  midrise: MIDRISE,
  lowrise: LOWRISE,
  detail: DETAILS,
}

function mergeSceneGeometry(scene: THREE.Object3D): { geometry: THREE.BufferGeometry; size: THREE.Vector3; minY: number } {
  scene.updateMatrixWorld(true)
  const parts: THREE.BufferGeometry[] = []
  scene.traverse((obj) => {
    const mesh = obj as THREE.Mesh
    if (!mesh.isMesh) return
    const src = mesh.geometry
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', (src.getAttribute('position') as THREE.BufferAttribute).clone())
    if (src.getAttribute('normal')) g.setAttribute('normal', (src.getAttribute('normal') as THREE.BufferAttribute).clone())
    if (src.getAttribute('uv')) g.setAttribute('uv', (src.getAttribute('uv') as THREE.BufferAttribute).clone())
    g.setIndex(src.getIndex() ? (src.getIndex() as THREE.BufferAttribute).clone() : null)
    g.applyMatrix4(mesh.matrixWorld)
    parts.push(g)
  })
  const geometry = parts.length === 1 ? parts[0] : mergeGeometries(parts, false)
  if (!geometry) throw new Error('merge failed')
  geometry.computeBoundingBox()
  const bb = geometry.boundingBox ?? new THREE.Box3()
  const size = new THREE.Vector3()
  bb.getSize(size)
  return { geometry, size, minY: bb.min.y }
}

export async function loadGameAssets(onProgress: (done: number, total: number) => void): Promise<GameAssets> {
  const loader = new GLTFLoader()
  const total = CITY_MODELS.length + CAR_MODELS.length + CHAR_MODELS.length + CHAR2_MODELS.length + KIT_MODELS.length
  let done = 0
  const tick = () => onProgress(++done, total)

  // Load with a small concurrency pool + retries: firing ~90 parallel GLB
  // requests at once makes dev servers (and flaky mobile networks) reset
  // connections — every failed car silently fell back to the boxy placeholder
  // sedan, which is why the streets looked like toys. 6 at a time, 3 attempts.
  let inFlight = 0
  const queue: Array<() => void> = []
  const acquire = (): Promise<void> =>
    new Promise((res) => {
      const tryTake = () => {
        if (inFlight < 6) {
          inFlight++
          res()
        } else queue.push(tryTake)
      }
      tryTake()
    })
  const release = () => {
    inFlight--
    queue.shift()?.()
  }

  const loadOne = (url: string): Promise<THREE.Object3D> =>
    acquire().then(
      () =>
        new Promise<THREE.Object3D>((resolve, reject) => {
          let attempts = 0
          const go = () => {
            attempts++
            loader.load(
              url,
              (gltf) => {
                release()
                resolve(gltf.scene)
              },
              undefined,
              (err) => {
                if (attempts < 3) {
                  setTimeout(go, 300 * attempts)
                } else {
                  release()
                  reject(new Error(`Failed to load ${url}: ${err instanceof Error ? err.message : String(err)}`))
                }
              }
            )
          }
          go()
        })
    ).finally(() => tick())

  const city: Record<string, CityModel> = {}
  const cars: Record<string, THREE.Object3D> = {}

  // Load everything in parallel, but never reject the whole batch on one miss —
  // a missing decoration model should not kill the game.
  const cityResults = await Promise.allSettled(CITY_MODELS.map((m) => loadOne(`${CITY_BASE}${m}.glb`)))
  cityResults.forEach((r, i) => {
    if (r.status === 'fulfilled') {
      try {
        const { geometry, size, minY } = mergeSceneGeometry(r.value)
        city[CITY_MODELS[i]] = { geometry, size, minY }
      } catch {
        /* skip malformed model */
      }
    }
  })

  const carResults = await Promise.allSettled(CAR_MODELS.map((m) => loadOne(`${CAR_BASE}${m}.glb`)))
  carResults.forEach((r, i) => {
    if (r.status === 'fulfilled') cars[CAR_MODELS[i]] = r.value
  })

  // kit-cidade pack: baked to vertex-colored merged geometry + a glass layer
  const kit: Record<string, KitModel> = {}
  const kitResults = await Promise.allSettled(KIT_MODELS.map((m) => loadOne(`${KIT_BASE}${m}.glb`)))
  kitResults.forEach((r, i) => {
    if (r.status === 'fulfilled') {
      try {
        kit[KIT_MODELS[i]] = bakeKitModel(r.value)
      } catch {
        /* skip malformed model */
      }
    }
  })

  // Pedestrian characters: load the full GLTF (skinned + 32 animation clips)
  const chars: Record<string, THREE.Object3D> = {}
  const charResults = await Promise.allSettled(
    CHAR_MODELS.map(
      (m) =>
        new Promise<{ scene: THREE.Object3D; clips: THREE.AnimationClip[] }>((resolve, reject) => {
          loader.load(
            `${CHAR_BASE}${m}.glb`,
            (gltf) => {
              tick()
              resolve({ scene: gltf.scene, clips: gltf.animations })
            },
            undefined,
            (err) => reject(new Error(`char ${m}: ${err instanceof Error ? err.message : String(err)}`))
          )
        })
    )
  )
  const charClips: Record<string, THREE.AnimationClip[]> = {}
  charResults.forEach((r, i) => {
    if (r.status === 'fulfilled') {
      chars[CHAR_MODELS[i]] = r.value.scene
      charClips[CHAR_MODELS[i]] = r.value.clips
    }
  })
  // Upgraded cast: same skinned+clips loading, merged into the same tables so
  // every spawner (streets, stalls, idlers) draws from the full roster
  const char2Results = await Promise.allSettled(
    CHAR2_MODELS.map(
      (m) =>
        new Promise<{ scene: THREE.Object3D; clips: THREE.AnimationClip[] }>((resolve, reject) => {
          loader.load(
            `${CHAR2_BASE}${m}.glb`,
            (gltf) => {
              tick()
              resolve({ scene: gltf.scene, clips: gltf.animations })
            },
            undefined,
            (err) => reject(new Error(`char ${m}: ${err instanceof Error ? err.message : String(err)}`))
          )
        })
    )
  )
  char2Results.forEach((r, i) => {
    if (r.status === 'fulfilled') {
      chars[CHAR2_MODELS[i]] = r.value.scene
      charClips[CHAR2_MODELS[i]] = r.value.clips
    }
  })
  // The protagonist: realistic adult build (Quaternius 'Man' — the same rig
  // the crowd uses, re-dressed at spawn so he never reads as a passerby) with
  // a full walk/run/jump/punch/death set. The KayKit hooded rogue stays as
  // the fallback rig. Loaded on its own — never joins the crowd roster.
  let hero: GameAssets['hero'] = null
  // Preference order: the Hoodie guy (street silhouette, 24 clips incl.
  // punches/roll — BayDay's hero is a hoodie too) → Man → rogue fallback.
  for (const file of ['hoodie.glb', 'man.glb', 'rogue-hooded.glb']) {
    try {
      const hg = await new Promise<{ scene: THREE.Object3D; clips: THREE.AnimationClip[] }>((resolve, reject) => {
        loader.load(
          `${CHAR2_BASE}${file}`,
          (gltf) => resolve({ scene: gltf.scene, clips: gltf.animations }),
          undefined,
          (err) => reject(err),
        )
      })
      hero = { obj: hg.scene, clips: hg.clips }
      hero.obj.userData.heroKind = file.startsWith('hoodie') ? 'hoodie' : file.startsWith('man') ? 'man' : 'rogue'
      break
    } catch {
      /* try the next hero rig — crowd character takes over if all fail */
    }
  }

  // One shared night material for the whole city: palette texture doubles as a
  // soft emissive map so windows/details read at night without extra lights.
  const tex = await new THREE.TextureLoader().loadAsync(`${CITY_BASE}Textures/colormap.png`)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.flipY = false // glTF UV convention
  const cityMaterial = new THREE.MeshStandardMaterial({
    map: tex,
    color: 0xb9c3d6, // cool moonlit cast — kills the pink toy-plastic read
    emissive: 0xffffff,
    emissiveMap: tex,
    emissiveIntensity: 0.38,
    roughness: 0.85,
    metalness: 0.12,
  })

  // Cars keep their own materials (each pack has its own palette), but make
  // sure their textures use the right color space.
  Object.values(cars).forEach((car) => {
    car.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh) return
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      mats.forEach((m) => {
        const std = m as THREE.MeshStandardMaterial
        if (std.map) std.map.colorSpace = THREE.SRGBColorSpace
        std.metalness = Math.min(std.metalness ?? 0, 0.4)
        std.roughness = Math.max(std.roughness ?? 0.8, 0.35)
      })
    })
  })

  return { city, cityMaterial, cars, chars, charClips, kit, hero }
}

/** Deep-clone the protagonist (bind-safe) with his animation clips. */
export function cloneHero(assets: GameAssets): { obj: THREE.Object3D; clips: THREE.AnimationClip[] } | null {
  if (!assets.hero) return null
  return { obj: SkeletonUtils.clone(assets.hero.obj), clips: assets.hero.clips }
}

/** Deep-clone a skinned character template (bind-safe) with its animation clips. */
export function cloneCharacter(
  assets: GameAssets,
  key: string
): { obj: THREE.Object3D; clips: THREE.AnimationClip[] } {
  const template = assets.chars[key] ?? Object.values(assets.chars)[0]
  const clips = assets.charClips[key] ?? Object.values(assets.charClips)[0] ?? []
  return { obj: SkeletonUtils.clone(template), clips }
}

/** True rendered height of a skinned character, measured from the SKELETON.
    Box3.setFromObject on a skinned mesh reads the bind pose — for armature-
    scaled GLBs (Quaternius ×100 rigs) that number is garbage (~82 m), which
    used to scale real people down to 9 cm. Returns null for rigid props. */
export function charTrueHeight(obj: THREE.Object3D): { h: number; minY: number } | null {
  obj.updateMatrixWorld(true)
  let minY = Infinity
  let maxY = -Infinity
  let bones = 0
  const v = new THREE.Vector3()
  obj.traverse((o) => {
    if ((o as THREE.Bone).isBone) {
      bones++
      o.getWorldPosition(v)
      minY = Math.min(minY, v.y)
      maxY = Math.max(maxY, v.y)
    }
  })
  if (bones < 4 || maxY - minY < 0.01) return null
  // bone chain stops at ankle + skull joints — pad ~8% for feet and cranium
  return { h: (maxY - minY) * 1.08, minY }
}

/** Character sizing that works for every rig in the roster: trust the Box3
    bind measure when it lands in plausible-person range (Kenney, KayKit),
    fall back to the skeleton when it doesn't (Quaternius armature rigs). */
export function charMeasure(obj: THREE.Object3D): { h: number; minY: number } {
  const bb = new THREE.Box3().setFromObject(obj)
  const boxH = bb.max.y - bb.min.y
  if (boxH > 0.5 && boxH < 3) return { h: boxH, minY: bb.min.y }
  const bone = charTrueHeight(obj)
  if (bone) return bone
  return { h: boxH, minY: bb.min.y }
}

/** Lazily-cached luminance copies of palette textures, shared across all car clones. */
const grayMapCache = new WeakMap<THREE.Texture, THREE.Texture>()

/** Grayscale (luminance) copy of a palette texture, used as an emissiveMap.
    Night paint then glows purely in the SKIN hue (not the multiplied — muddy —
    texture color), while dark texels (wheels/trim) automatically stay dark. */
function grayscaleMap(src: THREE.Texture): THREE.Texture {
  const hit = grayMapCache.get(src)
  if (hit) return hit
  const img = src.image as HTMLImageElement | HTMLCanvasElement | ImageBitmap
  const canvas = document.createElement('canvas')
  canvas.width = img.width
  canvas.height = img.height
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(img, 0, 0)
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height)
  const px = data.data
  for (let i = 0; i < px.length; i += 4) {
    const l = 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]
    px[i] = px[i + 1] = px[i + 2] = l
  }
  ctx.putImageData(data, 0, 0)
  const tex = new THREE.CanvasTexture(canvas)
  tex.flipY = src.flipY // glTF convention (false) must carry over
  tex.wrapS = src.wrapS
  tex.wrapT = src.wrapT
  tex.repeat.copy(src.repeat)
  tex.offset.copy(src.offset)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.needsUpdate = true
  grayMapCache.set(src, tex)
  return tex
}

/** Showroom-fleet materials (Grab3D kits) are named `<slug>_<part>_x` —
    the paint job is `body_pbr`, secondary painted panels are `paint_x`,
    brightwork is `chrome_x`. These get real clearcoat paint instead of a
    multiply-tinted texture, which is what makes them read as metal. */
const BODY_PAINT_RE = /_body_pbr(\.\d+)?$/
const PANEL_PAINT_RE = /_paint_x(\.\d+)?$/
const CHROME_RE = /_chrome_x(\.\d+)?$/
const GLASS_RE = /_(window_)?glass(_x)?(\.\d+)?$/i
// Running gear must NEVER take the paint tint — a white car with light-gray
// tires reads as a clay toy. Rubber stays rubber, rims stay graphite metal.
const TIRE_RE = /_tire_x(\.\d+)?$/
const RIM_RE = /_(rim|hubcap)_x(\.\d+)?$/
const TRIM_RE = /_trim_charcoal_x(\.\d+)?$/

/** One material through the night-paint booth. Exported so the garage
    showroom renders cars EXACTLY the way the game paints them. */
export function nightPaint(m: THREE.Material, tintColor: THREE.Color | null): THREE.Material {
  const name = m.name || ''
  // Clearcoat paint: keep sculpted normal/metal-rough detail maps, drop colored
  // albedo (it fights the tint) and lay the skin hue under a crisp automotive clearcoat.
  if (tintColor && (BODY_PAINT_RE.test(name) || PANEL_PAINT_RE.test(name))) {
    const src = m as THREE.MeshStandardMaterial
    const shade = PANEL_PAINT_RE.test(name) ? 0.62 : 1
    const lum = 0.2126 * tintColor.r + 0.7152 * tintColor.g + 0.0722 * tintColor.b
    const light = lum > 0.72
    return new THREE.MeshPhysicalMaterial({
      name,
      normalMap: src.normalMap ?? null,
      roughnessMap: src.roughnessMap ?? null,
      metalnessMap: src.metalnessMap ?? null,
      color: tintColor.clone().multiplyScalar(shade * (light ? 0.68 : 1.05)),
      metalness: light ? 0.72 : 0.88,
      roughness: light ? 0.34 : 0.24,
      clearcoat: 1.0,
      clearcoatRoughness: light ? 0.1 : 0.04,
      emissive: tintColor.clone().multiplyScalar(shade),
      emissiveIntensity: light ? 0.08 : 0.22,
      envMapIntensity: light ? 0.95 : 1.75,
    })
  }
  if (CHROME_RE.test(name)) {
    const c = (m as THREE.MeshStandardMaterial).clone()
    c.color.setHex(0xdce3ee)
    c.metalness = 1.0
    c.roughness = 0.09
    c.envMapIntensity = 2.1
    return c
  }
  // Smoked automotive glass: crisp dark reflections while keeping the seated driver readable
  if (GLASS_RE.test(name)) {
    return new THREE.MeshPhysicalMaterial({
      name,
      color: 0x090f18,
      transparent: true,
      opacity: 0.36,
      metalness: 0.1,
      roughness: 0.04,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      envMapIntensity: 1.85,
      depthWrite: false,
    })
  }
  if (TIRE_RE.test(name)) {
    return new THREE.MeshStandardMaterial({ name, color: 0x0a0c10, metalness: 0.04, roughness: 0.88 })
  }
  if (RIM_RE.test(name)) {
    return new THREE.MeshStandardMaterial({ name, color: 0x9aa4b5, metalness: 0.95, roughness: 0.18, envMapIntensity: 1.95 })
  }
  if (TRIM_RE.test(name)) {
    return new THREE.MeshStandardMaterial({ name, color: 0x12151c, metalness: 0.35, roughness: 0.52 })
  }
  const src = m as THREE.MeshStandardMaterial
  const c = new THREE.MeshPhysicalMaterial({
    name: src.name,
    color: src.color ? src.color.clone() : new THREE.Color(0xffffff),
    map: src.map ?? null,
    normalMap: src.normalMap ?? null,
    roughnessMap: src.roughnessMap ?? null,
    metalnessMap: src.metalnessMap ?? null,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
    envMapIntensity: 1.9,
  })
  if (tintColor) {
    c.color.multiply(tintColor)
    if (c.map) {
      c.emissiveMap = grayscaleMap(c.map)
      c.emissive.copy(tintColor)
      c.emissiveIntensity = 0.06
    } else {
      c.emissive.copy(tintColor)
      c.emissiveIntensity = 0.05
    }
    c.roughness = 0.22
    c.metalness = 0.58
  } else {
    // baked palettes (taxi/police): crisp automotive clearcoat without flat self-glow
    const lum = 0.2126 * c.color.r + 0.7152 * c.color.g + 0.0722 * c.color.b
    if (lum > 0.06) {
      c.emissive.copy(c.color)
      c.emissiveIntensity = 0.05
      c.roughness = 0.24
      c.metalness = 0.52
    }
  }
  return c
}

/** Clone a car template and optionally tint its paint (color multiplies the palette).
    Every car gets the "night paint" treatment: glossy clearcoat + a soft emissive
    self-tint so body color still reads under the night sky instead of going muddy. */
export function cloneCar(assets: GameAssets, model: string, tint?: number): THREE.Group {
  // Degrade through the detailed showroom fleet, never straight to the boxy
  // placeholder — a missing GLB should cost variety, not style.
  const FALLBACK = [model, 'bavaria', 'autobahn', 'muscle', 'rally', 'sedan-sports', 'sedan']
  const key = FALLBACK.find((k) => assets.cars[k]) ?? 'sedan'
  const template = assets.cars[key] ?? assets.cars['sedan']
  if (!template) {
    // Absolute last resort: nothing loaded at all — small procedural shell.
    const g = new THREE.Group()
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(1.9, 0.55, 4.2),
      new THREE.MeshStandardMaterial({ color: tint ?? 0x8899aa, metalness: 0.6, roughness: 0.35 })
    )
    body.position.y = 0.55
    const cabin = new THREE.Mesh(
      new THREE.BoxGeometry(1.6, 0.5, 2.0),
      new THREE.MeshStandardMaterial({ color: 0x223344, metalness: 0.2, roughness: 0.1 })
    )
    cabin.position.set(0, 1.05, -0.2)
    g.add(body, cabin)
    return g
  }
  const inst = template.clone(true)
  const tintColor = tint !== undefined ? new THREE.Color(tint) : null
  inst.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh) return
    mesh.material = Array.isArray(mesh.material)
      ? mesh.material.map((m) => nightPaint(m, tintColor))
      : nightPaint(mesh.material, tintColor)
  })
  const g = new THREE.Group()
  g.add(inst)
  return g
}
