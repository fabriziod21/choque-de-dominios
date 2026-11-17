import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { crearGobernador, DPR_MAX, nivelCalidad, segun } from '@/lib/calidad'

/*
  無量空処: el dominio de Gojo en 3D en vivo.
  - Gojo (GLB de Tripo) flota en el negro; en su pecho se junta la energía y la barrera del dominio se expande
    desde ahí: una esfera de luz que crece, te alcanza y te deja adentro. Fuera de la barrera no hay nada.
  - Adentro: una nebulosa azul y violeta, estrellas y, detrás de Gojo, un agujero negro gigante con un disco de
    ~220 mil partículas (las de adentro giran más rápido) y lente gravitacional: la luz de detrás se curva
    alrededor de la sombra y forma el anillo de fotones.
  - La información infinita: corrientes de luz y kanji que caen en espiral al agujero pasando junto a la cámara.
  - Al final la cámara cae al centro y todo se vuelve negro.

  Dos escenas: `fondo` (cielo, estrellas, disco) pasa por la lente; `frente` (Gojo, barrera, la parte del disco
  que cruza delante de la sombra, corrientes) se dibuja encima sin deformar. Luego el brillo (bloom).
  Coordenadas: Gojo en el origen mirando a +Z, mide 1. El agujero está detrás, a la derecha y arriba.
*/

export type EstadoVacio = {
  t: number // segundos
  aparece: number // 0..1 Gojo sale del negro
  semilla: number // 0..1 la energía que se junta en su pecho
  dominio: number // 0..1 la barrera se expande (0: un punto, 1: cubre todo el cielo)
  camara: number // 0..1 recorrido hasta pasar junto a Gojo
  info: number // 0..1 corrientes de información
  caida: number // 0..1 la cámara cae al agujero
  puntero: { x: number; y: number } // -1..1
}

export type EscenaVacio = {
  /** Dibuja un cuadro; devuelve el destello (0..1) cuando la barrera pasa por la cámara. */
  actualizar: (e: EstadoVacio) => number
  ajustar: () => void
  destruir: () => void
}

const AGUJERO = new THREE.Vector3(3.4, 2.6, -24)
const R = 3.2 // radio de la sombra
const RADIO_CIELO = 170

// recorrido de cámara: de cerca de Gojo, hacia atrás para descubrir el agujero, y pasando junto a él
const CAM_POS = new THREE.CatmullRomCurve3([
  new THREE.Vector3(0.2, 0.66, 1.05),
  new THREE.Vector3(0.55, 0.72, 1.95),
  new THREE.Vector3(1.4, 0.55, 3.5),
  new THREE.Vector3(1.05, 1.05, -2.2),
])
const CAM_MIRA = new THREE.CatmullRomCurve3([
  new THREE.Vector3(0, 0.62, 0),
  new THREE.Vector3(0.25, 0.8, -3),
  new THREE.Vector3(1.7, 1.7, -12),
  AGUJERO.clone(),
])

const KANJI = '無量空処領域展開情報知覚視聴触感伝達限遠近時間存在認識思考理解生死意識全同永劫不動止終始光闇星宙虚実術式六眼蒼赫茈最強天上天下唯我独尊'

const RUIDO = /* glsl */ `
float hash3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float ruido3(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash3(i), hash3(i + vec3(1, 0, 0)), f.x), mix(hash3(i + vec3(0, 1, 0)), hash3(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(hash3(i + vec3(0, 0, 1)), hash3(i + vec3(1, 0, 1)), f.x), mix(hash3(i + vec3(0, 1, 1)), hash3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float fbm3(vec3 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { s += a * ruido3(p); p = p * 2.03 + 3.1; a *= 0.5; }
  return s / 0.9375;
}`

// lo que está fuera de la barrera del dominio no existe; el frente de la barrera enciende lo que toca
const DOMINIO = /* glsl */ `
uniform vec3 uCentroD;
uniform float uRadioD;
float dentroDominio(vec3 w) {
  float d = distance(w, uCentroD);
  return 1.0 - smoothstep(uRadioD * 0.93, uRadioD, d);
}
float frenteDominio(vec3 w) {
  float d = distance(w, uCentroD) / max(uRadioD, 1e-3);
  return smoothstep(0.8, 0.97, d) * (1.0 - smoothstep(0.97, 1.0, d));
}`

// ---------- disco de acreción ----------
// partículas en el plano del disco: radio, ángulo inicial, altura, semilla. La velocidad angular cae con r^-1.5.
const DISCO_VERT = /* glsl */ `
attribute vec4 aDisco;
uniform float uGiro, uPx, uR, uBrillo;
uniform mat4 uPlano;
uniform vec3 uH;
varying vec3 vCol;
varying float vA;
varying float vDelante;
${DOMINIO}
void main() {
  float r = aDisco.x;
  float w = 0.5 * pow(r / uR, -1.5);
  float ang = aDisco.y + uGiro * w;
  vec4 mundo = uPlano * vec4(cos(ang) * r, aDisco.z, sin(ang) * r, 1.0);
  vec3 tang = normalize(mat3(uPlano) * vec3(-sin(ang), 0.0, cos(ang)));
  vec3 aCam = normalize(cameraPosition - mundo.xyz);
  float dop = 1.0 + 0.8 * dot(tang, aCam);                 // el lado que viene hacia ti brilla más
  float k = clamp((r / uR - 1.3) / 4.9, 0.0, 1.0);
  vec3 c = mix(vec3(1.0, 0.97, 0.93) * 3.0, vec3(0.32, 0.6, 1.0) * 1.5, smoothstep(0.0, 0.3, k));
  c = mix(c, vec3(0.45, 0.27, 0.95) * 0.8, smoothstep(0.3, 1.0, k));
  float brazos = 0.5 + 0.5 * sin(ang * 3.0 + log(r) * 7.0 + aDisco.w * 2.5);
  // cada partícula aporta poco: son decenas de miles sumándose (si no, se quema en blanco)
  vCol = (c * dop * dop * (0.35 + 0.65 * brazos) * (0.3 + aDisco.w * 0.9) + vec3(0.7, 0.85, 1.0) * frenteDominio(mundo.xyz) * 2.0) * uBrillo;
  vA = dentroDominio(mundo.xyz);
  vDelante = step(distance(mundo.xyz, cameraPosition), distance(uH, cameraPosition));
  vec4 mv = viewMatrix * mundo;
  gl_Position = projectionMatrix * mv;
  gl_PointSize = max(1.0, uPx * (0.45 + aDisco.w) / -mv.z);
}`

const DISCO_FRAG = /* glsl */ `
uniform vec2 uCentroPx;
uniform float uSombraPx;
varying vec3 vCol;
varying float vA;
varying float vDelante;
void main() {
#ifdef DELANTE
  // solo lo que cruza por delante de la sombra (lo demás ya pasó por la lente)
  if (vDelante < 0.5 || distance(gl_FragCoord.xy, uCentroPx) > uSombraPx * 1.04) discard;
#endif
  float a = smoothstep(0.5, 0.0, length(gl_PointCoord - 0.5)) * vA;
  gl_FragColor = vec4(min(vCol * a, vec3(4.0)), a);
}`

// el gas continuo del disco, debajo de las partículas: vetas en espiral que giran con el flujo
const GAS_VERT = /* glsl */ `
uniform mat4 uPlano;
varying vec3 vLocal;
varying vec3 vMundo;
void main() {
  vLocal = position;
  vec4 m = uPlano * vec4(position, 1.0);
  vMundo = m.xyz;
  gl_Position = projectionMatrix * viewMatrix * m;
}`

const GAS_FRAG = /* glsl */ `
uniform float uGiro, uR;
uniform mat4 uPlano;
uniform vec3 uH;
uniform vec2 uCentroPx;
uniform float uSombraPx;
varying vec3 vLocal;
varying vec3 vMundo;
${RUIDO}
${DOMINIO}
void main() {
#ifdef DELANTE
  if (distance(vMundo, cameraPosition) > distance(uH, cameraPosition) || distance(gl_FragCoord.xy, uCentroPx) > uSombraPx * 1.04) discard;
#endif
  float r = length(vLocal.xz);
  float ang = atan(vLocal.z, vLocal.x);
  float w = 0.5 * pow(r / uR, -1.5);
  float a2 = ang - uGiro * w;
  float lr = log(r);
  float n = fbm3(vec3(cos(a2) * 2.5, sin(a2) * 2.5, lr * 5.0 - a2 * 0.6));
  float vetas = pow(1.0 - abs(2.0 * fbm3(vec3(cos(a2) * 6.0, sin(a2) * 6.0, lr * 14.0)) - 1.0), 4.0);
  float k = clamp((r / uR - 1.3) / 4.9, 0.0, 1.0);
  float perfil = smoothstep(0.0, 0.03, k) * pow(1.0 - k, 2.4);
  vec3 c = mix(vec3(1.0, 0.95, 0.9) * 2.2, vec3(0.25, 0.5, 1.0), smoothstep(0.0, 0.3, k));
  c = mix(c, vec3(0.35, 0.2, 0.85) * 0.7, smoothstep(0.35, 1.0, k));
  vec3 tang = normalize(mat3(uPlano) * vec3(-sin(ang), 0.0, cos(ang)));
  float dop = 1.0 + 0.8 * dot(tang, normalize(cameraPosition - vMundo));
  vec3 col = c * perfil * (0.25 + 1.3 * n * n + 0.9 * vetas) * dop * dop * 0.22;
  col += vec3(0.7, 0.85, 1.0) * frenteDominio(vMundo) * perfil * 1.2;
  float a = dentroDominio(vMundo);
  gl_FragColor = vec4(min(col * a, vec3(4.0)), 1.0);
}`

// ---------- cielo ----------
const CIELO_VERT = /* glsl */ `
varying vec3 vMundo;
void main() {
  vec4 m = modelMatrix * vec4(position, 1.0);
  vMundo = m.xyz;
  gl_Position = projectionMatrix * viewMatrix * m;
}`

// se hornea una vez en un cubemap al cargar (la nebulosa es cara: 12 ruidos por píxel); en vivo solo se lee
const CIELO_HORNO_FRAG = /* glsl */ `
uniform float uT;
uniform vec3 uH;
varying vec3 vMundo;
${RUIDO}
float estrellas(vec3 d, float escala, float umbral) {
  vec3 p = d * escala;
  vec3 i = floor(p);
  vec3 f = fract(p) - 0.5;
  float h = hash3(i);
  if (h < umbral) return 0.0;
  vec3 o = vec3(hash3(i + 1.3), hash3(i + 2.7), hash3(i + 4.1)) - 0.5;
  float dd = length(f - o * 0.5);
  float tw = 0.7 + 0.3 * sin(uT * (1.0 + 3.0 * hash3(i + 7.7)) + h * 40.0);
  return smoothstep(0.16, 0.0, dd) * (h - umbral) / (1.0 - umbral) * tw;
}
void main() {
  vec3 d = normalize(vMundo - cameraPosition);
  vec3 dH = normalize(uH - cameraPosition);
  float n1 = fbm3(d * 2.1 + vec3(0.0, uT * 0.004, 0.0));
  float n2 = fbm3(d * 4.6 + 7.0);
  float n3 = fbm3(d * 9.0 - 3.0);
  vec3 col = vec3(0.004, 0.007, 0.025);
  col += vec3(0.08, 0.22, 0.85) * pow(n1, 3.2) * 1.3;
  col += vec3(0.38, 0.16, 0.75) * pow(n2, 4.0) * 1.1;
  col += vec3(0.6, 0.75, 1.0) * pow(n3 * n1, 3.0) * 0.6;
  // la luz del agujero tiñe el cielo a su alrededor
  float g = max(dot(d, dH), 0.0);
  col += vec3(0.25, 0.45, 1.0) * pow(g, 18.0) * 0.5 + vec3(0.5, 0.65, 1.0) * pow(g, 90.0) * 0.6;
  col += vec3(0.85, 0.9, 1.0) * (estrellas(d, 210.0, 0.93) * 1.6 + estrellas(d, 520.0, 0.965) * 0.9);
  gl_FragColor = vec4(col, 1.0);
}`

const CIELO_FRAG = /* glsl */ `
uniform samplerCube uCielo;
varying vec3 vMundo;
${DOMINIO}
void main() {
  vec3 d = normalize(vMundo - cameraPosition);
  vec3 col = textureCube(uCielo, d).rgb + vec3(0.7, 0.85, 1.0) * frenteDominio(vMundo) * 1.5;
  gl_FragColor = vec4(col * dentroDominio(vMundo), 1.0);
}`

// ---------- estrellas cercanas (paralaje) ----------
const PUNTOS_VERT = /* glsl */ `
attribute float aSemilla;
uniform float uT, uPx;
varying float vA;
${DOMINIO}
void main() {
  vec4 m = modelMatrix * vec4(position, 1.0);
  vec4 mv = viewMatrix * m;
  gl_Position = projectionMatrix * mv;
  gl_PointSize = max(1.0, uPx * (0.4 + aSemilla) / -mv.z);
  vA = (0.55 + 0.45 * sin(uT * (0.8 + 2.0 * aSemilla) + aSemilla * 60.0)) * dentroDominio(m.xyz);
}`
const PUNTOS_FRAG = /* glsl */ `
varying float vA;
void main() {
  float a = smoothstep(0.5, 0.0, length(gl_PointCoord - 0.5)) * vA;
  gl_FragColor = vec4(vec3(0.75, 0.86, 1.0) * 1.6 * a, a);
}`

// ---------- información infinita: corrientes de luz y kanji que caen en espiral al agujero ----------
const CAMINO = /* glsl */ `
uniform float uFlujo, uInfo;
uniform vec3 uH, uEje, uMin, uTam;
vec3 rotar(vec3 v, vec3 k, float a) { return v * cos(a) + cross(k, v) * sin(a) + k * dot(k, v) * (1.0 - cos(a)); }
vec3 camino(vec3 p0, float s) {
  vec3 rel = p0 - uH;
  return uH + rotar(rel, uEje, s * s * 3.6) * (1.0 - pow(s, 1.6));
}
float progreso(vec4 sem) { return fract(uFlujo * (0.05 + 0.08 * sem.w) + sem.x * 7.13 + sem.y * 3.71); }`

const LINEAS_VERT = /* glsl */ `
attribute vec4 aS;
attribute float aCola;
varying float vA;
${CAMINO}
${DOMINIO}
void main() {
  vec3 p0 = uMin + aS.xyz * uTam;
  float s = progreso(aS);
  float sc = max(0.0, s - aCola * (0.01 + 0.035 * s));
  vec3 w = camino(p0, sc);
  vA = smoothstep(0.0, 0.08, s) * (1.0 - smoothstep(0.85, 1.0, s)) * uInfo * (1.0 - aCola) * dentroDominio(w);
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`
const LINEAS_FRAG = /* glsl */ `
varying float vA;
void main() { gl_FragColor = vec4(vec3(0.6, 0.8, 1.0) * 2.2 * vA, vA); }`

const KANJI_VERT = /* glsl */ `
attribute vec4 aS;
attribute float aCelda;
uniform float uPx;
varying float vA;
varying float vCelda;
${CAMINO}
${DOMINIO}
void main() {
  vec3 p0 = uMin + aS.xyz * uTam;
  float s = progreso(aS.yzwx);
  vec3 w = camino(p0, s);
  vec4 mv = viewMatrix * vec4(w, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(uPx * (0.6 + aS.w * 0.8) / -mv.z, 0.0, 120.0);
  vA = smoothstep(0.0, 0.1, s) * (1.0 - smoothstep(0.8, 1.0, s)) * uInfo * dentroDominio(w);
  vCelda = aCelda;
}`
const KANJI_FRAG = /* glsl */ `
uniform sampler2D uAtlas;
varying float vA;
varying float vCelda;
void main() {
  vec2 celda = vec2(mod(vCelda, 8.0), floor(vCelda / 8.0));
  vec2 uv = (celda + vec2(gl_PointCoord.x, 1.0 - gl_PointCoord.y)) / 8.0;
  float m = texture2D(uAtlas, uv).r;
  float a = m * vA;
  gl_FragColor = vec4(mix(vec3(0.55, 0.78, 1.0), vec3(1.0), m) * 1.8 * a, a);
}`

// ---------- barrera del dominio ----------
const BARRERA_VERT = /* glsl */ `
varying vec3 vN, vV, vP;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal);
  vV = normalize(-mv.xyz);
  vP = position;
  gl_Position = projectionMatrix * mv;
}`
const BARRERA_FRAG = /* glsl */ `
uniform float uT, uFuerza;
varying vec3 vN, vV, vP;
${RUIDO}
void main() {
  float f = 1.0 - abs(dot(normalize(vN), normalize(vV)));
  float n = ruido3(vP * 7.0 + uT * 0.8);
  vec3 col = vec3(0.45, 0.68, 1.0) * (pow(f, 2.4) * 2.4 + 0.05) + vec3(0.92, 0.96, 1.0) * pow(f, 9.0) * 2.5;
  col *= 0.75 + 0.5 * n;
  gl_FragColor = vec4(col * uFuerza, 1.0);
}`

// ---------- lente gravitacional ----------
const LENTE = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uCentro: { value: new THREE.Vector2(0.5, 0.5) },
    uRs: { value: 0.1 }, // radio de la sombra, en alturas de pantalla (coordenada v)
    uAspecto: { value: 1 },
    uActivo: { value: 0 },
    uNegro: { value: 0 },
    uAltoPx: { value: 900 },
    uVisible: { value: 0 }, // el anillo solo existe cuando el dominio ya alcanzó al agujero
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uCentro;
    uniform float uRs, uAspecto, uActivo, uNegro, uAltoPx, uVisible;
    varying vec2 vUv;
    void main() {
      vec4 base = texture2D(tDiffuse, vUv);
      if (uActivo < 0.5) { gl_FragColor = vec4(base.rgb * (1.0 - uNegro), 1.0); return; }
      vec2 d = (vUv - uCentro) * vec2(uAspecto, 1.0);
      float r = max(length(d), 1e-5);
      float re = uRs * 1.32;                 // radio de Einstein
      float rf = r - re * re / r;            // de dónde viene la luz (lente puntual)
      vec2 fuente = uCentro + (d / r) * rf / vec2(uAspecto, 1.0);
      vec3 c = texture2D(tDiffuse, clamp(fuente, 0.001, 0.999)).rgb;
      float dentro = step(0.0, fuente.x) * step(fuente.x, 1.0) * step(0.0, fuente.y) * step(fuente.y, 1.0);
      c *= mix(0.4, 1.0, dentro);
      // lejos del agujero la imagen vuelve a ser la directa, sin costura
      vec3 col = mix(c, base.rgb, smoothstep(re * 5.0, re * 9.0, r));
      float px = 1.0 / uAltoPx;
      float anillo = exp(-pow((r - uRs * 1.03) / (uRs * 0.022 + px * 1.2), 2.0));
      col += vec3(0.75, 0.88, 1.0) * anillo * 1.1 * uVisible;
      float sombra = 1.0 - smoothstep(uRs - px * 1.5, uRs + px * 1.5, r);
      col = mix(col, vec3(0.0), sombra);
      gl_FragColor = vec4(min(col, vec3(8.0)) * (1.0 - uNegro), 1.0);
    }`,
}

function halo() {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const g = c.getContext('2d')!
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64)
  grad.addColorStop(0, 'rgba(255,255,255,1)')
  grad.addColorStop(0.2, 'rgba(200,225,255,0.5)')
  grad.addColorStop(1, 'rgba(120,170,255,0)')
  g.fillStyle = grad
  g.fillRect(0, 0, 128, 128)
  return new THREE.Sprite(
    new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }),
  )
}

async function atlasKanji() {
  const c = document.createElement('canvas')
  c.width = c.height = 512
  const g = c.getContext('2d')!
  const fuente = '600 50px "Shippori Mincho B1", "Yu Mincho", "Noto Serif JP", serif'
  try {
    await Promise.race([document.fonts.load(fuente, KANJI), new Promise((r) => setTimeout(r, 1500))])
  } catch {
    /* la fuente del sistema sirve */
  }
  g.fillStyle = '#000'
  g.fillRect(0, 0, 512, 512)
  g.fillStyle = '#fff'
  g.font = fuente
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  const chars = [...KANJI]
  for (let i = 0; i < 64; i++) g.fillText(chars[i % chars.length], (i % 8) * 64 + 32, Math.floor(i / 8) * 64 + 34)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.NoColorSpace
  return t
}

export async function crearEscenaVacio(canvas: HTMLCanvasElement): Promise<EscenaVacio> {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' })
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.0
  renderer.setClearColor(0x000000, 1)

  const calidad = nivelCalidad()
  // cantidades según el equipo (alta: tarjeta dedicada; media: integrada tipo Ryzen 5 / Vega; baja: celular)
  const N = segun({
    alta: { disco: 160000, estrellas: 4500, lineas: 6000, kanji: 800, cubo: 1024 },
    media: { disco: 70000, estrellas: 2500, lineas: 3000, kanji: 450, cubo: 512 },
    baja: { disco: 32000, estrellas: 1400, lineas: 1500, kanji: 250, cubo: 512 },
  })
  // con menos partículas, cada una brilla un poco más para que el disco se vea igual de denso
  const brilloDisco = 0.16 * Math.sqrt(160000 / N.disco)
  const fondo = new THREE.Scene()
  const frente = new THREE.Scene()
  const camara = new THREE.PerspectiveCamera(50, 1, 0.03, 600)

  const comunes = {
    uCentroD: { value: new THREE.Vector3() },
    uRadioD: { value: 0.01 },
  }

  // plano del disco: inclinado hacia la cámara para verlo apenas desde arriba, con el horizonte un poco ladeado
  const plano = new THREE.Matrix4().compose(
    AGUJERO,
    new THREE.Quaternion().setFromEuler(new THREE.Euler(THREE.MathUtils.degToRad(13), 0, THREE.MathUtils.degToRad(-9), 'XYZ')),
    new THREE.Vector3(1, 1, 1),
  )
  const eje = new THREE.Vector3(0, 1, 0).applyMatrix4(new THREE.Matrix4().extractRotation(plano)).normalize()

  // ---- cielo: la nebulosa se hornea una vez en un cubemap
  const esferaCielo = new THREE.SphereGeometry(RADIO_CIELO, 64, 32)
  const cubo = new THREE.WebGLCubeRenderTarget(N.cubo, { type: THREE.HalfFloatType, generateMipmaps: false })
  {
    const horno = new THREE.Scene()
    const matHorno = new THREE.ShaderMaterial({
      uniforms: { uT: { value: 0 }, uH: { value: AGUJERO } },
      vertexShader: CIELO_VERT,
      fragmentShader: CIELO_HORNO_FRAG,
      side: THREE.BackSide,
      depthWrite: false,
    })
    horno.add(new THREE.Mesh(esferaCielo, matHorno))
    const camCubo = new THREE.CubeCamera(1, RADIO_CIELO * 2, cubo)
    camCubo.update(renderer, horno)
    matHorno.dispose()
  }
  const matCielo = new THREE.ShaderMaterial({
    uniforms: { ...comunes, uCielo: { value: cubo.texture } },
    vertexShader: CIELO_VERT,
    fragmentShader: CIELO_FRAG,
    side: THREE.BackSide,
    depthWrite: false,
  })
  const cielo = new THREE.Mesh(esferaCielo, matCielo)
  cielo.renderOrder = -10
  fondo.add(cielo)

  // ---- estrellas cercanas
  const nEstrellas = N.estrellas
  const ge = new THREE.BufferGeometry()
  const pe = new Float32Array(nEstrellas * 3)
  for (let i = 0; i < nEstrellas; i++) {
    const v = new THREE.Vector3().randomDirection().multiplyScalar(25 + Math.random() * 90)
    pe.set([v.x, v.y, v.z], i * 3)
  }
  ge.setAttribute('position', new THREE.BufferAttribute(pe, 3))
  ge.setAttribute('aSemilla', new THREE.BufferAttribute(Float32Array.from({ length: nEstrellas }, () => Math.random()), 1))
  const matEstrellas = new THREE.ShaderMaterial({
    uniforms: { ...comunes, uT: { value: 0 }, uPx: { value: 100 } },
    vertexShader: PUNTOS_VERT,
    fragmentShader: PUNTOS_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  })
  const estrellas = new THREE.Points(ge, matEstrellas)
  estrellas.frustumCulled = false
  fondo.add(estrellas)

  // ---- disco: partículas + gas, en el fondo (pasan por la lente) y su parte delantera en el frente
  const nDisco = N.disco
  const gd = new THREE.BufferGeometry()
  const ad = new Float32Array(nDisco * 4)
  for (let i = 0; i < nDisco; i++) {
    const r = R * (1.3 + 4.9 * Math.random() ** 1.9)
    const alto = (Math.random() + Math.random() + Math.random() - 1.5) * 0.05 * r
    ad.set([r, Math.random() * Math.PI * 2, alto, Math.random() ** 2], i * 4)
  }
  gd.setAttribute('position', new THREE.BufferAttribute(new Float32Array(nDisco * 3), 3))
  gd.setAttribute('aDisco', new THREE.BufferAttribute(ad, 4))
  const usDisco = () => ({
    ...comunes,
    uGiro: { value: 0 },
    uPx: { value: 30 },
    uR: { value: R },
    uBrillo: { value: brilloDisco },
    uPlano: { value: plano },
    uH: { value: AGUJERO },
    uCentroPx: { value: new THREE.Vector2() },
    uSombraPx: { value: 0 },
  })
  const discoMat = (delante: boolean) =>
    new THREE.ShaderMaterial({
      uniforms: usDisco(),
      vertexShader: DISCO_VERT,
      fragmentShader: DISCO_FRAG,
      defines: delante ? { DELANTE: 1 } : {},
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  const gasMat = (delante: boolean) =>
    new THREE.ShaderMaterial({
      uniforms: usDisco(),
      vertexShader: GAS_VERT,
      fragmentShader: GAS_FRAG,
      defines: delante ? { DELANTE: 1 } : {},
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    })
  const anilloGeo = new THREE.RingGeometry(R * 1.3, R * 6.4, 256, 6).rotateX(-Math.PI / 2)
  const capas = [discoMat(false), discoMat(true), gasMat(false), gasMat(true)]
  const [mDiscoAtras, mDiscoDelante, mGasAtras, mGasDelante] = capas
  const gasAtras = new THREE.Mesh(anilloGeo, mGasAtras)
  const discoAtras = new THREE.Points(gd, mDiscoAtras)
  fondo.add(gasAtras, discoAtras)
  const gasDelante = new THREE.Mesh(anilloGeo, mGasDelante)
  const discoDelante = new THREE.Points(gd, mDiscoDelante)
  for (const o of [gasAtras, discoAtras, gasDelante, discoDelante]) o.frustumCulled = false
  frente.add(gasDelante, discoDelante)

  // ---- información infinita
  const flujo = {
    uFlujo: { value: 0 },
    uInfo: { value: 0 },
    uH: { value: AGUJERO },
    uEje: { value: eje },
    uMin: { value: new THREE.Vector3(-12, -5, -8) },
    uTam: { value: new THREE.Vector3(26, 15, 18) },
  }
  const nLineas = N.lineas
  const gl = new THREE.BufferGeometry()
  const sl = new Float32Array(nLineas * 2 * 4)
  const cola = new Float32Array(nLineas * 2)
  for (let i = 0; i < nLineas; i++) {
    const s = [Math.random(), Math.random(), Math.random(), Math.random()]
    sl.set(s, i * 8)
    sl.set(s, i * 8 + 4)
    cola[i * 2 + 1] = 1
  }
  gl.setAttribute('position', new THREE.BufferAttribute(new Float32Array(nLineas * 2 * 3), 3))
  gl.setAttribute('aS', new THREE.BufferAttribute(sl, 4))
  gl.setAttribute('aCola', new THREE.BufferAttribute(cola, 1))
  const matLineas = new THREE.ShaderMaterial({
    uniforms: { ...comunes, ...flujo },
    vertexShader: LINEAS_VERT,
    fragmentShader: LINEAS_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  })
  const lineas = new THREE.LineSegments(gl, matLineas)
  lineas.frustumCulled = false
  frente.add(lineas)

  const nKanji = N.kanji
  const gk = new THREE.BufferGeometry()
  gk.setAttribute('position', new THREE.BufferAttribute(new Float32Array(nKanji * 3), 3))
  gk.setAttribute('aS', new THREE.BufferAttribute(Float32Array.from({ length: nKanji * 4 }, () => Math.random()), 4))
  gk.setAttribute('aCelda', new THREE.BufferAttribute(Float32Array.from({ length: nKanji }, () => Math.floor(Math.random() * 64)), 1))
  const matKanji = new THREE.ShaderMaterial({
    uniforms: { ...comunes, ...flujo, uPx: { value: 200 }, uAtlas: { value: await atlasKanji() } },
    vertexShader: KANJI_VERT,
    fragmentShader: KANJI_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  })
  const kanji = new THREE.Points(gk, matKanji)
  kanji.frustumCulled = false
  frente.add(kanji)

  // ---- Gojo
  const gltf = await new GLTFLoader().loadAsync('/modelos/gojo.glb')
  const gojo = gltf.scene
  // el GLB de Tripo muestra la cara a ~42° de +Z (medido para el Púrpura): se gira para que mire de frente
  gojo.rotation.y = THREE.MathUtils.degToRad(-42)
  gojo.updateMatrixWorld(true)
  const caja = new THREE.Box3().setFromObject(gojo)
  const centro = caja.getCenter(new THREE.Vector3())
  gojo.position.set(-centro.x, -caja.min.y, -centro.z)
  const alto = caja.max.y - caja.min.y
  const flotar = new THREE.Group()
  flotar.scale.setScalar(1 / alto)
  flotar.add(gojo)
  frente.add(flotar)
  // el centro de la caja se corre hacia el brazo extendido: el pecho se mide con la mediana del torso
  flotar.updateMatrixWorld(true)
  const xs: number[] = [], zs: number[] = []
  const v = new THREE.Vector3()
  gojo.traverse((o) => {
    const m = o as THREE.Mesh
    if (!m.isMesh) return
    const p = m.geometry.attributes.position
    for (let i = 0; i < p.count; i += 3) {
      v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld)
      if (v.y > 0.5 && v.y < 0.7) {
        xs.push(v.x)
        zs.push(v.z)
      }
    }
  })
  const mediana = (a: number[]) => (a.length ? a.sort((x, y) => x - y)[a.length >> 1] : 0)
  const PECHO = new THREE.Vector3(mediana(xs), 0.64, mediana(zs) + 0.05)

  const cieloLuz = new THREE.HemisphereLight(0x7088ff, 0x06040c, 0)
  const contra = new THREE.DirectionalLight(0x9cc0ff, 0) // la luz del disco, por detrás
  contra.position.copy(AGUJERO).normalize().multiplyScalar(5)
  const relleno = new THREE.DirectionalLight(0xb9a8ff, 0)
  relleno.position.set(-2, 1.2, 2.5)
  const luzPecho = new THREE.PointLight(0xbfd6ff, 0, 3, 2)
  luzPecho.position.copy(PECHO).add(new THREE.Vector3(0, 0, 0.15))
  frente.add(cieloLuz, contra, relleno, luzPecho)

  const semilla = halo()
  semilla.position.copy(PECHO)
  frente.add(semilla)

  // ---- barrera
  const matBarrera = new THREE.ShaderMaterial({
    uniforms: { uT: { value: 0 }, uFuerza: { value: 0 } },
    vertexShader: BARRERA_VERT,
    fragmentShader: BARRERA_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  })
  const barrera = new THREE.Mesh(new THREE.SphereGeometry(1, 96, 48), matBarrera)
  barrera.position.copy(PECHO)
  frente.add(barrera)
  comunes.uCentroD.value.copy(PECHO)

  // ---- composición: fondo → lente → frente encima → brillo
  const compositor = new EffectComposer(renderer)
  compositor.addPass(new RenderPass(fondo, camara))
  const lente = new ShaderPass(LENTE)
  compositor.addPass(lente)
  const paseFrente = new RenderPass(frente, camara)
  paseFrente.clear = false
  paseFrente.clearDepth = true
  compositor.addPass(paseFrente)
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.75, 0.5, 0.72)
  compositor.addPass(bloom)
  compositor.addPass(new OutputPass())

  let pxPorMetro = 1000
  let altoPx = 900
  let dpr = 1
  // resolución dinámica: si los cuadros tardan, baja la densidad de píxeles (y la vuelve a subir si sobra)
  const gobernador = crearGobernador(() => ajustar(), calidad === 'alta' ? 0.6 : 0.5)
  const ajustar = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight
    if (!w || !h) return
    const tope = calidad === 'alta' ? 1.6e6 : calidad === 'media' ? 1.0e6 : 0.6e6
    dpr = Math.min(window.devicePixelRatio || 1, DPR_MAX[calidad], Math.sqrt(tope / (w * h))) * gobernador.escala
    renderer.setPixelRatio(dpr)
    renderer.setSize(w, h, false)
    compositor.setPixelRatio(dpr)
    compositor.setSize(w, h)
    camara.aspect = w / h
    camara.fov = w / h < 0.8 ? 64 : 50
    camara.updateProjectionMatrix()
    altoPx = h * dpr
    pxPorMetro = altoPx / 2 / Math.tan(THREE.MathUtils.degToRad(camara.fov / 2))
  }
  ajustar()

  const pos = new THREE.Vector3(), mira = new THREE.Vector3(), tmp = new THREE.Vector3(), haciaCam = new THREE.Vector3()
  let antes = -1
  let giro = 0
  let fl = 0

  function actualizar(e: EstadoVacio): number {
    const { t } = e
    const dt = antes < 0 ? 0 : Math.min(0.05, Math.max(0, t - antes))
    antes = t
    gobernador.cuadro(t * 1000)
    giro += dt * (0.6 + 2.5 * e.caida * e.caida)
    fl += dt * (0.5 + 1.2 * e.info + 4 * e.caida)

    // ---- cámara: el recorrido, luego la caída en línea recta al centro (cada vez más rápido)
    const c = Math.min(1, Math.max(0, e.camara))
    CAM_POS.getPoint(c, pos)
    CAM_MIRA.getPoint(c, mira)
    if (e.caida > 0) {
      const k = e.caida ** 2.2
      haciaCam.copy(pos).sub(AGUJERO).normalize()
      tmp.copy(AGUJERO).addScaledVector(haciaCam, R * 0.55)
      pos.lerp(tmp, k)
      mira.lerp(AGUJERO, Math.min(1, e.caida * 3))
    }
    const calma = 1 - e.caida
    pos.x += e.puntero.x * 0.08 * calma
    pos.y += e.puntero.y * 0.05 * calma
    const temblor = 0.006 * e.caida
    pos.x += (Math.sin(t * 61) + Math.sin(t * 37)) * temblor
    pos.y += (Math.sin(t * 53) + Math.sin(t * 29)) * temblor
    camara.position.copy(pos)
    camara.lookAt(mira)
    camara.updateMatrixWorld()

    // ---- dominio: radio de la barrera de 1,5 cm a 400 m (crece exponencialmente)
    const rB = 0.015 * Math.pow(400 / 0.015, e.dominio ** 1.15)
    comunes.uRadioD.value = rB
    barrera.scale.setScalar(rB)
    const dCam = camara.position.distanceTo(PECHO)
    // desde afuera se ve el orbe que crece; adentro, el borde se aleja y se apaga
    matBarrera.uniforms.uFuerza.value = e.dominio > 0.001 ? Math.min(1, rB / 0.05) * (1 - THREE.MathUtils.smoothstep(rB, 40, 140)) : 0
    matBarrera.uniforms.uT.value = t
    const destello = e.dominio > 0.001 ? Math.exp(-Math.abs(Math.log(rB / dCam)) * 2.2) : 0

    // ---- Gojo flota; la luz del dominio lo recorta
    flotar.position.y = 0.025 * Math.sin(t * 0.9)
    flotar.rotation.y = 0.05 * Math.sin(t * 0.33)
    const adentro = THREE.MathUtils.smoothstep(e.dominio, 0.55, 0.85)
    cieloLuz.intensity = 0.18 * e.aparece + 0.25 * adentro
    contra.intensity = (0.6 * e.aparece + 2.6 * adentro) * calma
    relleno.intensity = 0.35 * adentro
    luzPecho.intensity = e.semilla * 0.8
    semilla.material.opacity = e.semilla * 0.9
    semilla.scale.setScalar(0.06 + 0.22 * e.semilla + 0.02 * Math.sin(t * 13))

    // ---- disco, cielo, corrientes
    const px = pxPorMetro
    for (const m of capas) m.uniforms.uGiro.value = giro
    mDiscoAtras.uniforms.uPx.value = mDiscoDelante.uniforms.uPx.value = 0.05 * px
    matEstrellas.uniforms.uT.value = t
    matEstrellas.uniforms.uPx.value = 0.16 * px
    matLineas.uniforms.uFlujo.value = matKanji.uniforms.uFlujo.value = fl
    matLineas.uniforms.uInfo.value = matKanji.uniforms.uInfo.value = e.info
    matKanji.uniforms.uPx.value = 0.32 * px

    // ---- lente: centro y radio aparente de la sombra
    tmp.copy(AGUJERO).project(camara)
    const dist = camara.position.distanceTo(AGUJERO)
    const delante = tmp.z < 1 && camara.getWorldDirection(haciaCam).dot(tmp.copy(AGUJERO).sub(camara.position)) > 0
    const u = lente.uniforms
    u.uAspecto.value = camara.aspect
    u.uAltoPx.value = altoPx
    u.uVisible.value = THREE.MathUtils.smoothstep(rB, AGUJERO.distanceTo(PECHO) * 0.8, AGUJERO.distanceTo(PECHO) + R * 4)
    if (dist <= R * 1.02) {
      u.uActivo.value = 0
      u.uNegro.value = 1
    } else {
      tmp.copy(AGUJERO).project(camara)
      u.uCentro.value.set(tmp.x * 0.5 + 0.5, tmp.y * 0.5 + 0.5)
      const ang = Math.asin(Math.min(1, R / dist))
      u.uRs.value = (Math.tan(ang) / Math.tan(THREE.MathUtils.degToRad(camara.fov / 2))) * 0.5
      u.uActivo.value = delante ? 1 : 0
      u.uNegro.value = THREE.MathUtils.smoothstep(e.caida, 0.9, 1)
    }
    // la parte del disco que cruza por delante de la sombra (en píxeles del lienzo)
    const centroPx = new THREE.Vector2(u.uCentro.value.x * canvas.width, u.uCentro.value.y * canvas.height)
    const sombraPx = u.uRs.value * canvas.height
    for (const m of [mDiscoDelante, mGasDelante]) {
      m.uniforms.uCentroPx.value.copy(centroPx)
      m.uniforms.uSombraPx.value = u.uActivo.value > 0.5 ? sombraPx : 0
    }

    bloom.strength = 0.7 + 0.5 * destello + 0.4 * e.caida
    compositor.render()
    return destello
  }

  return {
    actualizar,
    ajustar,
    destruir: () => {
      compositor.dispose()
      renderer.dispose()
      for (const esc of [fondo, frente]) {
        esc.traverse((o) => {
          const m = o as THREE.Mesh
          m.geometry?.dispose()
          const mat = m.material as THREE.Material | THREE.Material[] | undefined
          ;(Array.isArray(mat) ? mat : mat ? [mat] : []).forEach((x) => x.dispose())
        })
      }
      matKanji.uniforms.uAtlas.value.dispose()
      cubo.dispose()
    },
  }
}
