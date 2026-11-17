import * as THREE from 'three'
import { segun } from '@/lib/calidad'
import { CENTRO_BARRERA, VACIO } from '@/lib/escena'

/*
  El Vacío Infinito (無量空処) dentro del mismo mundo 3D de la portada.
  La barrera del dominio nace en Gojo y se expande. Al pasar, el santuario se desintegra y aparece el splat del vacío
  (los modificadores de Spark están en SplatViewer: también hacen girar el remolino del splat).
  Aquí:
    - la barrera;
    - el cielo del vacío: azul noche con nebulosas que giran muy lento alrededor del eje del agujero y estrellas que
      titilan (las nebulosas se hornean una vez en un cubemap; las estrellas se calculan por píxel para que queden
      nítidas con el 55 mm);
    - motas de luz que caen al agujero siguiendo los brazos del remolino (la absorción);
    - una esfera negra que refuerza el agujero (escribe profundidad: nada de lo que está detrás se cuela al orbitar).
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

const DOMINIO = /* glsl */ `
uniform vec3 uCentroD;
uniform float uRadioD;
float dentroDominio(vec3 w) {
  float d = distance(w, uCentroD);
  return 1.0 - smoothstep(uRadioD * 0.93, uRadioD, d);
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

// en vivo: el cubemap girado + estrellas por píxel que titilan; aparece encima del cielo del choque con el dominio
const CIELO_FRAG = /* glsl */ `
uniform samplerCube uCielo;
uniform float uVacio, uT;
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
  gl_FragColor = vec4(col, uVacio);
}`

// ---------- estelas que caen al agujero ----------
// cada estela baja por un brazo del remolino (θ = θ0 + 4·ln(r0/r), como las vetas del .blend), por la superficie del
// embudo, acelerando; es una línea de la cabeza a la cola (la cola es la misma estela un instante antes, así que se
// alarga sola donde va más rápido, cerca del negro) y vuelve a empezar afuera
const ESTELAS_VERT = /* glsl */ `
attribute vec4 aMota;      // r0 (en radios del agujero), θ0, fase, velocidad
attribute float aCapa;     // desfase sobre el eje (como las capas del remolino)
attribute float aCola;     // 0 cabeza, 1 cola
uniform float uT, uR, uHondo, uGiro, uPulso;
uniform vec3 uH, uE, uU, uV;
varying float vA;
${DOMINIO}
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
  vA = nace * muere * (1.0 - aCola) * (0.4 + 0.6 / rn) * (1.0 + uPulso) * dentroDominio(m);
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
  /** `rB`: radio de la barrera (m). Devuelve cuánto del vacío ya se ve (0..1). */
  actualizar: (camara: THREE.PerspectiveCamera, t: number, rB: number) => number
  dispose: () => void
}

export function crearVacio(renderer: THREE.WebGLRenderer): VacioMundo {
  const N = segun({
    alta: { estelas: 5000, cubo: 1024 },
    media: { estelas: 3000, cubo: 512 },
    baja: { estelas: 1500, cubo: 512 },
  })
  const grupo = new THREE.Group()
  grupo.visible = false
  const comunes = { uCentroD: { value: CENTRO_DOMINIO.clone() }, uRadioD: { value: 0 } }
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
    uniforms: { uCielo: { value: cubo.texture }, uVacio: { value: 0 }, uT: { value: 0 }, uGiro: { value: giroCielo } },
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
  // que el del .blend para no comerse el anillo de fotones que lo rodea.
  const matAgujero = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, depthWrite: true })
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
      ...comunes,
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

  // ---- líneas de concentración, en pantalla, encima del vacío y debajo del vidrio de la ruptura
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

  // ---- el latido: cada 3.5–6.5 s un golpe (sube en 80 ms, cae en ~1 s)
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

  // distancia de Gojo al borde más lejano del agujero: recién ahí el splat lo mostró entero
  const hastaAgujero = AGUJERO.distanceTo(CENTRO_DOMINIO) + R

  function actualizar(camara: THREE.PerspectiveCamera, t: number, rB: number) {
    grupo.visible = rB > 0.005
    if (!grupo.visible) {
      pulso = 0
      return 0
    }
    preparar()

    comunes.uRadioD.value = rB
    const vacio = THREE.MathUtils.smoothstep(rB, 25, 300)
    matCielo.uniforms.uVacio.value = vacio
    matCielo.uniforms.uT.value = t
    giroCielo.setFromMatrix4(m4.makeRotationAxis(EJE, -GIRO_CIELO * t))
    // la barrera: un orbe que crece; cuando pasa la cámara se ve como una pared de luz que se aleja y se apaga
    barrera.scale.setScalar(rB)
    matBarrera.uniforms.uT.value = t
    matBarrera.uniforms.uFuerza.value = Math.min(1, rB / 0.08) * (1 - THREE.MathUtils.smoothstep(rB, 120, 600))
    // mientras la barrera lo va revelando, el agujero lo forman solo las gaussianas negras del splat
    agujero.visible = rB > hastaAgujero

    // el latido, solo con el vacío entero
    if (vacio > 0.95) {
      if (t >= proximo) {
        golpe = t
        proximo = t + 3.5 + Math.random() * 3
      }
    } else proximo = t + 1.5
    const s = golpe < 0 ? 99 : t - golpe
    pulso = s < 0.08 ? s / 0.08 : Math.exp(-(s - 0.08) / 0.5)

    estelas.visible = rB > hastaAgujero * 0.6
    matEstelas.uniforms.uT.value = t
    matEstelas.uniforms.uGiro.value = GIRO_REMOLINO * t
    matEstelas.uniforms.uPulso.value = pulso

    // las rayas apuntan al agujero en pantalla (si queda detrás de la cámara, no hay)
    enPantalla.copy(AGUJERO).project(camara)
    rayas.visible = vacio > 0.01 && enPantalla.z < 1
    if (rayas.visible) {
      arriba.set(0, 1, 0).applyQuaternion(camara.quaternion)
      borde.copy(AGUJERO).addScaledVector(arriba, R).project(camara)
      matRayas.uniforms.uCentro.value.set(enPantalla.x, enPantalla.y)
      matRayas.uniforms.uRadio.value = Math.abs(borde.y - enPantalla.y)
      matRayas.uniforms.uAspecto.value = camara.aspect
      matRayas.uniforms.uT.value = t
      matRayas.uniforms.uFuerza.value = vacio
      matRayas.uniforms.uPulso.value = pulso
    }
    return vacio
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
    },
  }
}
