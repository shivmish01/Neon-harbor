// Cinematic "Ultra" grade — the moody night-city look:
// neon-drenched wet asphalt, colorful PBR reflections, and a film-style
// finishing pass (vignette + grain + chromatic aberration).
import * as THREE from 'three'

/**
 * Build a tiny synthetic night-city environment and PMREM it into a texture so
 * every MeshStandardMaterial in the game (roads, sidewalks, car paint, water)
 * picks up believable neon reflections. Without scene.environment the night
 * city can never look wet or expensive — this is the single biggest lift.
 */
export function buildNightEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const env = new THREE.Scene()

  // Backdrop: deep night gradient, slightly lighter at the horizon (city glow)
  const cnv = document.createElement('canvas')
  cnv.width = 64
  cnv.height = 256
  const g = cnv.getContext('2d')
  if (g) {
    const grad = g.createLinearGradient(0, 0, 0, 256)
    grad.addColorStop(0, '#04060d')
    grad.addColorStop(0.48, '#0a1124')
    grad.addColorStop(0.58, '#1a2340')
    grad.addColorStop(0.66, '#11162b')
    grad.addColorStop(1, '#080a14')
    g.fillStyle = grad
    g.fillRect(0, 0, 64, 256)
  }
  const bgTex = new THREE.CanvasTexture(cnv)
  bgTex.colorSpace = THREE.SRGBColorSpace
  const bg = new THREE.Mesh(
    new THREE.SphereGeometry(60, 24, 16),
    new THREE.MeshBasicMaterial({ map: bgTex, side: THREE.BackSide })
  )
  env.add(bg)

  // Neon strips around the horizon — these become the colored streaks that
  // stretch across wet paint and puddles. Magenta / cyan / sodium / violet.
  const stripColors = [0xff2d95, 0x22d3ee, 0xffb46b, 0x8b5cf6, 0xff2d95, 0x35f0ff]
  const stripGeom = new THREE.PlaneGeometry(14, 2.2)
  stripColors.forEach((col, i) => {
    const a = (i / stripColors.length) * Math.PI * 2
    const m = new THREE.Mesh(
      stripGeom,
      new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide })
    )
    m.position.set(Math.cos(a) * 34, 3.5 + (i % 3), Math.sin(a) * 34)
    m.lookAt(0, 3.5, 0)
    env.add(m)
    // faint upward spill so the reflection isn't a single hard line
    const spill = new THREE.Mesh(
      new THREE.PlaneGeometry(14, 6),
      new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.22, side: THREE.DoubleSide })
    )
    spill.position.set(Math.cos(a) * 36, 8, Math.sin(a) * 36)
    spill.lookAt(0, 8, 0)
    env.add(spill)
  })

  const pmrem = new THREE.PMREMGenerator(renderer)
  const rt = pmrem.fromScene(env, 0.06)
  pmrem.dispose()
  return rt.texture
}

/** Film finishing pass: vignette + animated grain + subtle chromatic aberration. */
export const CinematicGradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uVignette: { value: 0.0 },
    uGrain: { value: 0.0 },
    uCA: { value: 0.0 },
    uBrightness: { value: 1.0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uVignette;
    uniform float uGrain;
    uniform float uCA;
    uniform float uBrightness;
    varying vec2 vUv;

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
    }

    void main() {
      vec2 c = vUv - 0.5;
      float d = dot(c, c);

      // subtle chromatic aberration, stronger at the edges
      vec2 off = c * d * uCA * 10.0;
      vec3 col;
      col.r = texture2D(tDiffuse, vUv + off).r;
      col.g = texture2D(tDiffuse, vUv).g;
      col.b = texture2D(tDiffuse, vUv - off).b;

      // vignette — pulls the eye to the road, hides edge cheapness
      float vig = smoothstep(1.0, 0.28, d * uVignette);
      col *= mix(0.82, 1.0, vig);

      // player brightness (settings screen) — applied before grain so the
      // grain floor stays constant across brightness levels
      col *= uBrightness;

      // Color grade — the film-stock step that turns a flat render into a
      // finished frame: teal-shifted shadows, warm highlights, gentle S-curve.
      // Subtle on purpose; the night sky must never crush to black.
      float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      vec3 shadowTint = vec3(0.95, 1.02, 1.09);
      vec3 highTint = vec3(1.055, 1.0, 0.94);
      col *= mix(shadowTint, highTint, smoothstep(0.08, 0.65, lum));
      vec3 scurve = col * col * (3.0 - 2.0 * col);
      col = mix(col, scurve, 0.16);

      // animated film grain — kills banding in the night sky
      float g = hash(vUv * vec2(1920.0, 1080.0) + fract(uTime) * 7.13) - 0.5;
      col += g * uGrain;

      gl_FragColor = vec4(col, 1.0);
    }
  `,
}
