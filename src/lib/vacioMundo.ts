import * as THREE from 'three'
import { segun } from '@/lib/calidad'
import { CENTRO_BARRERA, POSE_GOJO, VACIO } from '@/lib/escena'

/*
  El Vacío Infinito (無量空処) dentro del mismo mundo 3D de la portada.
  La barrera del dominio nace en Gojo y se expande. Al pasar, el santuario se desintegra; después, a oscuras, el splat
  del vacío se abre desde el agujero hacia afuera (los modificadores de Spark están en SplatViewer: también hacen
  girar el remolino del splat).
  Aquí:
    - la barrera;
    - el cielo del vacío: azul noche con nebulosas que giran muy lento alrededor del eje del agujero y estrellas que
      titilan (las nebulosas se hornean una vez en un cubemap; las estrellas se calculan por píxel para que queden
      nítidas con el 55 mm);
    - motas de luz que caen al agujero siguiendo los brazos del remolino (la absorción);
    - una esfera negra que refuerza el agujero (escribe profundidad: nada de lo que está detrás se cuela al orbitar);
    - la lluvia de información: con cada latido, kanji, cuadros como recuerdos y destellos caen al agujero;
    - el aura de Gojo: chispas azules que salen de su cuerpo y se quedan atrás mientras vuela;
    - las líneas de concentración (集中線), que crecen al caer al agujero al final de la portada.
  El agujero de three.js de antes (lente, disco de acreción) está en _retirado/vacioMundo_threejs.ts.
  Coordenadas: las del visor (ver escena.ts).
*/

/** Gojo en el splat del santuario: de sus manos nace la barrera (y ahí mismo está el Gojo del vacío). */
export const CENTRO_DOMINIO = new THREE.Vector3(...CENTRO_BARRERA)
const AGUJERO = new THREE.Vector3(...VACIO.agujero)
const EJE = new THREE.Vector3(...VACIO.eje)
const R = VACIO.radioAgujero
const RADIO_CIELO = 380

/**
 * Giro del remolino (rad/s, el de los brazos lejos del agujero): una vuelta cada ~30 s; cerca del negro, bastante más
 * rápido (ver el modificador del splat en SplatViewer). Lo usan el splat y las estelas.
 */
export const GIRO_REMOLINO = 0.21
/** El cosmos de fondo gira más lento, en el mismo sentido. */
const GIRO_CIELO = 0.02

/** Radio de la barrera (m) según el avance 0..1: de 2 cm a 1 km, creciendo exponencialmente. */
export const radioDominio = (v: number) => (v <= 0 ? 0 : 0.02 * Math.pow(1000 / 0.02, Math.min(1, v) ** 1.1))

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

// ---------- cielo ----------
const CIELO_VERT = /* glsl */ `
varying vec3 vMundo;
void main() {
  vec4 m = modelMatrix * vec4(position, 1.0);
  vMundo = m.xyz;
  gl_Position = projectionMatrix * viewMatrix * m;
}`

// se hornea una vez: azul noche casi negro, más claro hacia el agujero, nubes azules, velos verde agua y filamentos
const CIELO_HORNO_FRAG = /* glsl */ `
uniform vec3 uEje;
varying vec3 vMundo;
${RUIDO}
void main() {
  vec3 d = normalize(vMundo - cameraPosition);
  float hacia = dot(d, -uEje);
  vec3 col = vec3(0.003, 0.006, 0.018);
  col += vec3(0.006, 0.018, 0.055) * smoothstep(-0.3, 1.0, hacia);
  float n1 = fbm3(d * 1.8);
  float n2 = fbm3(d * 4.2 + 7.0);
  float n3 = fbm3(d * 9.5 - 3.0);
  col += vec3(0.02, 0.07, 0.2) * pow(n1, 3.0) * 1.5;
  col += vec3(0.01, 0.09, 0.12) * pow(n2, 4.0) * 1.3;
  col += vec3(0.35, 0.5, 0.85) * pow(n3 * n1, 4.0) * 0.45;
  gl_FragColor = vec4(col, 1.0);
}`

// en vivo: el cubemap girado + estrellas por píxel que titilan. Tapa el cielo del choque (uVacio) primero en negro y
// se enciende (uLuz) cuando el vacío se abre
const CIELO_FRAG = /* glsl */ `
uniform samplerCube uCielo;
uniform float uVacio, uLuz, uT;
uniform mat3 uGiro;
varying vec3 vMundo;
float hash3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float estrella(vec3 d, float escala, float umbral) {
  vec3 p = d * escala;
  vec3 i = floor(p);
  float h = hash3(i);
  if (h < umbral) return 0.0;
  vec3 o = vec3(hash3(i + 1.3), hash3(i + 2.7), hash3(i + 4.1));
  float px = length(fwidth(p));
  float r = length(p - i - o);
  float nucleo = 1.0 - smoothstep(0.06, 0.06 + 1.2 * px, r);
  float titila = 0.55 + 0.45 * sin(uT * (0.7 + 2.6 * o.x) + h * 91.0);
  return nucleo * (h - umbral) / (1.0 - umbral) * titila;
}
void main() {
  vec3 d = uGiro * normalize(vMundo - cameraPosition);
  vec3 col = textureCube(uCielo, d).rgb;
  col += vec3(0.72, 0.84, 1.0) * (estrella(d, 640.0, 0.984) * 1.1 + estrella(d, 230.0, 0.993) * 1.8);
  gl_FragColor = vec4(col * uLuz, uVacio);
}`

// ---------- estelas que caen al agujero ----------
// cada estela baja por un brazo del remolino (θ = θ0 + 4·ln(r0/r), como las vetas del .blend), por la superficie del
// embudo, acelerando; es una línea de la cabeza a la cola (la cola es la misma estela un instante antes, así que se
// alarga sola donde va más rápido, cerca del negro) y vuelve a empezar afuera
const ESTELAS_VERT = /* glsl */ `
attribute vec4 aMota;      // r0 (en radios del agujero), θ0, fase, velocidad
attribute float aCapa;     // desfase sobre el eje (como las capas del remolino)
attribute float aCola;     // 0 cabeza, 1 cola
uniform float uT, uR, uHondo, uGiro, uPulso, uAbre;
uniform vec3 uH, uE, uU, uV;
varying float vA;
void main() {
  float fase = fract(uT * aMota.w + aMota.z);
  float f = max(0.0, fase - aCola * (0.05 + 0.05 * uPulso));
  float r0 = aMota.x;
  float rn = 1.03 + (r0 - 1.03) * pow(1.0 - f, 2.2);
  float th = aMota.y + 4.0 * log(r0 / rn) + uGiro;
  float ax = -uHondo / (rn * rn) + aCapa * (0.3 + 0.7 * (rn - 1.0) / 3.4);
  vec3 m = uH + (uU * cos(th) + uV * sin(th)) * rn * uR + uE * ax;
  gl_Position = projectionMatrix * viewMatrix * vec4(m, 1.0);
  float nace = smoothstep(0.0, 0.15, fase);
  float muere = 1.0 - smoothstep(0.86, 1.0, fase);
  vA = nace * muere * (1.0 - aCola) * (0.4 + 0.6 / rn) * (1.0 + uPulso) * uAbre;
}`
const ESTELAS_FRAG = /* glsl */ `
varying float vA;
void main() {
  gl_FragColor = vec4(vec3(0.78, 0.9, 1.0) * 3.0 * vA, vA);
}`

// ---------- líneas de concentración (集中線) ----------
// las del manga, en pantalla: rayas finas que apuntan al agujero desde los bordes, cambian varias veces por segundo y
// se vuelven más largas y más blancas con cada latido del vacío
const RAYAS_VERT = /* glsl */ `
varying vec2 vP;
void main() {
  vP = position.xy;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`
const RAYAS_FRAG = /* glsl */ `
uniform vec2 uCentro;      // el agujero en pantalla (NDC)
uniform float uAspecto, uRadio, uT, uFuerza, uPulso;
varying vec2 vP;
float hash1(float n) { return fract(sin(n * 91.345 + 7.13) * 47453.5453); }
void main() {
  vec2 d = (vP - uCentro) * vec2(uAspecto, 1.0);
  float r = length(d);
  float ang = atan(d.y, d.x) / 6.2831853 + 0.5;
  float cuadro = floor(uT * 9.0);
  float n = 340.0;
  float i = floor(ang * n);
  float h = hash1(i + cuadro * 17.0);
  float h2 = hash1(i * 3.1 + cuadro * 5.0);
  float x = fract(ang * n) - 0.5;
  float ancho = 0.08 + 0.22 * h2;
  float raya = 1.0 - smoothstep(ancho * 0.5, ancho, abs(x));
  // empiezan afuera y llegan más o menos cerca del agujero (con el latido llegan casi al borde)
  float desde = uRadio * (2.2 + 2.6 * h - 1.4 * uPulso);
  float largo = smoothstep(desde, desde + 0.35, r);
  float hay = step(0.62 - 0.25 * uPulso, h);
  float a = raya * largo * hay * uFuerza * (0.14 + 0.36 * uPulso) * (0.5 + 0.5 * h2);
  gl_FragColor = vec4(vec3(0.85, 0.93, 1.0) * a, a);
}`

// ---------- la lluvia de información ----------
// lo que siente quien queda atrapado: con cada latido, una ráfaga de fragmentos (kanji, cuadros como recuerdos,
// destellos) nace por todo el cuadro, delante de la cámara, y cae al agujero acelerando y girando con el remolino.
// Todos los fragmentos se reusan en cada ráfaga (uRafaga cambia el azar): nada se sube a la GPU por ráfaga.
const KANJI_LLUVIA = '無量空処情報知覚伝達生死光音時間視聴触記憶感識永遠流星界意味存在全限思考言葉声色'
const LLUVIA_VERT = /* glsl */ `
attribute vec4 aSemilla;
attribute float aCelda;    // celda del atlas (8 × 8)
attribute float aTipo;     // 0 kanji, 1 cuadro, 2 destello
uniform float uT, uGolpe, uRafaga, uFuerza;
uniform vec3 uCamPos, uCamDer, uCamArr, uCamFrente, uH, uE;
uniform vec2 uTan;
varying vec2 vUv;
varying float vA, vTipo;
float hashL(float n) { return fract(sin(n * 12.9898 + 4.1414) * 43758.5453); }
vec3 rotarEje(vec3 v, vec3 e, float a) { return v * cos(a) + cross(e, v) * sin(a) + e * dot(e, v) * (1.0 - cos(a)); }
void main() {
  float r = mod(uRafaga, 97.0) * 17.31;
  float h1 = hashL(aSemilla.x + r), h2 = hashL(aSemilla.y + r * 1.7), h3 = hashL(aSemilla.z + r * 2.3);
  float h4 = hashL(aSemilla.w + r * 3.1), h5 = hashL(aSemilla.x * 1.9 + aSemilla.w + r), h6 = hashL(aSemilla.y * 2.7 + aSemilla.z + r);
  float s = (uT - uGolpe - h1 * 0.45) / (1.0 + 0.9 * h2);
  vA = 0.0;
  vTipo = aTipo;
  vUv = vec2(0.0);
  if (s <= 0.0 || s >= 1.0 || uFuerza <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  // nace en el cuadro de ese momento (algunos por fuera), a 7–31 m de la cámara
  float d = 7.0 + 24.0 * h3;
  vec2 xy = (vec2(h4, h5) * 2.0 - 1.0) * 1.3;
  vec3 desde = uCamPos + uCamFrente * d + (uCamDer * xy.x * uTan.x + uCamArr * xy.y * uTan.y) * d - uH;
  // cae al agujero acelerando, girando alrededor de su eje
  float e = pow(s, 2.2);
  vec3 p = uH + rotarEje(desde, uE, e * (1.2 + 1.5 * h6)) * (1.0 - e);
  vec4 mv = viewMatrix * vec4(p, 1.0);
  // tamaño según la distancia a la que nace (ángulo en radianes: los kanji, de 1° a 2.7°), así nunca tapan la pantalla
  float tam = (aTipo < 0.5 ? 0.018 + 0.03 * h6 : aTipo < 1.5 ? 0.03 + 0.035 * h6 : 0.014 + 0.016 * h6) * d * (1.0 - 0.6 * e);
  float giro = (h1 - 0.5) * 1.2 + s * (h2 - 0.5) * 3.0;
  mv.xy += mat2(cos(giro), sin(giro), -sin(giro), cos(giro)) * position.xy * tam;
  gl_Position = projectionMatrix * mv;
  vUv = (vec2(mod(aCelda, 8.0), 7.0 - floor(aCelda / 8.0)) + position.xy + 0.5) / 8.0;
  vA = smoothstep(0.0, 0.07, s) * (1.0 - smoothstep(0.7, 1.0, s)) * uFuerza * (0.55 + 0.45 * h4);
}`
const LLUVIA_FRAG = /* glsl */ `
uniform sampler2D uAtlas;
varying vec2 vUv;
varying float vA, vTipo;
void main() {
  vec4 tex = texture2D(uAtlas, vUv);
  vec3 tinte = vTipo < 0.5 ? vec3(0.78, 0.9, 1.0) * 1.7 : vTipo < 1.5 ? vec3(0.85, 0.92, 1.0) * 1.2 : vec3(2.0);
  gl_FragColor = vec4(tex.rgb * tinte, tex.a * vA);
}`

/** Atlas de 8 × 8 celdas: 40 kanji, 16 cuadros (recuerdos borrosos, sin imágenes reales) y 8 destellos. */
function dibujarAtlas(lienzo: HTMLCanvasElement) {
  const c = lienzo.getContext('2d')!
  const L = 128
  c.clearRect(0, 0, lienzo.width, lienzo.height)
  const celda = (i: number) => [(i % 8) * L, Math.floor(i / 8) * L] as const
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.font = `800 ${L * 0.78}px "Shippori Mincho B1", "Yu Mincho", "YuMincho", "Hiragino Mincho ProN", "Noto Serif JP", serif`
  c.fillStyle = '#fff'
  c.shadowColor = 'rgba(150, 200, 255, 0.9)'
  c.shadowBlur = 10
  Array.from(KANJI_LLUVIA).forEach((k, i) => {
    const [x, y] = celda(i)
    c.fillText(k, x + L / 2, y + L / 2 + L * 0.04)
  })
  c.shadowBlur = 0
  // cuadros: apaisados, con un degradado, manchas vagas y un horizonte, y el borde blanco
  let semilla = 7
  const azar = () => ((semilla = (semilla * 16807) % 2147483647) / 2147483647)
  for (let i = 0; i < 16; i++) {
    const [x, y] = celda(40 + i)
    const x0 = x + 10, y0 = y + 24, w = L - 20, h = L - 48
    c.save()
    c.beginPath()
    c.rect(x0, y0, w, h)
    c.clip()
    const g = c.createLinearGradient(x0, y0, x0 + w * azar(), y0 + h)
    g.addColorStop(0, `rgba(${200 + 55 * azar()}, ${210 + 45 * azar()}, 255, ${0.35 + 0.3 * azar()})`)
    g.addColorStop(1, `rgba(40, 60, 110, ${0.15 + 0.2 * azar()})`)
    c.fillStyle = g
    c.fillRect(x0, y0, w, h)
    // manchas suaves de luz y de sombra, como un recuerdo borroso
    for (let j = 0, n = 2 + Math.floor(azar() * 3); j < n; j++) {
      const bx = x0 + w * azar(), by = y0 + h * azar(), br = 10 + 24 * azar()
      const rg = c.createRadialGradient(bx, by, 0, bx, by, br)
      rg.addColorStop(0, azar() < 0.55 ? 'rgba(255, 255, 255, 0.6)' : 'rgba(5, 10, 25, 0.65)')
      rg.addColorStop(1, 'rgba(0, 0, 0, 0)')
      c.fillStyle = rg
      c.fillRect(x0, y0, w, h)
    }
    c.fillStyle = 'rgba(255, 255, 255, 0.35)'
    c.fillRect(x0, y0 + h * (0.45 + 0.35 * azar()), w, 1.5)
    c.restore()
    c.strokeStyle = 'rgba(255, 255, 255, 0.9)'
    c.lineWidth = 3
    c.strokeRect(x0, y0, w, h)
  }
  // destellos: un punto con cuatro rayos
  for (let i = 0; i < 8; i++) {
    const [x, y] = celda(56 + i)
    const cx = x + L / 2, cy = y + L / 2
    const g = c.createRadialGradient(cx, cy, 0, cx, cy, L * 0.45)
    g.addColorStop(0, 'rgba(255, 255, 255, 1)')
    g.addColorStop(0.15, 'rgba(200, 225, 255, 0.6)')
    g.addColorStop(1, 'rgba(120, 170, 255, 0)')
    c.fillStyle = g
    c.fillRect(x, y, L, L)
    c.fillStyle = 'rgba(255, 255, 255, 0.85)'
    const largo = L * (0.3 + 0.15 * azar())
    c.fillRect(cx - largo, cy - 1, largo * 2, 2)
    c.fillRect(cx - 1, cy - largo, 2, largo * 2)
  }
}

// ---------- el aura de Gojo ----------
// chispas azules que nacen sobre su cuerpo, salen hacia afuera y se quedan atrás mientras vuela hacia Sukuna; respiran
// con el mismo ritmo que el tinte azul de su splat
const AURA_VERT = /* glsl */ `
attribute vec4 aSemilla;
uniform float uT, uFuerza, uPx;
uniform vec3 uG, uRumbo;
varying float vA;
void main() {
  float vida = 0.9 + 0.8 * aSemilla.w;
  float f = fract(uT / vida + aSemilla.z);
  vec3 u1 = normalize(cross(uRumbo, vec3(0.0, 1.0, 0.0)));
  vec3 u2 = cross(uRumbo, u1);
  float ang = aSemilla.x * 6.2832 + f * 1.2;
  float a = (aSemilla.y * 2.0 - 1.0) * 0.95;
  // nacen justo afuera de la silueta (no encima del cuerpo, donde parecían nieve) y se abren al quedar atrás
  float radio = 0.45 + 0.1 * sin(aSemilla.x * 18.85 + aSemilla.y * 7.0) + f * (0.3 + 0.4 * aSemilla.w);
  vec3 p = uG + uRumbo * (a - f * (0.6 + 0.9 * aSemilla.z)) + (u1 * cos(ang) + u2 * sin(ang)) * radio;
  vec4 mv = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = max(1.0, uPx * (0.026 + 0.036 * aSemilla.w) / max(-mv.z, 0.1));
  vA = sin(3.14159 * f) * uFuerza * (0.6 + 0.4 * sin(uT * 1.7)) * 0.85;
}`
const AURA_FRAG = /* glsl */ `
varying float vA;
void main() {
  float d = length(gl_PointCoord - 0.5);
  gl_FragColor = vec4(vec3(0.5, 0.78, 1.0) * 1.6, (1.0 - smoothstep(0.1, 0.5, d)) * vA);
}`

// ---------- la barrera: una onda de luz que se expande desde Gojo ----------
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
  vec3 col = vec3(0.45, 0.68, 1.0) * (pow(f, 2.4) * 2.0 + 0.04) + vec3(0.92, 0.96, 1.0) * pow(f, 9.0) * 2.2;
  col *= 0.75 + 0.5 * n;
  gl_FragColor = vec4(col * uFuerza, 1.0);
}`

export type VacioMundo = {
  grupo: THREE.Group
  /** El latido del vacío, 0..1 (pico al golpe, cae en ~1 s): la cámara se sacude y el lente se cierra con él. */
  readonly pulso: number
  /** Hornea el cielo (un tirón de GPU): mejor hacerlo antes de que se abra el dominio. */
  preparar: () => void
  /**
   * `rB`: radio de la barrera (m); `abre`: cuánto se abrió el vacío (0..1); `caida`: la caída al agujero (0..1).
   * Devuelve cuánto tapa ya el cielo del vacío al del choque (0..1; en 1 el del choque ni se dibuja).
   */
  actualizar: (camara: THREE.PerspectiveCamera, t: number, rB: number, abre: number, caida: number) => number
  dispose: () => void
}

export function crearVacio(renderer: THREE.WebGLRenderer): VacioMundo {
  const N = segun({
    alta: { estelas: 5000, cubo: 1024, lluvia: 120, aura: 900 },
    media: { estelas: 3000, cubo: 512, lluvia: 90, aura: 600 },
    baja: { estelas: 1500, cubo: 512, lluvia: 60, aura: 350 },
  })
  const grupo = new THREE.Group()
  grupo.visible = false
  // base del plano del remolino (U, V, E a derechas: de U hacia V es el giro positivo alrededor del eje)
  const U = new THREE.Vector3().crossVectors(EJE, new THREE.Vector3(0, 1, 0)).normalize()
  const V = new THREE.Vector3().crossVectors(EJE, U).normalize()

  // ---- cielo
  const esfera = new THREE.SphereGeometry(RADIO_CIELO, 48, 24)
  const cubo = new THREE.WebGLCubeRenderTarget(N.cubo, { type: THREE.HalfFloatType, generateMipmaps: false })
  let horneado = false
  function preparar() {
    if (horneado) return
    const horno = new THREE.Scene()
    const mat = new THREE.ShaderMaterial({ uniforms: { uEje: { value: EJE } }, vertexShader: CIELO_VERT, fragmentShader: CIELO_HORNO_FRAG, side: THREE.BackSide, depthWrite: false })
    horno.add(new THREE.Mesh(esfera, mat))
    const cam = new THREE.CubeCamera(1, RADIO_CIELO * 2, cubo)
    cam.update(renderer, horno)
    mat.dispose()
    horneado = true
  }
  const giroCielo = new THREE.Matrix3()
  const m4 = new THREE.Matrix4()
  const matCielo = new THREE.ShaderMaterial({
    uniforms: { uCielo: { value: cubo.texture }, uVacio: { value: 0 }, uLuz: { value: 0 }, uT: { value: 0 }, uGiro: { value: giroCielo } },
    vertexShader: CIELO_VERT,
    fragmentShader: CIELO_FRAG,
    side: THREE.BackSide,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  })
  const cielo = new THREE.Mesh(esfera, matCielo)
  cielo.renderOrder = -999 // justo después del cielo del choque (−1000)
  cielo.frustumCulled = false
  grupo.add(cielo)

  // ---- el agujero: negro opaco que escribe profundidad, después de los cielos y antes del splat. Un pelo más chico
  // que el del .blend para no comerse el anillo de fotones que lo rodea. Al abrirse el vacío nace de un punto y crece.
  // De las dos caras: al final de la caída la cámara entra y por dentro también es negro.
  const matAgujero = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, depthWrite: true, side: THREE.DoubleSide })
  const agujero = new THREE.Mesh(new THREE.SphereGeometry(R * 0.97, 64, 32), matAgujero)
  agujero.position.copy(AGUJERO)
  agujero.renderOrder = -990
  grupo.add(agujero)

  // ---- estelas: dos vértices por estela (cabeza y cola), con los mismos datos
  const ge = new THREE.BufferGeometry()
  const am = new Float32Array(N.estelas * 8)
  const ac = new Float32Array(N.estelas * 2)
  const acola = new Float32Array(N.estelas * 2)
  for (let i = 0; i < N.estelas; i++) {
    const d = [1.5 + 2.9 * Math.random(), Math.random() * Math.PI * 2, Math.random(), 0.22 + 0.4 * Math.random()]
    const capa = (Math.random() * 2 - 1) * 2.5
    am.set(d, i * 8)
    am.set(d, i * 8 + 4)
    ac[i * 2] = ac[i * 2 + 1] = capa
    acola[i * 2 + 1] = 1
  }
  ge.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N.estelas * 6), 3))
  ge.setAttribute('aMota', new THREE.BufferAttribute(am, 4))
  ge.setAttribute('aCapa', new THREE.BufferAttribute(ac, 1))
  ge.setAttribute('aCola', new THREE.BufferAttribute(acola, 1))
  const matEstelas = new THREE.ShaderMaterial({
    uniforms: {
      uAbre: { value: 0 },
      uT: { value: 0 },
      uR: { value: R },
      uHondo: { value: VACIO.hondo },
      uGiro: { value: 0 },
      uPulso: { value: 0 },
      uH: { value: AGUJERO },
      uE: { value: EJE },
      uU: { value: U },
      uV: { value: V },
    },
    vertexShader: ESTELAS_VERT,
    fragmentShader: ESTELAS_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  })
  const estelas = new THREE.LineSegments(ge, matEstelas)
  estelas.frustumCulled = false
  // antes del splat: la tinta (que está delante) y los brazos densos del remolino las tapan; el agujero también
  estelas.renderOrder = -5
  grupo.add(estelas)

  // ---- líneas de concentración, en pantalla, encima del vacío
  const matRayas = new THREE.ShaderMaterial({
    uniforms: {
      uCentro: { value: new THREE.Vector2() },
      uAspecto: { value: 1 },
      uRadio: { value: 0.2 },
      uT: { value: 0 },
      uFuerza: { value: 0 },
      uPulso: { value: 0 },
    },
    vertexShader: RAYAS_VERT,
    fragmentShader: RAYAS_FRAG,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  })
  const rayas = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), matRayas)
  rayas.frustumCulled = false
  rayas.renderOrder = 25
  grupo.add(rayas)

  // ---- la lluvia de información: un quad por fragmento, con el atlas dibujado en un canvas (se redibuja cuando
  // llega la fuente de los kanji)
  const lienzoAtlas = document.createElement('canvas')
  lienzoAtlas.width = lienzoAtlas.height = 1024
  dibujarAtlas(lienzoAtlas)
  const atlas = new THREE.CanvasTexture(lienzoAtlas)
  atlas.colorSpace = THREE.SRGBColorSpace
  document.fonts
    ?.load(`800 100px "Shippori Mincho B1"`, KANJI_LLUVIA)
    .then(() => {
      dibujarAtlas(lienzoAtlas)
      atlas.needsUpdate = true
    })
    .catch(() => {})
  const gl = new THREE.InstancedBufferGeometry()
  gl.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3))
  gl.setIndex([0, 1, 2, 0, 2, 3])
  const semillas = new Float32Array(N.lluvia * 4)
  const celdas = new Float32Array(N.lluvia)
  const tipos = new Float32Array(N.lluvia)
  for (let i = 0; i < N.lluvia; i++) {
    for (let j = 0; j < 4; j++) semillas[i * 4 + j] = Math.random() * 100
    const q = Math.random()
    tipos[i] = q < 0.6 ? 0 : q < 0.85 ? 1 : 2
    celdas[i] = tipos[i] === 0 ? Math.floor(Math.random() * 40) : tipos[i] === 1 ? 40 + Math.floor(Math.random() * 16) : 56 + Math.floor(Math.random() * 8)
  }
  gl.setAttribute('aSemilla', new THREE.InstancedBufferAttribute(semillas, 4))
  gl.setAttribute('aCelda', new THREE.InstancedBufferAttribute(celdas, 1))
  gl.setAttribute('aTipo', new THREE.InstancedBufferAttribute(tipos, 1))
  gl.instanceCount = N.lluvia
  const matLluvia = new THREE.ShaderMaterial({
    uniforms: {
      uAtlas: { value: atlas },
      uT: { value: 0 },
      uGolpe: { value: -99 },
      uRafaga: { value: 0 },
      uFuerza: { value: 0 },
      uCamPos: { value: new THREE.Vector3() },
      uCamDer: { value: new THREE.Vector3() },
      uCamArr: { value: new THREE.Vector3() },
      uCamFrente: { value: new THREE.Vector3() },
      uTan: { value: new THREE.Vector2() },
      uH: { value: AGUJERO },
      uE: { value: EJE },
    },
    vertexShader: LLUVIA_VERT,
    fragmentShader: LLUVIA_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  })
  const lluvia = new THREE.Mesh(gl, matLluvia)
  lluvia.frustumCulled = false
  lluvia.renderOrder = 12 // encima del splat; el agujero (que escribe profundidad) se los traga
  grupo.add(lluvia)
  let rafaga = 0
  function soltarRafaga(camara: THREE.PerspectiveCamera, t: number) {
    const u = matLluvia.uniforms
    rafaga++
    u.uRafaga.value = rafaga
    u.uGolpe.value = t
    u.uCamPos.value.copy(camara.position)
    camara.matrixWorld.extractBasis(u.uCamDer.value, u.uCamArr.value, u.uCamFrente.value)
    u.uCamFrente.value.negate()
    const tv = Math.tan(THREE.MathUtils.degToRad(camara.fov) / 2)
    u.uTan.value.set(tv * camara.aspect, tv)
  }

  // ---- el aura de Gojo
  const ga = new THREE.BufferGeometry()
  const semAura = new Float32Array(N.aura * 4)
  for (let i = 0; i < semAura.length; i++) semAura[i] = Math.random()
  ga.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N.aura * 3), 3))
  ga.setAttribute('aSemilla', new THREE.BufferAttribute(semAura, 4))
  const matAura = new THREE.ShaderMaterial({
    uniforms: {
      uT: { value: 0 },
      uFuerza: { value: 0 },
      uPx: { value: 1000 },
      // donde quedó Gojo en la toma (se reubica en el shader del splat)
      uG: { value: new THREE.Vector3(...POSE_GOJO.centro) },
      uRumbo: { value: new THREE.Vector3(...POSE_GOJO.rumbo) },
    },
    vertexShader: AURA_VERT,
    fragmentShader: AURA_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  })
  const aura = new THREE.Points(ga, matAura)
  aura.frustumCulled = false
  aura.renderOrder = 11
  grupo.add(aura)
  const tamDibujo = new THREE.Vector2()

  // ---- el latido: cada 3.5–6.5 s un golpe (sube en 80 ms, cae en ~1 s); mientras cae al agujero, mucho más seguido
  let pulso = 0
  let golpe = -1
  let proximo = 0
  const enPantalla = new THREE.Vector3()
  const borde = new THREE.Vector3()
  const arriba = new THREE.Vector3()

  // ---- la barrera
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
  barrera.position.copy(CENTRO_DOMINIO)
  barrera.renderOrder = 8
  barrera.frustumCulled = false
  grupo.add(barrera)

  function actualizar(camara: THREE.PerspectiveCamera, t: number, rB: number, abre: number, caida: number) {
    grupo.visible = rB > 0.005 || abre > 0.001
    if (!grupo.visible) {
      pulso = 0
      return 0
    }
    preparar()

    // el cielo del vacío tapa el del choque mientras el santuario termina de desintegrarse (todavía apagado: queda
    // negro un instante) y se enciende con el vacío
    const cubre = THREE.MathUtils.smoothstep(rB, 20, 150)
    const luz = THREE.MathUtils.smoothstep(abre, 0.02, 0.55)
    cielo.visible = cubre > 0.001
    matCielo.uniforms.uVacio.value = cubre
    matCielo.uniforms.uLuz.value = luz
    matCielo.uniforms.uT.value = t
    giroCielo.setFromMatrix4(m4.makeRotationAxis(EJE, -GIRO_CIELO * t))
    // la barrera: un orbe que crece; cuando pasa la cámara se ve como una pared de luz que se aleja y se apaga
    const fuerza = Math.min(1, rB / 0.08) * (1 - THREE.MathUtils.smoothstep(rB, 120, 600))
    barrera.visible = fuerza > 0.001
    barrera.scale.setScalar(Math.max(rB, 1e-3))
    matBarrera.uniforms.uT.value = t
    matBarrera.uniforms.uFuerza.value = fuerza
    // el agujero nace de un punto y crece hasta su tamaño en el primer cuarto de la apertura
    const ojo = THREE.MathUtils.smoothstep(abre, 0, 0.26)
    agujero.visible = ojo > 0.001
    agujero.scale.setScalar(Math.max(ojo, 1e-3))
    const vacio = Math.min(cubre, luz)

    // el latido, solo con el vacío entero; cada golpe suelta una ráfaga de información
    if (abre > 0.97) {
      if (t >= proximo) {
        golpe = t
        proximo = t + (3.5 + Math.random() * 3) * (1 - 0.72 * caida)
        soltarRafaga(camara, t)
      }
    } else proximo = t + 1.5
    const s = golpe < 0 ? 99 : t - golpe
    pulso = s < 0.08 ? s / 0.08 : Math.exp(-(s - 0.08) / 0.5)

    // la lluvia y el aura (Gojo es lo último en aparecer)
    matLluvia.uniforms.uT.value = t
    matLluvia.uniforms.uFuerza.value = THREE.MathUtils.smoothstep(abre, 0.9, 1)
    lluvia.visible = abre > 0.9 && t - matLluvia.uniforms.uGolpe.value < 2.5
    const fuerzaAura = THREE.MathUtils.smoothstep(abre, 0.8, 1)
    aura.visible = fuerzaAura > 0.001
    if (aura.visible) {
      matAura.uniforms.uT.value = t
      matAura.uniforms.uFuerza.value = fuerzaAura
      // píxeles por metro a 1 m de la cámara (para el tamaño de las chispas)
      renderer.getDrawingBufferSize(tamDibujo)
      matAura.uniforms.uPx.value = tamDibujo.y / (2 * Math.tan(THREE.MathUtils.degToRad(camara.fov) / 2))
    }

    // las estelas caen cuando el remolino ya está (con la apertura a medias)
    const uAbre = THREE.MathUtils.smoothstep(abre, 0.2, 0.6)
    estelas.visible = uAbre > 0.001
    matEstelas.uniforms.uAbre.value = uAbre
    matEstelas.uniforms.uT.value = t
    matEstelas.uniforms.uGiro.value = GIRO_REMOLINO * t
    matEstelas.uniforms.uPulso.value = pulso

    // las rayas apuntan al agujero en pantalla (si queda detrás de la cámara, no hay)
    enPantalla.copy(AGUJERO).project(camara)
    // al caer al agujero, las líneas de velocidad crecen y llegan casi al borde del negro
    const fuerzaRayas = Math.max(vacio * THREE.MathUtils.smoothstep(abre, 0.5, 1), 1.4 * caida * abre)
    rayas.visible = fuerzaRayas > 0.01 && enPantalla.z < 1
    if (rayas.visible) {
      arriba.set(0, 1, 0).applyQuaternion(camara.quaternion)
      borde.copy(AGUJERO).addScaledVector(arriba, R).project(camara)
      matRayas.uniforms.uCentro.value.set(enPantalla.x, enPantalla.y)
      matRayas.uniforms.uRadio.value = Math.abs(borde.y - enPantalla.y)
      matRayas.uniforms.uAspecto.value = camara.aspect
      matRayas.uniforms.uT.value = t
      matRayas.uniforms.uFuerza.value = fuerzaRayas
      matRayas.uniforms.uPulso.value = Math.max(pulso, caida)
    }
    return cubre
  }

  return {
    grupo,
    get pulso() {
      return pulso
    },
    preparar,
    actualizar,
    dispose() {
      grupo.traverse((o) => {
        const m = o as THREE.Mesh
        m.geometry?.dispose()
        const mat = m.material as THREE.Material | undefined
        mat?.dispose()
      })
      esfera.dispose()
      cubo.dispose()
      atlas.dispose()
    },
  }
}
