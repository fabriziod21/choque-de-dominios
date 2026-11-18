import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { crearCortes } from '@/lib/cortes3d'
import { DPR_MAX, nivelCalidad } from '@/lib/calidad'

/*
  "Dos contra uno": Sukuna entre Agito y Mahoraga, como en la viñeta del manga.
  Los GLB de Tripo van tal cual (sin reducir ni recomprimir): Agito y Mahoraga vienen juntos en un solo
  modelo y se separan aquí por lado. La composición es la de Documents\DosContraUno\armar_escena.py
  (Blender, Z arriba) pasada a three.js: (x, y, z) de Blender → (x, z, −y).
  La cámara es Gojo: baja desde lo alto hasta el encuadre de la viñeta.
*/

export const MODELOS = [
  { url: '/modelos/sukuna.glb', bytes: 66_121_864 },
  { url: '/modelos/agito_mahoraga.glb', bytes: 59_903_404 },
] as const

export type EstadoDos = {
  t: number
  aparece: number // 0..1 luz general
  sukuna: number // 0..1 su contraluz rojo
  agito: number
  mahoraga: number
  camara: number // 0..1 recorrido
  cortes: boolean
  puntero: { x: number; y: number }
}

export type EscenaDos = {
  actualizar: (e: EstadoDos) => void
  ajustar: () => void
  destruir: () => void
}

const rad = THREE.MathUtils.degToRad

// misma composición que el .blend (ya en coordenadas de three.js)
const ESCALA_SHIKIGAMI = 3.7
const ESCALA_SUKUNA = 1.9
const PIVOTE_AGITO = new THREE.Vector3(-0.27, 0, 0.04)
const PIVOTE_MAHORAGA = new THREE.Vector3(0.27, 0, 0)
const AGITO = { pos: new THREE.Vector3(-1.55, 0, 0.2), giro: 24 }
const MAHORAGA = { pos: new THREE.Vector3(1.6, 0, 0.1), giro: -22 }
const SUKUNA = { pos: new THREE.Vector3(0, 0, -0.9), giro: 0 }
/** Ángulo horizontal del lente de 34 mm del render. */
const FOV_HORIZONTAL = 55.8

// cámara de Gojo: cenital sobre Sukuna → rodea por el lado de Agito → encuadre de la viñeta → se acerca
const CAMINO = new THREE.CatmullRomCurve3([
  new THREE.Vector3(0.5, 12.5, 1.6),
  new THREE.Vector3(-3.4, 8.2, 5.6),
  new THREE.Vector3(0, 5, 5),
  new THREE.Vector3(0, 4.55, 4.2),
])
const MIRADA = new THREE.CatmullRomCurve3([
  new THREE.Vector3(0, 0, -0.7),
  new THREE.Vector3(-0.2, 1.1, -1.0),
  new THREE.Vector3(0, 1.7, -1.5),
  new THREE.Vector3(0, 1.75, -1.5),
])

/** Azar con semilla: los cascotes quedan siempre en el mismo sitio. */
function azarCon(semilla: number) {
  let s = semilla >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

/** Baldosa con junta, dibujada en un canvas: color y rugosidad (la junta es mate). */
function texturasBaldosa() {
  const n = 512
  const hacer = (fondo: string, junta: string, grano: number) => {
    const c = document.createElement('canvas')
    c.width = c.height = n
    const g = c.getContext('2d')!
    g.fillStyle = fondo
    g.fillRect(0, 0, n, n)
    const az = azarCon(7)
    for (let i = 0; i < 2600; i++) {
      g.fillStyle = `rgba(${az() < 0.5 ? '0,0,0' : '255,255,255'},${(az() * grano).toFixed(3)})`
      g.fillRect(az() * n, az() * n, 2 + az() * 6, 2 + az() * 6)
    }
    g.fillStyle = junta
    const j = 7
    g.fillRect(0, 0, n, j)
    g.fillRect(0, 0, j, n)
    const t = new THREE.CanvasTexture(c)
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    return t
  }
  const color = hacer('#8c8c89', '#1b1b1b', 0.05)
  color.colorSpace = THREE.SRGBColorSpace
  const rugosidad = hacer('#3a3a3a', '#e6e6e6', 0.12) // canal G = rugosidad
  return { color, rugosidad }
}

function suelo(escena: THREE.Scene, anisotropia: number) {
  const { color, rugosidad } = texturasBaldosa()
  const repeticion = 60 / 0.62 // baldosas de 62 cm
  for (const t of [color, rugosidad]) {
    t.repeat.set(repeticion, repeticion)
    t.anisotropy = anisotropia
  }
  const piso = new THREE.Mesh(
    new THREE.PlaneGeometry(60, 60),
    new THREE.MeshStandardMaterial({ map: color, roughnessMap: rugosidad, roughness: 1, metalness: 0 }),
  )
  piso.rotation.x = -Math.PI / 2
  piso.receiveShadow = true
  escena.add(piso)

  // cascotes y trozos de baldosa (lejos de los pies)
  const az = azarCon(11)
  const pies = [AGITO.pos, MAHORAGA.pos, SUKUNA.pos]
  const libre = (x: number, z: number) => pies.every((p) => Math.hypot(x - p.x, z - p.z) > 1.15)
  const piedras = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ color: 0x55534f, roughness: 0.85 }), 60)
  const losas = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0x5c5c5a, roughness: 0.35 }), 16)
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3()
  let ip = 0, il = 0
  while (ip < piedras.count || il < losas.count) {
    const x = (az() - 0.5) * 13, z = -7 + az() * 11
    if (!libre(x, z)) continue
    if (il < losas.count && az() < 0.22) {
      const t = 0.1 + az() * 0.18
      s.set(t * (0.6 + az() * 0.4), 0.05, t * (0.5 + az() * 0.5))
      q.setFromEuler(e.set(rad((az() - 0.5) * 28), az() * Math.PI * 2, rad((az() - 0.5) * 28)))
      losas.setMatrixAt(il++, m.compose(p.set(x, 0.03, z), q, s))
    } else if (ip < piedras.count) {
      const t = (0.02 + az() * 0.07) * (az() < 0.08 ? 1.8 : 1)
      s.set(t * (0.7 + az() * 0.6), t * (0.35 + az() * 0.35), t * (0.7 + az() * 0.6))
      q.setFromEuler(e.set(az() * 6.3, az() * 6.3, az() * 6.3))
      piedras.setMatrixAt(ip++, m.compose(p.set(x, t * 0.3, z), q, s))
    }
  }
  for (const i of [piedras, losas]) {
    i.castShadow = i.receiveShadow = true
    escena.add(i)
  }

  // pared del fondo con pilastras y un vano oscuro
  const gris = new THREE.MeshStandardMaterial({ color: 0x6f6f6c, roughness: 0.75 })
  const pared = new THREE.Mesh(new THREE.BoxGeometry(40, 8, 0.4), gris)
  pared.position.set(0, 4, -9.5)
  escena.add(pared)
  for (const x of [-7.5, -2.5, 2.5, 7.5]) {
    const c = new THREE.Mesh(new THREE.BoxGeometry(0.7, 8, 0.35), gris)
    c.position.set(x, 4, -9.15)
    escena.add(c)
  }
  const vano = new THREE.Mesh(new THREE.BoxGeometry(1.6, 2.8, 0.1), new THREE.MeshBasicMaterial({ color: 0x010101 }))
  vano.position.set(5, 1.4, -9.28)
  escena.add(vano)
}

function foco(color: THREE.ColorRepresentation, pos: THREE.Vector3Tuple, mira: THREE.Vector3Tuple, angulo: number, escena: THREE.Scene) {
  const l = new THREE.SpotLight(color, 0, 0, rad(angulo / 2), 0.55, 2)
  l.position.set(...pos)
  l.target.position.set(...mira)
  escena.add(l, l.target)
  return l
}

/** Agrupa mallas bajo un pivote sin moverlas (el pivote queda en los pies del personaje). */
function agrupar(mallas: THREE.Object3D[], pivote: THREE.Vector3, escena: THREE.Scene) {
  const g = new THREE.Group()
  g.position.copy(pivote)
  escena.add(g)
  g.updateMatrixWorld(true)
  for (const m of mallas) g.attach(m)
  return g
}

function colocar(g: THREE.Object3D, cfg: { pos: THREE.Vector3; giro: number }, escala: number) {
  g.position.copy(cfg.pos)
  g.rotation.set(0, rad(cfg.giro), 0)
  g.scale.setScalar(escala)
}

export async function crearEscenaDos(canvas: HTMLCanvasElement, onProgreso?: (fraccion: number) => void): Promise<EscenaDos> {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' })
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.AgXToneMapping // como el render de Blender
  renderer.toneMappingExposure = 1.15
  renderer.setClearColor(0x06070b, 1)
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  renderer.shadowMap.autoUpdate = false // la escena no se mueve: la sombra se calcula una vez

  const escena = new THREE.Scene()
  escena.fog = new THREE.FogExp2(0x06070b, 0.032) // la bruma del render
  const camara = new THREE.PerspectiveCamera(40, 1, 0.05, 80)

  // ---- modelos, tal cual salen de Tripo
  const cargado = MODELOS.map(() => 0)
  const total = MODELOS.reduce((s, m) => s + m.bytes, 0)
  const cargador = new GLTFLoader()
  const [sukunaGltf, demoniosGltf] = await Promise.all(
    MODELOS.map((m, i) =>
      cargador.loadAsync(m.url, (e) => {
        cargado[i] = e.loaded
        onProgreso?.(Math.min(0.99, cargado.reduce((s, x) => s + x, 0) / total))
      }),
    ),
  )
  onProgreso?.(1)

  const mallasDe = (raiz: THREE.Object3D) => {
    raiz.updateMatrixWorld(true)
    const r: THREE.Mesh[] = []
    raiz.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) r.push(o as THREE.Mesh)
    })
    return r
  }
  const centroX = (m: THREE.Mesh) => {
    m.geometry.computeBoundingBox()
    return m.geometry.boundingBox!.getCenter(new THREE.Vector3()).applyMatrix4(m.matrixWorld).x
  }

  // Agito y Mahoraga vienen en un solo modelo: a la izquierda Agito (máscara, antenas), a la derecha
  // Mahoraga (rueda). La aleta larga de Mahoraga que cruza hacia Agito tiene el centro a la derecha.
  escena.add(demoniosGltf.scene)
  const piezas = mallasDe(demoniosGltf.scene)
  const agito = agrupar(piezas.filter((m) => centroX(m) < 0), PIVOTE_AGITO, escena)
  const mahoraga = agrupar(piezas.filter((m) => centroX(m) >= 0), PIVOTE_MAHORAGA, escena)
  escena.remove(demoniosGltf.scene)
  escena.add(sukunaGltf.scene)
  const sukuna = agrupar(mallasDe(sukunaGltf.scene), new THREE.Vector3(), escena)
  escena.remove(sukunaGltf.scene)
  colocar(agito, AGITO, ESCALA_SHIKIGAMI)
  colocar(mahoraga, MAHORAGA, ESCALA_SHIKIGAMI)
  colocar(sukuna, SUKUNA, ESCALA_SUKUNA)
  for (const g of [agito, mahoraga, sukuna]) {
    g.traverse((o) => {
      const m = o as THREE.Mesh
      if (!m.isMesh) return
      m.castShadow = m.receiveShadow = true
      m.frustumCulled = false
    })
  }

  suelo(escena, renderer.capabilities.getMaxAnisotropy())

  // ---- luces (las del .blend): cenital fría desde atrás, contraluces de color, sin relleno fuerte de frente
  const cielo = new THREE.HemisphereLight(0x8a98b8, 0x0b0809, 0)
  const cenital = new THREE.DirectionalLight(0xd9e6ff, 0)
  cenital.position.set(0.5, 11, -4.5)
  cenital.target.position.set(0, 0, -0.5)
  cenital.castShadow = true
  cenital.shadow.mapSize.set(2048, 2048)
  Object.assign(cenital.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7, near: 1, far: 30 })
  cenital.shadow.bias = -0.0004
  cenital.shadow.normalBias = 0.02
  const gojo = new THREE.DirectionalLight(0xa8bce8, 0) // la luz tenue desde donde mira Gojo
  gojo.position.set(0, 8, 8)
  escena.add(cielo, cenital, cenital.target, gojo)
  const haloSukuna = foco(0xff1408, [0, 3.0, -4.2], [0, 1.9, -0.9], 30, escena)
  const contraAgito = foco(0x739eff, [-3.6, 5.5, -3.6], [-1.55, 2.6, 0.2], 50, escena)
  const contraMahoraga = foco(0xffd19e, [3.8, 5.8, -3.4], [1.6, 2.8, 0.1], 50, escena)
  const pisoRojo = new THREE.PointLight(0xff1a0d, 0, 4, 2)
  pisoRojo.position.set(0, 0.25, -1.9)
  escena.add(pisoRojo)

  // ---- los cortes de Sukuna al final (los mismos de la portada; aquí los tapan los cuerpos de verdad)
  // a toda potencia, como en la portada: con el bloom la lluvia de tajos tiñe toda la escena (así le gusta)
  const cortes = crearCortes()
  escena.add(cortes.malla)

  // ---- bloom
  const compositor = new EffectComposer(renderer)
  compositor.addPass(new RenderPass(escena, camara))
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.35, 0.5, 0.85)
  compositor.addPass(bloom)
  compositor.addPass(new OutputPass())

  const ajustar = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight
    if (!w || !h) return
    // tope según el equipo (calidad.ts): con gráficos integrados, menos píxeles para 3,8 M de triángulos
    const nivel = nivelCalidad()
    const dpr = Math.min(window.devicePixelRatio || 1, DPR_MAX[nivel], Math.sqrt((nivel === 'alta' ? 2.2e6 : 1.0e6) / (w * h)))
    renderer.setPixelRatio(dpr)
    renderer.setSize(w, h, false)
    compositor.setPixelRatio(dpr)
    compositor.setSize(w, h)
    camara.aspect = w / h
    const v = (2 * Math.atan(Math.tan(rad(FOV_HORIZONTAL / 2)) / camara.aspect) * 180) / Math.PI
    camara.fov = Math.min(Math.max(v, 30), 78)
    camara.updateProjectionMatrix()
  }
  ajustar()
  renderer.shadowMap.needsUpdate = true

  const pos = new THREE.Vector3(), mira = new THREE.Vector3()
  const giroTemblor = new THREE.Quaternion(), ejeTemblor = new THREE.Euler()

  function actualizar(e: EstadoDos) {
    const { t } = e
    CAMINO.getPoint(e.camara, pos)
    MIRADA.getPoint(e.camara, mira)
    pos.x += e.puntero.x * 0.25
    pos.y += e.puntero.y * 0.15
    camara.position.copy(pos)
    camara.lookAt(mira)
    camara.updateMatrixWorld()

    const [sacudida, destello] = cortes.actualizar(camara, t, e.cortes)
    const late = 1 + 0.08 * Math.sin(t * 2.3)

    cielo.intensity = 0.35 * e.aparece
    cenital.intensity = 2.2 * e.aparece
    gojo.intensity = 0.45 * e.aparece
    haloSukuna.intensity = 220 * e.sukuna * late * (1 + destello * 1.5)
    pisoRojo.intensity = 4 * e.sukuna * late * (1 + destello * 3)
    contraAgito.intensity = 260 * e.agito
    contraMahoraga.intensity = 260 * e.mahoraga
    bloom.strength = 0.35 + destello * 0.5

    const guardado = camara.quaternion.clone()
    if (sacudida > 0.01) {
      const a = sacudida * 0.012
      giroTemblor.setFromEuler(ejeTemblor.set((Math.random() - 0.5) * a, (Math.random() - 0.5) * a, (Math.random() - 0.5) * a * 0.5))
      camara.quaternion.multiply(giroTemblor)
      camara.updateMatrixWorld()
    }
    compositor.render()
    camara.quaternion.copy(guardado)
  }

  if (import.meta.env.DEV) Object.assign(window, { __dos: { camara, escena, renderer } })

  return {
    actualizar,
    ajustar,
    destruir: () => {
      cortes.dispose()
      compositor.dispose()
      escena.traverse((o) => {
        const m = o as THREE.Mesh
        m.geometry?.dispose()
        const mat = m.material as THREE.Material | THREE.Material[] | undefined
        ;(Array.isArray(mat) ? mat : mat ? [mat] : []).forEach((x) => {
          for (const v of Object.values(x)) if (v instanceof THREE.Texture) v.dispose()
          x.dispose()
        })
      })
      renderer.dispose()
    },
  }
}
