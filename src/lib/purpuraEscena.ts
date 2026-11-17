import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { DPR_MAX, nivelCalidad } from '@/lib/calidad'

/*
  Escena de la sección Púrpura: Gojo (GLB de Tripo) en la oscuridad, iluminado solo por sus técnicas.
  El Azul nace en la mano extendida, el Rojo en el dedo levantado; se funden en el Púrpura (el orbe de Tripo)
  que crece y sale disparado hacia la cámara. Todo lo maneja `actualizar(estado)` desde el scroll.
  Coordenadas en el espacio del GLB (Y arriba, Gojo mira a +Z, mide 1).
*/

export type EstadoPurpura = {
  t: number // segundos
  aparece: number // 0..1 Gojo sale del negro
  azul: number // 0..1
  rojo: number // 0..1
  fusion: number // 0..1 azul y rojo giran hacia el punto de choque
  purpura: number // 0..1 nace el púrpura
  crecer: number // 0..1
  disparo: number // 0..1 vuela hacia la cámara
  camara: number // 0..1 recorrido de la cámara
  puntero: { x: number; y: number } // -1..1
}

export type EscenaPurpura = {
  actualizar: (e: EstadoPurpura) => void
  ajustar: () => void
  destruir: () => void
}

// visto de frente (cámara a ~40°) el azul y el púrpura van en la mano extendida, que se mide sobre el modelo
// cargado (ver `medirMano`). El rojo nace en el aire al otro lado, sobre el hombro: no en el dedo levantado,
// que está pegado a la cara.
const ROJO_0 = new THREE.Vector3(0.33, 0.97, -0.22)

/** Centro de la mano extendida: los vértices cerca del punto más alejado del eje del cuerpo, a la altura de los brazos. */
function medirMano(modelo: THREE.Object3D) {
  modelo.updateMatrixWorld(true)
  const v = new THREE.Vector3()
  const puntos: THREE.Vector3[] = []
  modelo.traverse((o) => {
    const m = o as THREE.Mesh
    if (!m.isMesh) return
    const pos = m.geometry.attributes.position
    for (let i = 0; i < pos.count; i += 2) puntos.push(v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld).clone())
  })
  const caja = new THREE.Box3().setFromPoints(puntos)
  const alto = caja.max.y - caja.min.y
  const eje = new THREE.Vector2(
    puntos.reduce((s, p) => s + p.x, 0) / puntos.length,
    puntos.reduce((s, p) => s + p.z, 0) / puntos.length,
  )
  let punta = puntos[0]
  let lejos = -1
  for (const p of puntos) {
    if (p.y < caja.min.y + 0.45 * alto || p.y > caja.min.y + 0.85 * alto) continue
    const d = Math.hypot(p.x - eje.x, p.z - eje.y)
    if (d > lejos) {
      lejos = d
      punta = p
    }
  }
  // dedos + palma: el centro queda en la palma, no en la punta de los dedos
  const mano = puntos.filter((p) => p.distanceTo(punta) < 0.13)
  return mano.reduce((s, p) => s.add(p), new THREE.Vector3()).divideScalar(mano.length)
}

const COLOR = {
  azul: new THREE.Color(0.18, 0.45, 1.0),
  rojo: new THREE.Color(1.0, 0.12, 0.16),
  purpura: new THREE.Color(0.62, 0.24, 1.0),
}

// recorrido de cámara: [posición, objetivo] en tres tramos. El modelo muestra la cara y el pecho
// desde ~40° (medido con vueltas en Blender), así que la cámara lo mira desde ahí y se acerca
const CAM = [
  [new THREE.Vector3(1.78, 0.8, 1.95), new THREE.Vector3(0.01, 0.6, -0.155)],
  [new THREE.Vector3(1.3, 0.86, 1.38), new THREE.Vector3(0.05, 0.75, -0.05)],
  [new THREE.Vector3(1.03, 0.88, 1.21), new THREE.Vector3(0.08, 0.8, 0.16)],
] as const

const RUIDO = /* glsl */ `
float hash3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float ruido3(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash3(i), hash3(i + vec3(1, 0, 0)), f.x), mix(hash3(i + vec3(0, 1, 0)), hash3(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(hash3(i + vec3(0, 0, 1)), hash3(i + vec3(1, 0, 1)), f.x), mix(hash3(i + vec3(0, 1, 1)), hash3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}`

/** Esfera de energía: núcleo blanco, borde del color de la técnica, remolino que gira y superficie que vibra. */
function materialEnergia(color: THREE.Color) {
  return new THREE.ShaderMaterial({
    uniforms: { uT: { value: 0 }, uColor: { value: color.clone() }, uFuerza: { value: 0 }, uOnda: { value: 0.035 }, uNucleo: { value: 1 } },
    vertexShader: /* glsl */ `
      uniform float uT, uOnda;
      varying vec3 vN, vV, vP;
      void main() {
        vec3 p = position;
        float n = sin(p.x * 14.0 + uT * 3.1) * sin(p.y * 12.0 - uT * 2.6) * sin(p.z * 13.0 + uT * 2.2);
        p += normal * n * uOnda;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mv.xyz);
        vP = position;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uT, uFuerza, uNucleo;
      uniform vec3 uColor;
      varying vec3 vN, vV, vP;
      ${RUIDO}
      void main() {
        float f = 1.0 - max(dot(normalize(vN), normalize(vV)), 0.0);
        float a = uT * 1.7;
        vec3 q = vec3(cos(a) * vP.x - sin(a) * vP.z, vP.y, sin(a) * vP.x + cos(a) * vP.z);
        float n = ruido3(q * 4.0 + uT * 0.7) * 0.6 + ruido3(q * 10.0 - uT * 1.3) * 0.4;
        float nucleo = pow(1.0 - f, 4.0) * uNucleo;
        // remolino del color de la técnica, núcleo que se aclara, borde encendido
        vec3 col = uColor * (0.35 + 1.5 * n * n);
        col = mix(col, vec3(1.0, 0.97, 1.0), nucleo * 0.6);
        col += uColor * pow(f, 2.2) * 1.6;
        float alfa = clamp(nucleo + pow(f, 1.5) * 0.85 + n * 0.25 * uNucleo, 0.0, 1.0);
        gl_FragColor = vec4(col * 1.35 * uFuerza, alfa * uFuerza);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  })
}

/** Chispas que caen en espiral hacia el orbe. */
function chispas(n: number, color: THREE.Color) {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3))
  g.setAttribute('aSemilla', new THREE.BufferAttribute(Float32Array.from({ length: n }, () => Math.random()), 1))
  const m = new THREE.ShaderMaterial({
    uniforms: { uT: { value: 0 }, uRadio: { value: 0.05 }, uFuerza: { value: 0 }, uPx: { value: 6 }, uColor: { value: color.clone() } },
    vertexShader: /* glsl */ `
      attribute float aSemilla;
      uniform float uT, uRadio, uFuerza, uPx;
      varying float vA;
      void main() {
        float s = aSemilla;
        float ciclo = fract(uT * (0.25 + 0.2 * fract(s * 7.3)) + s);
        float r = uRadio * mix(5.0, 0.7, ciclo * ciclo);
        float ang = s * 628.0 + uT * (1.2 + 2.0 * s) + ciclo * 7.0;
        float y = (fract(s * 91.7) - 0.5) * 1.4;
        vec3 p = normalize(vec3(cos(ang), y, sin(ang))) * r;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = uPx * (0.5 + fract(s * 13.1)) / -mv.z;
        vA = smoothstep(0.0, 0.25, ciclo) * (1.0 - smoothstep(0.8, 1.0, ciclo)) * uFuerza;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying float vA;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.0, d);
        gl_FragColor = vec4(uColor * 3.0 * a * vA, a * vA);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  })
  const p = new THREE.Points(g, m)
  p.frustumCulled = false
  return p
}

function halo(color: THREE.Color) {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const g = c.getContext('2d')!
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64)
  grad.addColorStop(0, 'rgba(255,255,255,1)')
  grad.addColorStop(0.25, 'rgba(255,255,255,0.35)')
  grad.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = grad
  g.fillRect(0, 0, 128, 128)
  const tex = new THREE.CanvasTexture(c)
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }))
  return s
}

type Tecnica = { grupo: THREE.Group; esfera: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>; brillo: THREE.Sprite; chispas: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>; luz: THREE.PointLight }

function tecnica(color: THREE.Color, escena: THREE.Scene): Tecnica {
  const grupo = new THREE.Group()
  const esfera = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 5), materialEnergia(color))
  const brillo = halo(color)
  const ch = chispas(260, color)
  const luz = new THREE.PointLight(color, 0, 4, 2)
  grupo.add(esfera, brillo, ch, luz)
  escena.add(grupo)
  return { grupo, esfera, brillo, chispas: ch, luz }
}

const suave = (x: number) => x * x * (3 - 2 * x)

export async function crearEscenaPurpura(canvas: HTMLCanvasElement): Promise<EscenaPurpura> {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' })
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.0
  renderer.setClearColor(0x000000, 1)

  const escena = new THREE.Scene()
  const camara = new THREE.PerspectiveCamera(32, 1, 0.02, 40)

  // luz mínima: sin técnicas, Gojo es casi una silueta
  const cielo = new THREE.HemisphereLight(0x8090b0, 0x050308, 0)
  const contra = new THREE.DirectionalLight(0xb8c8ff, 0)
  contra.position.set(-1.4, 1.6, -1.7) // detrás de Gojo respecto de la cámara: recorta la silueta
  const frente = new THREE.DirectionalLight(0xffffff, 0)
  frente.position.set(0.6, 1.4, 2.3)
  escena.add(cielo, contra, frente)

  // polvo flotando en la oscuridad
  const nPolvo = 700
  const gp = new THREE.BufferGeometry()
  gp.setAttribute('position', new THREE.BufferAttribute(Float32Array.from({ length: nPolvo * 3 }, (_, i) => (i % 3 === 1 ? Math.random() * 1.8 : (Math.random() - 0.5) * 4)), 3))
  const polvo = new THREE.Points(gp, new THREE.PointsMaterial({ size: 0.006, color: 0x9fb4ff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }))
  escena.add(polvo)

  const cargador = new GLTFLoader()
  const [gojoGltf, orbeGltf] = await Promise.all([cargador.loadAsync('/modelos/gojo.glb'), cargador.loadAsync('/modelos/purpura.glb')])
  const gojo = gojoGltf.scene
  escena.add(gojo)

  // azul y púrpura centrados en la palma (adelantarlos hacia la cámara los corre de lado en pantalla)
  const mano = medirMano(gojo)
  const CHOQUE = mano.clone()
  const AZUL_0 = mano.clone()
  if (import.meta.env.DEV) Object.assign(window, { __purpura: { mano: mano.toArray() } })

  const azul = tecnica(COLOR.azul, escena)
  const rojo = tecnica(COLOR.rojo, escena)
  const morado = tecnica(COLOR.purpura, escena)
  morado.esfera.material.uniforms.uNucleo.value = 0 // en el púrpura la cáscara es solo el borde: adentro se ve el orbe
  morado.esfera.material.uniforms.uOnda.value = 0.02

  // el núcleo del púrpura es el orbe de Tripo, encendido (su textura como luz propia)
  const orbe = orbeGltf.scene
  orbe.traverse((o) => {
    const m = o as THREE.Mesh
    if (!m.isMesh) return
    const viejo = m.material as THREE.MeshStandardMaterial
    // un poco por encima de 1: los remolinos rosados brillan, pero la textura se sigue leyendo
    m.material = new THREE.MeshBasicMaterial({ map: viejo.map, color: new THREE.Color(1.3, 1.12, 1.5) })
    m.geometry.computeBoundingSphere()
  })
  const caja = new THREE.Box3().setFromObject(orbe)
  const centroOrbe = caja.getCenter(new THREE.Vector3())
  const radioOrbe = caja.getSize(new THREE.Vector3()).x / 2
  const nucleo = new THREE.Group() // esfera de radio 1 centrada; se escala con el radio del púrpura
  nucleo.add(orbe)
  orbe.scale.setScalar(1 / radioOrbe)
  orbe.position.copy(centroOrbe).multiplyScalar(-1 / radioOrbe)
  morado.grupo.add(nucleo)

  // bloom
  const compositor = new EffectComposer(renderer)
  compositor.addPass(new RenderPass(escena, camara))
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.6, 0.42, 0.78)
  compositor.addPass(bloom)
  compositor.addPass(new OutputPass())

  const ajustar = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight
    if (!w || !h) return
    // tope según el equipo (calidad.ts): en gráficos integrados, 1 píxel por píxel CSS y menos megapíxeles
    const nivel = nivelCalidad()
    const dpr = Math.min(window.devicePixelRatio || 1, DPR_MAX[nivel], Math.sqrt((nivel === 'alta' ? 1.6e6 : 1.0e6) / (w * h)))
    renderer.setPixelRatio(dpr)
    renderer.setSize(w, h, false)
    compositor.setPixelRatio(dpr)
    compositor.setSize(w, h)
    camara.aspect = w / h
    // en vertical se abre el lente para que entren la mano y la cabeza
    camara.fov = w / h < 0.8 ? 46 : 32
    camara.updateProjectionMatrix()
    // píxeles por metro a 1 m de distancia: las chispas miden ~7 mm en el mundo
    pxPorMetro = (h * dpr) / 2 / Math.tan(THREE.MathUtils.degToRad(camara.fov / 2))
  }
  let pxPorMetro = 1000
  ajustar()

  const pos = new THREE.Vector3(), mira = new THREE.Vector3(), tmp = new THREE.Vector3()
  const giro = (v: THREE.Vector3, centro: THREE.Vector3, ang: number, k: number) => {
    tmp.copy(v).sub(centro)
    const c = Math.cos(ang), s = Math.sin(ang)
    return new THREE.Vector3(tmp.x * c - tmp.z * s, tmp.y, tmp.x * s + tmp.z * c).multiplyScalar(k).add(centro)
  }

  function ponerTecnica(tc: Tecnica, donde: THREE.Vector3, radio: number, fuerza: number, t: number) {
    tc.grupo.position.copy(donde)
    tc.grupo.visible = fuerza > 0.002
    const pulso = 1 + 0.06 * Math.sin(t * 9) + 0.03 * Math.sin(t * 23)
    tc.esfera.scale.setScalar(radio * pulso * (tc === morado ? 1.18 : 1))
    tc.esfera.material.uniforms.uT.value = t
    tc.esfera.material.uniforms.uFuerza.value = fuerza
    tc.brillo.scale.setScalar(radio * 4.5)
    tc.brillo.material.opacity = 0.28 * fuerza
    tc.chispas.material.uniforms.uT.value = t
    tc.chispas.material.uniforms.uRadio.value = radio
    tc.chispas.material.uniforms.uFuerza.value = fuerza
    tc.chispas.material.uniforms.uPx.value = 0.007 * pxPorMetro
    tc.luz.intensity = fuerza * 2.2 * (1 + 0.15 * Math.sin(t * 17))
    // la luz va un poco hacia la cámara: si queda dentro del orbe, la mano que lo sostiene se quema en blanco
    tc.luz.position.copy(hacia.copy(camara.position).sub(donde).normalize().multiplyScalar(0.16))
  }
  const hacia = new THREE.Vector3()

  function actualizar(e: EstadoPurpura) {
    const { t } = e
    // cámara: tres tramos + paralaje del puntero + temblor al disparar
    const c = e.camara * 2
    const i = Math.min(1, Math.floor(c))
    const k = suave(c - i)
    pos.lerpVectors(CAM[i][0], CAM[i + 1][0], k)
    mira.lerpVectors(CAM[i][1], CAM[i + 1][1], k)
    pos.x += e.puntero.x * 0.06
    pos.y += e.puntero.y * 0.04
    const temblor = e.crecer * 0.004 + e.disparo * 0.01
    pos.x += (Math.sin(t * 61) + Math.sin(t * 37)) * temblor
    pos.y += (Math.sin(t * 53) + Math.sin(t * 29)) * temblor
    camara.position.copy(pos)
    camara.lookAt(mira)

    // luz de ambiente para descubrir a Gojo
    cielo.intensity = 0.25 * e.aparece
    contra.intensity = 1.6 * e.aparece
    frente.intensity = 0.18 * e.aparece * (1 - e.purpura * 0.6)
    ;(polvo.material as THREE.PointsMaterial).opacity = 0.5 * e.aparece
    polvo.rotation.y = t * 0.01

    // azul y rojo: nacen en sus manos y giran en espiral hasta el punto de choque
    const espiral = e.fusion * Math.PI * 3
    const queda = 1 - suave(e.fusion)
    const pAzul = giro(AZUL_0.clone().lerp(CHOQUE, 0.15 * e.fusion), CHOQUE, espiral, queda)
    const pRojo = giro(ROJO_0.clone().lerp(CHOQUE, 0.15 * e.fusion), CHOQUE, espiral, queda)
    const fin = 1 - suave(Math.min(1, e.purpura * 1.4))
    ponerTecnica(azul, pAzul, 0.045, e.azul * fin, t)
    ponerTecnica(rojo, pRojo, 0.04, e.rojo * fin, t * 1.07)

    // púrpura: nace en el choque, crece y sale disparado hacia la cámara
    const radio = 0.025 + 0.04 * e.purpura + 0.035 * e.crecer + 0.25 * e.disparo
    const vuelo = e.disparo ** 3
    const pMorado = CHOQUE.clone().lerp(tmp.copy(camara.position).add(camara.getWorldDirection(new THREE.Vector3()).multiplyScalar(0.05)), vuelo)
    ponerTecnica(morado, pMorado, radio, e.purpura, t * 1.3)
    nucleo.scale.setScalar(radio)
    nucleo.rotation.y = t * (0.8 + 4 * e.crecer)
    nucleo.rotation.x = t * 0.35
    nucleo.visible = e.purpura > 0.01
    morado.luz.intensity *= 1.3
    morado.luz.distance = 5

    bloom.strength = 0.55 + 0.35 * e.crecer + 1.2 * e.disparo
    compositor.render()
  }

  return {
    actualizar,
    ajustar,
    destruir: () => {
      compositor.dispose()
      renderer.dispose()
      escena.traverse((o) => {
        const m = o as THREE.Mesh
        m.geometry?.dispose()
        const mat = m.material as THREE.Material | THREE.Material[] | undefined
        ;(Array.isArray(mat) ? mat : mat ? [mat] : []).forEach((x) => x.dispose())
      })
    },
  }
}
