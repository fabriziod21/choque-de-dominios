import * as THREE from 'three'
import { segun } from '@/lib/calidad'

/*
  El Vacío Infinito (無量空処) dentro del mismo mundo 3D de la portada.
  La barrera del dominio nace en Gojo y se expande; al pasar, el santuario se desintegra (lo hace un modificador
  de Spark en SplatViewer con `radioDominio`), el cielo del choque se vuelve el vacío y aparece, detrás de donde
  estaba el templo, un agujero negro gigante con su disco de acreción.
  La lente gravitacional se calcula en 3D: cada píxel alrededor del agujero lee el cielo (un cubemap horneado una
  vez) en la dirección desviada por la gravedad, así que se ve bien desde cualquier ángulo al orbitar.
  Todo se dibuja con el renderer normal (sin post-proceso), entre el cielo del choque y los cortes.
  Coordenadas: las del visor (ver escena.ts).
*/

/** Gojo en el splat (Blender (−6.85, −16.8, 0.85)): de sus manos nace la barrera. */
export const CENTRO_DOMINIO = new THREE.Vector3(-6.85, 1.0, 13.8)
/** El agujero: detrás y arriba de donde estaba el templo. */
export const AGUJERO = new THREE.Vector3(0, 16, -55)
export const R_AGUJERO = 7
const RADIO_CIELO = 380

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

const DOMINIO = /* glsl */ `
uniform vec3 uCentroD;
uniform float uRadioD;
float dentroDominio(vec3 w) {
  float d = distance(w, uCentroD);
  return 1.0 - smoothstep(uRadioD * 0.93, uRadioD, d);
}
float frenteDominio(vec3 w) {
  float d = distance(w, uCentroD) / max(uRadioD, 1e-3);
  return smoothstep(0.82, 0.97, d) * (1.0 - smoothstep(0.97, 1.0, d));
}`

// ---------- cielo del vacío (se hornea una vez en un cubemap) ----------
const CIELO_VERT = /* glsl */ `
varying vec3 vMundo;
void main() {
  vec4 m = modelMatrix * vec4(position, 1.0);
  vMundo = m.xyz;
  gl_Position = projectionMatrix * viewMatrix * m;
}`

const CIELO_HORNO_FRAG = /* glsl */ `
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
  return smoothstep(0.16, 0.0, length(f - o * 0.5)) * (h - umbral) / (1.0 - umbral);
}
void main() {
  vec3 d = normalize(vMundo - cameraPosition);
  vec3 dH = normalize(uH - cameraPosition);
  float n1 = fbm3(d * 2.1);
  float n2 = fbm3(d * 4.6 + 7.0);
  float n3 = fbm3(d * 9.0 - 3.0);
  vec3 col = vec3(0.004, 0.007, 0.025);
  col += vec3(0.08, 0.22, 0.85) * pow(n1, 3.2) * 1.1;
  col += vec3(0.38, 0.16, 0.75) * pow(n2, 4.0) * 0.9;
  col += vec3(0.6, 0.75, 1.0) * pow(n3 * n1, 3.0) * 0.5;
  float g = max(dot(d, dH), 0.0);
  col += vec3(0.25, 0.45, 1.0) * pow(g, 14.0) * 0.35;
  col += vec3(0.85, 0.9, 1.0) * (estrellas(d, 210.0, 0.93) * 1.5 + estrellas(d, 520.0, 0.965) * 0.8);
  gl_FragColor = vec4(col, 1.0);
}`

// en vivo: el cubemap aparece encima del cielo del choque a medida que el dominio lo cubre
const CIELO_FRAG = /* glsl */ `
uniform samplerCube uCielo;
uniform float uVacio;
varying vec3 vMundo;
void main() {
  vec3 d = normalize(vMundo - cameraPosition);
  gl_FragColor = vec4(textureCube(uCielo, d).rgb, uVacio);
}`

// ---------- lente: un disco de cara a la cámara alrededor del agujero ----------
const LENTE_VERT = /* glsl */ `
varying vec3 vMundo;
void main() {
  vec4 m = modelMatrix * vec4(position, 1.0);
  vMundo = m.xyz;
  gl_Position = projectionMatrix * viewMatrix * m;
}`
const LENTE_FRAG = /* glsl */ `
uniform samplerCube uCielo;
uniform vec3 uH;
uniform float uR, uLente, uBorde;
varying vec3 vMundo;
void main() {
  vec3 v = normalize(vMundo - cameraPosition);
  vec3 aH = uH - cameraPosition;
  float D = length(aH);
  vec3 dH = aH / D;
  float th = acos(clamp(dot(v, dH), -1.0, 1.0));         // ángulo de este píxel respecto del centro
  float ts = asin(min(1.0, uR / D));                      // radio angular de la sombra
  float te = ts * 1.32;                                   // radio de Einstein
  vec3 u = normalize(v - dH * dot(v, dH) + 1e-6);
  float b = th - te * te / max(th, 1e-5);                 // de dónde viene la luz (lente puntual)
  vec3 fuente = normalize(cos(b) * dH + sin(b) * u);
  vec3 col = textureCube(uCielo, fuente).rgb;
  // anillo de fotones
  col += vec3(0.75, 0.88, 1.0) * exp(-pow((th - ts * 1.03) / (ts * 0.025), 2.0)) * 1.4;
  float sombra = 1.0 - smoothstep(ts * 0.995, ts * 1.005, th);
  col = mix(col, vec3(0.0), sombra);
  // en el borde del disco la desviación ya es mínima: se funde con el cielo de atrás
  float borde = 1.0 - smoothstep(uBorde * 0.6, uBorde, th / ts);
  gl_FragColor = vec4(col, max(borde, sombra) * uLente);
}`

// ---------- disco de acreción ----------
const DISCO_VERT = /* glsl */ `
attribute vec4 aDisco;
uniform float uGiro, uPx, uR, uBrillo;
uniform mat4 uPlano;
varying vec3 vCol;
varying float vA;
${DOMINIO}
void main() {
  float r = aDisco.x;
  float w = 0.5 * pow(r / uR, -1.5);
  float ang = aDisco.y + uGiro * w;
  vec4 mundo = uPlano * vec4(cos(ang) * r, aDisco.z, sin(ang) * r, 1.0);
  vec3 tang = normalize(mat3(uPlano) * vec3(-sin(ang), 0.0, cos(ang)));
  float dop = 1.0 + 0.5 * dot(tang, normalize(cameraPosition - mundo.xyz));
  float k = clamp((r / uR - 1.3) / 4.9, 0.0, 1.0);
  vec3 c = mix(vec3(1.0, 0.97, 0.93) * 3.0, vec3(0.32, 0.6, 1.0) * 1.5, smoothstep(0.0, 0.3, k));
  c = mix(c, vec3(0.45, 0.27, 0.95) * 0.8, smoothstep(0.3, 1.0, k));
  float brazos = 0.5 + 0.5 * sin(ang * 3.0 + log(r) * 7.0 + aDisco.w * 2.5);
  vCol = (c * dop * dop * (0.35 + 0.65 * brazos) * (0.3 + aDisco.w * 0.9) + vec3(0.7, 0.85, 1.0) * frenteDominio(mundo.xyz) * 2.0) * uBrillo;
  vA = dentroDominio(mundo.xyz);
  vec4 mv = viewMatrix * mundo;
  gl_Position = projectionMatrix * mv;
  gl_PointSize = max(1.0, uPx * (0.45 + aDisco.w) / -mv.z);
}`
const DISCO_FRAG = /* glsl */ `
varying vec3 vCol;
varying float vA;
void main() {
  float a = smoothstep(0.5, 0.0, length(gl_PointCoord - 0.5)) * vA;
  gl_FragColor = vec4(min(vCol * a, vec3(4.0)), a);
}`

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
varying vec3 vLocal;
varying vec3 vMundo;
${RUIDO}
${DOMINIO}
void main() {
  float r = length(vLocal.xz);
  float ang = atan(vLocal.z, vLocal.x);
  float a2 = ang - uGiro * 0.5 * pow(r / uR, -1.5);
  float lr = log(r);
  float n = fbm3(vec3(cos(a2) * 2.5, sin(a2) * 2.5, lr * 5.0 - a2 * 0.6));
  float vetas = pow(1.0 - abs(2.0 * fbm3(vec3(cos(a2) * 6.0, sin(a2) * 6.0, lr * 14.0)) - 1.0), 4.0);
  float k = clamp((r / uR - 1.3) / 4.9, 0.0, 1.0);
  float perfil = smoothstep(0.0, 0.03, k) * pow(1.0 - k, 2.4);
  vec3 c = mix(vec3(1.0, 0.95, 0.9) * 2.2, vec3(0.25, 0.5, 1.0), smoothstep(0.0, 0.3, k));
  c = mix(c, vec3(0.35, 0.2, 0.85) * 0.7, smoothstep(0.35, 1.0, k));
  vec3 tang = normalize(mat3(uPlano) * vec3(-sin(ang), 0.0, cos(ang)));
  float dop = 1.0 + 0.5 * dot(tang, normalize(cameraPosition - vMundo));
  vec3 col = c * perfil * (0.25 + 1.3 * n * n + 0.9 * vetas) * dop * dop * 0.4;
  col += vec3(0.7, 0.85, 1.0) * frenteDominio(vMundo) * perfil * 1.2;
  gl_FragColor = vec4(min(col * dentroDominio(vMundo), vec3(4.0)), 1.0);
}`

// ---------- estrellas cercanas (paralaje al orbitar) ----------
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
  gl_FragColor = vec4(vec3(0.75, 0.86, 1.0) * 1.4 * a, a);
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
  /** `rB`: radio de la barrera (m). Devuelve cuánto del vacío ya se ve (0..1). */
  actualizar: (camara: THREE.PerspectiveCamera, t: number, rB: number, pxPorMetro: number) => number
  dispose: () => void
}

export function crearVacio(renderer: THREE.WebGLRenderer): VacioMundo {
  const N = segun({
    alta: { disco: 160000, estrellas: 4000, cubo: 1024 },
    media: { disco: 70000, estrellas: 2200, cubo: 512 },
    baja: { disco: 32000, estrellas: 1200, cubo: 512 },
  })
  const grupo = new THREE.Group()
  grupo.visible = false
  const comunes = { uCentroD: { value: CENTRO_DOMINIO.clone() }, uRadioD: { value: 0 } }

  // cielo: se hornea al primer uso (no le cuesta nada a la portada mientras no se abre el dominio)
  const esfera = new THREE.SphereGeometry(RADIO_CIELO, 64, 32)
  const cubo = new THREE.WebGLCubeRenderTarget(N.cubo, { type: THREE.HalfFloatType, generateMipmaps: false })
  let horneado = false
  function hornear() {
    const horno = new THREE.Scene()
    const mat = new THREE.ShaderMaterial({ uniforms: { uH: { value: AGUJERO } }, vertexShader: CIELO_VERT, fragmentShader: CIELO_HORNO_FRAG, side: THREE.BackSide, depthWrite: false })
    horno.add(new THREE.Mesh(esfera, mat))
    const cam = new THREE.CubeCamera(1, RADIO_CIELO * 2, cubo)
    cam.position.set(0, 4, 0)
    cam.update(renderer, horno)
    mat.dispose()
    horneado = true
  }

  const matCielo = new THREE.ShaderMaterial({
    uniforms: { uCielo: { value: cubo.texture }, uVacio: { value: 0 } },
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

  // lente + sombra, de cara a la cámara
  const BORDE = 7 // radio del disco de la lente, en radios de sombra
  const matLente = new THREE.ShaderMaterial({
    uniforms: { uCielo: { value: cubo.texture }, uH: { value: AGUJERO }, uR: { value: R_AGUJERO }, uLente: { value: 0 }, uBorde: { value: BORDE } },
    vertexShader: LENTE_VERT,
    fragmentShader: LENTE_FRAG,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  })
  const lente = new THREE.Mesh(new THREE.CircleGeometry(1, 96), matLente)
  lente.renderOrder = -998
  lente.frustumCulled = false
  grupo.add(lente)
  // la sombra escribe profundidad: tapa la mitad del disco que queda detrás del agujero
  const sombra = new THREE.Mesh(new THREE.CircleGeometry(1, 96), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, depthWrite: true }))
  sombra.renderOrder = -997
  sombra.frustumCulled = false
  grupo.add(sombra)

  // estrellas cercanas
  const ge = new THREE.BufferGeometry()
  const pe = new Float32Array(N.estrellas * 3)
  for (let i = 0; i < N.estrellas; i++) {
    const v = new THREE.Vector3().randomDirection().multiplyScalar(70 + Math.random() * 250)
    pe.set([v.x, v.y + 10, v.z - 20], i * 3)
  }
  ge.setAttribute('position', new THREE.BufferAttribute(pe, 3))
  ge.setAttribute('aSemilla', new THREE.BufferAttribute(Float32Array.from({ length: N.estrellas }, () => Math.random()), 1))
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
  estrellas.renderOrder = 6
  grupo.add(estrellas)

  // disco: inclinado para verlo apenas desde arriba desde la portada, con el horizonte un poco ladeado
  const plano = new THREE.Matrix4().compose(
    AGUJERO,
    new THREE.Quaternion().setFromEuler(new THREE.Euler(THREE.MathUtils.degToRad(11), 0, THREE.MathUtils.degToRad(-8), 'XYZ')),
    new THREE.Vector3(1, 1, 1),
  )
  const R = R_AGUJERO
  const gd = new THREE.BufferGeometry()
  const ad = new Float32Array(N.disco * 4)
  for (let i = 0; i < N.disco; i++) {
    const r = R * (1.3 + 4.9 * Math.random() ** 1.9)
    const alto = (Math.random() + Math.random() + Math.random() - 1.5) * 0.05 * r
    ad.set([r, Math.random() * Math.PI * 2, alto, Math.random() ** 2], i * 4)
  }
  gd.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N.disco * 3), 3))
  gd.setAttribute('aDisco', new THREE.BufferAttribute(ad, 4))
  const matDisco = new THREE.ShaderMaterial({
    uniforms: { ...comunes, uGiro: { value: 0 }, uPx: { value: 30 }, uR: { value: R }, uBrillo: { value: 0.16 * Math.sqrt(160000 / N.disco) }, uPlano: { value: plano } },
    vertexShader: DISCO_VERT,
    fragmentShader: DISCO_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  })
  const disco = new THREE.Points(gd, matDisco)
  disco.frustumCulled = false
  disco.renderOrder = 7
  const matGas = new THREE.ShaderMaterial({
    uniforms: { ...comunes, uGiro: { value: 0 }, uR: { value: R }, uPlano: { value: plano } },
    vertexShader: GAS_VERT,
    fragmentShader: GAS_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  })
  const gas = new THREE.Mesh(new THREE.RingGeometry(R * 1.3, R * 6.4, 256, 6).rotateX(-Math.PI / 2), matGas)
  gas.frustumCulled = false
  gas.renderOrder = 7
  grupo.add(gas, disco)

  // la barrera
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

  const dH = AGUJERO.distanceTo(CENTRO_DOMINIO)
  let giro = 0
  let antes = -1
  const hacia = new THREE.Vector3()

  function actualizar(camara: THREE.PerspectiveCamera, t: number, rB: number, pxPorMetro: number) {
    const dt = antes < 0 ? 0 : Math.min(0.05, Math.max(0, t - antes))
    antes = t
    grupo.visible = rB > 0.005
    if (!grupo.visible) return 0
    if (!horneado) hornear()
    giro += dt * 0.6

    comunes.uRadioD.value = rB
    const vacio = THREE.MathUtils.smoothstep(rB, 25, 300)
    matCielo.uniforms.uVacio.value = vacio
    // la barrera: un orbe que crece; cuando pasa la cámara se ve como una pared de luz que se aleja y se apaga
    barrera.scale.setScalar(rB)
    matBarrera.uniforms.uT.value = t
    matBarrera.uniforms.uFuerza.value = Math.min(1, rB / 0.08) * (1 - THREE.MathUtils.smoothstep(rB, 120, 600))

    // el agujero aparece cuando el dominio lo alcanza
    const lenteFuerza = THREE.MathUtils.smoothstep(rB, dH * 0.9, dH * 1.25)
    matLente.uniforms.uLente.value = lenteFuerza
    const D = camara.position.distanceTo(AGUJERO)
    const rSombra = R * 1.001
    const rLente = Math.min(D * 0.9, D * Math.tan(Math.min(1.45, Math.asin(Math.min(1, R / D)) * BORDE)))
    hacia.copy(camara.position).sub(AGUJERO).normalize()
    lente.position.copy(AGUJERO).addScaledVector(hacia, R * 0.2)
    lente.lookAt(camara.position)
    lente.scale.setScalar(rLente)
    sombra.position.copy(AGUJERO)
    sombra.lookAt(camara.position)
    sombra.scale.setScalar(rSombra)
    sombra.visible = lenteFuerza > 0.5

    for (const m of [matDisco, matGas]) m.uniforms.uGiro.value = giro
    matDisco.uniforms.uPx.value = 0.17 * pxPorMetro
    matEstrellas.uniforms.uT.value = t
    matEstrellas.uniforms.uPx.value = 0.5 * pxPorMetro
    return vacio
  }

  return {
    grupo,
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
    },
  }
}
