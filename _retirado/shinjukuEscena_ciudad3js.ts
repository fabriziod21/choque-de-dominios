import * as THREE from 'three'
import { SparkRenderer, SplatMesh } from '@sparkjsdev/spark'
import { DPR_MAX, nivelCalidad } from '@/lib/calidad'
import { encenderAuras } from '@/lib/espiralAura'

/*
  Shinjuku en ruinas: el choque de Gojo y Sukuna (el splat del primer entrenamiento, 159k gaussianas, centrado en los
  personajes, Y abajo) en medio de una ciudad destruida, en contrapicado (referencia: la portada coloreada de la
  pelea). Todo el escenario es three.js con shaders propios y nada se mueve solo: con el scroll la cámara se acerca
  desde lejos y abajo hasta los puños.
  Escala: los personajes miden ~0.87 (≈ 1.8 m reales), así que 1 unidad ≈ 2 m.
*/

export const SPLAT_CHOQUE = { url: '/splat/gojo.compressed.ply', bytes: 9_742_471 }

export type EstadoShinjuku = {
  /** 0..1 el acercamiento */
  a: number
  puntero: { x: number; y: number }
}

export type EscenaShinjuku = {
  actualizar: (e: EstadoShinjuku) => void
  ajustar: () => void
  destruir: () => void
}

const RAD = Math.PI / 180
/** Altura del piso (los pies de los personajes). */
const PISO = -0.437
/** El eje de la calle: la cámara mira hacia −Z, un poco girada (el frente del choque). */
const FRENTE = new THREE.Vector3(-0.31, 0, -0.95).normalize()
const DERECHA = new THREE.Vector3(0.95, 0, -0.31).normalize()
// los puños (para los charcos de luz del piso)
const PUNO_S = new THREE.Vector3(0.055, 0.283, 0.007)
const PUNO_G = new THREE.Vector3(0.42, 0.118, 0.135)

const GLSL_COMUN = /* glsl */ `
  const vec3 DERECHA = vec3(${DERECHA.x.toFixed(3)}, 0.0, ${DERECHA.z.toFixed(3)});
  const vec3 POLVO = vec3(0.56, 0.53, 0.5);
  float hash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }
  float ruido(vec3 x) {
    vec3 i = floor(x), f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
               mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }
  float fbm(vec3 p) {
    float a = 0.5, s = 0.0;
    for (int i = 0; i < 5; i++) { s += a * ruido(p); p = p * 2.02 + vec3(1.7, 9.2, 3.1); a *= 0.5; }
    return s;
  }
  // tinte de cada lado: rojo del lado de Sukuna (izquierda), celeste del de Gojo (derecha)
  vec3 lados(vec3 dir, float k) {
    float l = clamp(dot(dir, DERECHA) * 1.6, -1.0, 1.0);
    return mix(vec3(1.0), l < 0.0 ? vec3(1.14, 0.84, 0.78) : vec3(0.84, 0.95, 1.14), abs(l) * k);
  }
  // el polvo en el aire: más denso lejos y abajo
  vec3 bruma(vec3 col, vec3 wp) {
    vec3 v = wp - cameraPosition;
    float d = length(v);
    vec3 dir = v / d;
    float f = 1.0 - exp(-pow(d * 0.03, 1.35));
    f *= mix(1.0, 0.72, clamp(dir.y, 0.0, 1.0));
    return mix(col, POLVO * lados(dir, 0.55), f);
  }
`

const VERT_MUNDO = /* glsl */ `
  varying vec3 vW;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec4 p = vec4(position, 1.0);
    #ifdef USE_INSTANCING
      p = instanceMatrix * p;
    #endif
    vec4 w = modelMatrix * p;
    vW = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`

// ---- edificios: concreto quemado, ventanas negras (algunas con fuego), luz del cielo, caras planas
const FRAG_EDIFICIO = /* glsl */ `
  ${GLSL_COMUN}
  uniform float uSemilla;
  varying vec3 vW;
  void main() {
    vec3 n = normalize(cross(dFdx(vW), dFdy(vW)));
    float u = abs(n.x) > abs(n.z) ? vW.z : vW.x;
    float fachada = 1.0 - step(0.6, abs(n.y));
    vec3 col = vec3(0.24, 0.232, 0.225) * (0.75 + 0.5 * fbm(vW * 0.35 + uSemilla));
    vec2 g = vec2(u / 0.85, (vW.y + 0.437) / 1.6);
    vec2 cel = fract(g), id = floor(g);
    float ventana = step(0.16, cel.x) * step(cel.x, 0.84) * step(0.28, cel.y) * step(cel.y, 0.82) * fachada;
    float h = hash(vec3(id, uSemilla));
    vec3 vidrio = vec3(0.045, 0.045, 0.05);
    float fuego = step(0.982, h);
    col = mix(col, vidrio, ventana * step(0.08, hash(vec3(id.yx, uSemilla + 3.0))));
    // quemaduras y hollín
    col *= 1.0 - 0.65 * smoothstep(0.5, 0.78, fbm(vW * 0.5 + uSemilla * 3.0));
    // luz del cielo de polvo: arriba más claro, las caras hacia el contraluz más oscuras
    float luz = 0.5 + 0.5 * max(n.y, 0.0) + 0.22 * max(dot(n, normalize(vec3(0.3, 0.5, 0.8))), 0.0);
    luz *= mix(0.5, 1.0, smoothstep(-0.4, 12.0, vW.y));
    col = col * luz * lados(n, 0.35);
    col = mix(col, vec3(1.0, 0.42, 0.1) * 1.4, fuego * ventana);
    gl_FragColor = vec4(bruma(col, vW), 1.0);
  }
`

// ---- el piso: asfalto agrietado, con los charcos de luz de los puños
const FRAG_PISO = /* glsl */ `
  ${GLSL_COMUN}
  uniform vec3 uS;
  uniform vec3 uG;
  varying vec3 vW;
  void main() {
    vec2 p = vW.xz;
    vec3 col = vec3(0.165, 0.16, 0.155) * (0.7 + 0.55 * fbm(vec3(p * 1.3, 0.0)));
    float grieta = abs(fbm(vec3(p * 0.6, 5.0)) - 0.5);
    col *= mix(0.3, 1.0, smoothstep(0.0, 0.025, grieta));
    col *= mix(0.55, 1.0, smoothstep(0.0, 0.03, abs(fbm(vec3(p * 2.1, 9.0)) - 0.5)));
    float dS = distance(p, uS.xz), dG = distance(p, uG.xz);
    col += vec3(1.0, 0.2, 0.08) * 0.26 * exp(-dS * dS * 3.0) + vec3(0.42, 0.78, 1.0) * 0.24 * exp(-dG * dG * 3.0);
    gl_FragColor = vec4(bruma(col, vW), 1.0);
  }
`

// ---- escombros: piedra y concreto partidos
const FRAG_ROCA = /* glsl */ `
  ${GLSL_COMUN}
  uniform vec3 uS;
  uniform vec3 uG;
  varying vec3 vW;
  void main() {
    vec3 n = normalize(cross(dFdx(vW), dFdy(vW)));
    vec3 col = vec3(0.22, 0.21, 0.2) * (0.7 + 0.6 * fbm(vW * 4.0));
    float luz = 0.45 + 0.55 * max(n.y, 0.0);
    col *= luz;
    col += vec3(1.0, 0.2, 0.08) * 0.35 * exp(-pow(distance(vW, uS), 2.0) * 2.5) * max(dot(n, normalize(uS - vW)), 0.0);
    col += vec3(0.42, 0.78, 1.0) * 0.32 * exp(-pow(distance(vW, uG), 2.0) * 2.5) * max(dot(n, normalize(uG - vW)), 0.0);
    gl_FragColor = vec4(bruma(col, vW), 1.0);
  }
`

// ---- cielo de polvo y humo, con el contraluz detrás del choque
const VERT_CIELO = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position = p.xyww;
  }
`
const FRAG_CIELO = /* glsl */ `
  ${GLSL_COMUN}
  varying vec3 vDir;
  void main() {
    vec3 d = normalize(vDir);
    float h = d.y;
    vec3 col = mix(POLVO * 1.06, vec3(0.29, 0.3, 0.34), smoothstep(0.0, 0.75, h));
    float humo = fbm(d * vec3(2.6, 5.0, 2.6) + vec3(0.0, 1.5, 0.0));
    col = mix(col, col * 0.5, smoothstep(0.42, 0.78, humo) * smoothstep(-0.05, 0.35, h));
    vec3 sol = normalize(vec3(-0.22, 0.32, -0.92));
    float s = max(dot(d, sol), 0.0);
    col += vec3(1.0, 0.86, 0.66) * (pow(s, 7.0) * 0.32 + pow(s, 60.0) * 0.55);
    col *= lados(d, 0.6);
    gl_FragColor = vec4(col, 1.0);
  }
`

// ---- columnas de humo detrás de los edificios
const FRAG_HUMO = /* glsl */ `
  ${GLSL_COMUN}
  uniform float uSemilla;
  varying vec2 vUv;
  varying vec3 vW;
  void main() {
    vec2 q = vUv;
    float ancho = mix(0.16, 0.48, q.y);
    float x = abs(q.x - 0.5 - 0.12 * sin(q.y * 3.0 + uSemilla)) / ancho;
    float n = fbm(vec3(q * vec2(3.0, 5.0), uSemilla));
    float a = (1.0 - smoothstep(0.35, 1.0, x + (n - 0.5) * 0.9)) * smoothstep(0.0, 0.08, q.y) * (1.0 - smoothstep(0.65, 1.0, q.y)) * 0.8;
    vec3 col = mix(vec3(0.13, 0.12, 0.12), vec3(0.38, 0.36, 0.35), n);
    col = bruma(col, vW);
    gl_FragColor = vec4(col * a, a);
  }
`

/** Azar con semilla (siempre la misma ciudad). */
function mulberry(a: number) {
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Un edificio con la parte de arriba rota (los vértices de arriba bajan según su posición: sin grietas entre caras). */
function edificio(ancho: number, alto: number, fondo: number, roto: number, semilla: number) {
  const geo = new THREE.BoxGeometry(ancho, alto, fondo, 5, 1, 5)
  geo.translate(0, alto / 2, 0)
  const pos = geo.getAttribute('position')
  for (let i = 0; i < pos.count; i++) {
    if (pos.getY(i) < alto - 1e-4) continue
    const x = Math.round(pos.getX(i) * 1000), z = Math.round(pos.getZ(i) * 1000)
    const h = Math.abs(Math.sin(x * 12.9898 + z * 78.233 + semilla * 37.7) * 43758.5453) % 1
    pos.setY(i, alto - h * alto * roto)
  }
  geo.computeVertexNormals()
  return geo
}

export async function crearEscenaShinjuku(canvas: HTMLCanvasElement, onProgreso?: (fraccion: number) => void): Promise<EscenaShinjuku> {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
  renderer.setClearColor(0x55524f, 1)

  const escena = new THREE.Scene()
  const camara = new THREE.PerspectiveCamera(45, 1, 0.02, 400)
  const spark = new SparkRenderer({ renderer })
  escena.add(spark)

  const geometrias: THREE.BufferGeometry[] = []
  const materiales: THREE.Material[] = []
  const shader = (fragmentShader: string, uniforms: Record<string, THREE.IUniform> = {}, extra: Partial<THREE.ShaderMaterialParameters> = {}) => {
    const m = new THREE.ShaderMaterial({ vertexShader: VERT_MUNDO, fragmentShader, uniforms, ...extra })
    materiales.push(m)
    return m
  }
  const azar = mulberry(23)

  // ---- cielo
  const geoCielo = new THREE.SphereGeometry(300, 48, 24)
  geometrias.push(geoCielo)
  const cielo = new THREE.Mesh(geoCielo, shader(FRAG_CIELO, {}, { vertexShader: VERT_CIELO, side: THREE.BackSide, depthWrite: false }))
  cielo.renderOrder = -100
  escena.add(cielo)

  // ---- piso
  const geoPiso = new THREE.PlaneGeometry(400, 400)
  geoPiso.rotateX(-Math.PI / 2)
  geometrias.push(geoPiso)
  const piso = new THREE.Mesh(geoPiso, shader(FRAG_PISO, { uS: { value: PUNO_S }, uG: { value: PUNO_G } }))
  piso.position.y = PISO
  escena.add(piso)

  // sombra de contacto bajo los dos
  const geoSombra = new THREE.PlaneGeometry(2.4, 2.4)
  geoSombra.rotateX(-Math.PI / 2)
  geometrias.push(geoSombra)
  const sombra = new THREE.Mesh(
    geoSombra,
    shader(
      /* glsl */ `
        varying vec2 vUv;
        void main() {
          vec2 p = (vUv - 0.5) * 2.0;
          float a = 0.6 * (1.0 - smoothstep(0.05, 0.62, length(p * vec2(1.0, 1.35))));
          gl_FragColor = vec4(0.0, 0.0, 0.0, a);
        }
      `,
      {},
      { transparent: true, depthWrite: false },
    ),
  )
  sombra.position.y = PISO + 0.004
  sombra.renderOrder = -1
  escena.add(sombra)

  // ---- la ciudad: dos filas de edificios a los lados de la calle que se pierde al fondo, y torres más lejos
  const enCalle = (adelante: number, lado: number) =>
    new THREE.Vector3().addScaledVector(FRENTE, adelante).addScaledVector(DERECHA, lado)
  const giroCalle = Math.atan2(FRENTE.x, FRENTE.z)
  const ponerEdificio = (adelante: number, lado: number, ancho: number, alto: number, fondo: number, roto: number) => {
    const semilla = azar() * 10
    const geo = edificio(ancho, alto, fondo, roto, semilla)
    geometrias.push(geo)
    const m = new THREE.Mesh(geo, shader(FRAG_EDIFICIO, { uSemilla: { value: semilla } }))
    m.position.copy(enCalle(adelante, lado)).setY(PISO)
    m.rotation.y = giroCalle + (azar() - 0.5) * 0.12
    // algunos inclinados, a punto de caer
    if (azar() < 0.18) m.rotation.z = (azar() - 0.5) * 0.18
    escena.add(m)
  }
  for (const lado of [-1, 1]) {
    let adelante = 5 + azar() * 2
    while (adelante < 70) {
      const ancho = 3.5 + azar() * 3
      ponerEdificio(adelante + ancho / 2, lado * (7.5 + azar() * 2.5), ancho, 9 + azar() * 26, 5 + azar() * 4, 0.15 + azar() * 0.35)
      adelante += ancho + 0.6 + azar() * 2.5
    }
    // también a los costados de la cámara (se ven al inicio, en el plano abierto)
    for (let k = 0; k < 3; k++) ponerEdificio(-4 + k * 3.2, lado * (8 + azar() * 2), 3 + azar() * 2, 10 + azar() * 18, 5, 0.3)
  }
  for (let k = 0; k < 26; k++) {
    const adelante = 80 + azar() * 70
    const lado = (azar() - 0.5) * 160
    ponerEdificio(adelante, lado, 6 + azar() * 10, 18 + azar() * 45, 6 + azar() * 10, 0.1 + azar() * 0.3)
  }

  // ---- escombros por la calle y losas caídas
  const geoRoca = new THREE.IcosahedronGeometry(1, 0)
  const geoLosa = new THREE.BoxGeometry(1, 1, 1)
  geometrias.push(geoRoca, geoLosa)
  const matRoca = shader(FRAG_ROCA, { uS: { value: PUNO_S }, uG: { value: PUNO_G } })
  const rocas = new THREE.InstancedMesh(geoRoca, matRoca, 140)
  const losas = new THREE.InstancedMesh(geoLosa, matRoca, 26)
  {
    const M = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Vector3(), eu = new THREE.Euler()
    for (let i = 0; i < 140; ) {
      // más chicos cerca del choque, más grandes contra los edificios; nunca encima de los personajes
      const lado = (azar() - 0.5) * 2
      const p = enCalle(-1 + azar() * 30, lado * (1.2 + Math.abs(lado) * 6))
      const tam = (0.04 + azar() * 0.16) * (0.5 + Math.abs(lado) * 1.4)
      if (Math.hypot(p.x, p.z) < 0.8) continue
      q.setFromEuler(eu.set(azar() * 6, azar() * 6, azar() * 6))
      e.set(tam * (0.7 + azar() * 0.6), tam * (0.4 + azar() * 0.5), tam * (0.7 + azar() * 0.6))
      M.compose(p.setY(PISO + e.y * 0.35), q, e)
      rocas.setMatrixAt(i++, M)
    }
    for (let i = 0; i < 26; i++) {
      const lado = azar() < 0.5 ? -1 : 1
      const p = enCalle(2 + azar() * 40, lado * (4.5 + azar() * 2.5))
      q.setFromEuler(eu.set((azar() - 0.5) * 0.9, azar() * 6, (azar() - 0.5) * 0.9))
      e.set(1 + azar() * 2.5, 0.18 + azar() * 0.25, 0.8 + azar() * 1.8)
      M.compose(p.setY(PISO + 0.15), q, e)
      losas.setMatrixAt(i, M)
    }
  }
  escena.add(rocas, losas)

  // ---- columnas de humo detrás de la ciudad
  const geoHumo = new THREE.PlaneGeometry(1, 1)
  geoHumo.translate(0, 0.5, 0)
  geometrias.push(geoHumo)
  for (let k = 0; k < 6; k++) {
    const semilla = azar() * 10
    const m = new THREE.Mesh(
      geoHumo,
      shader(FRAG_HUMO, { uSemilla: { value: semilla } }, {
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
      }),
    )
    const alto = 45 + azar() * 50
    m.scale.set(alto * 0.55, alto, 1)
    m.position.copy(enCalle(60 + azar() * 70, (azar() - 0.5) * 120)).setY(PISO)
    m.rotation.y = giroCalle
    m.renderOrder = -50
    escena.add(m)
  }

  // ---- el choque
  const malla = new SplatMesh({
    url: SPLAT_CHOQUE.url,
    onProgress: (e: ProgressEvent) => {
      const total = e.lengthComputable && e.total > 0 ? e.total : SPLAT_CHOQUE.bytes
      onProgreso?.(Math.min(0.99, e.loaded / total))
    },
  })
  malla.quaternion.set(1, 0, 0, 0) // convención de splats (Y abajo) → three.js (Y arriba)
  escena.add(malla)
  await malla.initialized
  encenderAuras(malla)
  onProgreso?.(1)

  let fovBase = 45
  const ajustar = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight
    if (!w || !h) return
    const nivel = nivelCalidad()
    const dpr = Math.min(window.devicePixelRatio || 1, DPR_MAX[nivel], Math.sqrt((nivel === 'baja' ? 1.0e6 : 2.2e6) / (w * h)))
    renderer.setPixelRatio(dpr)
    renderer.setSize(w, h, false)
    camara.aspect = w / h
    fovBase = camara.aspect >= 1 ? 1 : 1 / camara.aspect
  }
  ajustar()

  // la cámara: del plano abierto (lejos, al ras del piso, mirando hacia arriba) a los puños
  const ini = { az: 24 * RAD, dist: 3.8, y: -0.3, mira: new THREE.Vector3(0.08, 0.5, 0), fov: 50 }
  const fin = { az: 14 * RAD, dist: 1.8, y: -0.13, mira: new THREE.Vector3(0.2, 0.2, 0.05), fov: 36 }
  const mira = new THREE.Vector3()
  function actualizar(e: EstadoShinjuku) {
    const t = THREE.MathUtils.clamp(e.a, 0, 1)
    const k = t * t * (3 - 2 * t)
    const az = THREE.MathUtils.lerp(ini.az, fin.az, k) - e.puntero.x * 3 * RAD
    const dist = THREE.MathUtils.lerp(ini.dist, fin.dist, k)
    camara.position.set(Math.sin(az) * dist, THREE.MathUtils.lerp(ini.y, fin.y, k) + e.puntero.y * 0.04, Math.cos(az) * dist)
    mira.lerpVectors(ini.mira, fin.mira, k)
    camara.lookAt(mira)
    // vertical: el mismo ancho de cuadro que en apaisado
    const fov = THREE.MathUtils.lerp(ini.fov, fin.fov, k)
    camara.fov = (2 * Math.atan(Math.tan((fov * RAD) / 2) * fovBase)) / RAD
    camara.updateProjectionMatrix()
    cielo.position.copy(camara.position)
    renderer.render(escena, camara)
  }

  if (import.meta.env.DEV) Object.assign(window, { __shinjuku: { camara, escena, renderer, malla } })

  return {
    actualizar,
    ajustar,
    destruir: () => {
      escena.remove(malla)
      malla.dispose()
      rocas.dispose()
      losas.dispose()
      geometrias.forEach((g) => g.dispose())
      materiales.forEach((m) => m.dispose())
      spark.dispose()
      renderer.dispose()
    },
  }
}
