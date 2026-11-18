import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { dyno, SparkRenderer, SplatMesh } from '@sparkjsdev/spark'
import { crearCielo } from '@/lib/cieloChoque'
import { crearCortes } from '@/lib/cortes3d'
import { crearGobernador, DPR_MAX, nivelCalidad, segun } from '@/lib/calidad'
import {
  CAIDA,
  CAMARA_TINTA,
  PERSONAJES_VACIO,
  POSE_GOJO,
  puntoDuelo,
  RELICARIO,
  SPLAT_BYTES,
  SPLAT_URL,
  VACIO,
  VISTA_VACIO,
  posicionDe,
  vistaPorId,
  type Vista,
  type VistaId,
} from '@/lib/escena'
import { CENTRO_DOMINIO, GIRO_REMOLINO, crearVacio, radioDominio } from '@/lib/vacioMundo'
import { cn } from '@/lib/utils'

/** Siluetas del templo, Gojo, Sukuna y las pilas (Relicario/scripts/exportar_siluetas.py): tapan los cortes. */
const SILUETAS_URL = '/modelos/siluetas.glb'

type Props = {
  vista: VistaId
  /** Sube cada vez que se pide una vista, aunque sea la misma (para volver a ella). */
  pedido: number
  autoGiro: boolean
  /** false cuando el visor no está en pantalla: se detiene el render. */
  activo: boolean
  /** Sin animaciones: la cámara salta en vez de viajar. */
  quieto: boolean
  /** La apertura (領域展開) ya se soltó: recién entonces la cámara entra y caen los cortes. */
  abierto: boolean
  /** 0..1 cuánto se expandió el Vacío Infinito sobre el santuario (lo da el scroll; se lee en cada cuadro). */
  leerVacio?: () => number
  /** 0..1 la caída al agujero al final de la portada (la cámara la maneja el scroll). */
  leerCaida?: () => number
  className?: string
  onProgreso?: (fraccion: number) => void
  onListo?: () => void
  onError?: (mensaje: string) => void
  onInteraccion?: () => void
}

type Api = {
  irA: (v: Vista, duracion: number) => void
  setAutoGiro: (on: boolean) => void
  setActivo: (on: boolean) => void
  abrir: () => void
}

const FONDO = 0x040509
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)

/**
 * FOV vertical que conserva un ángulo horizontal: el de la cámara de héroe del santuario (20 mm: ~84°) o el de la
 * cámara principal del vacío (55 mm: ~36°). El mínimo es más bajo en el vacío para que el 55 mm entre en pantallas anchas.
 */
function fovPara(aspecto: number, horizontal: number) {
  const v = (2 * Math.atan(Math.tan((horizontal * Math.PI) / 360) / aspecto) * 180) / Math.PI
  return Math.min(Math.max(v, horizontal < 60 ? 16 : 38), 82)
}

/** Vaivén de la cámara cuando "gira sola": ±6° alrededor del encuadre (una vuelta entera cruzaría las pilas de cráneos). */
const VAIVEN = { amplitud: 0.105, velocidad: 0.22 }

export function SplatViewer({ vista, pedido, autoGiro, activo, quieto, abierto, className, ...cbs }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const apiRef = useRef<Api | null>(null)
  const cbRef = useRef(cbs)
  cbRef.current = cbs
  const inicial = useRef({ vista, autoGiro, activo, quieto, abierto })

  useEffect(() => {
    const canvas = canvasRef.current!
    const contenedor = canvas.parentElement!
    let destruido = false

    const calidad = nivelCalidad()
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, DPR_MAX[calidad]))
    renderer.setClearColor(FONDO, 1)

    const escena = new THREE.Scene()
    // lejos: el cielo del vacío está a 380 m y al orbitar el agujero la cámara se aleja del centro
    const camara = new THREE.PerspectiveCamera(RELICARIO.fov, 1, 0.05, 900)
    // el splat no escribe profundidad (con gaussianas semitransparentes se astilla); los cortes se tapan con
    // siluetas invisibles del templo, los personajes y las pilas de cráneos (ver más abajo)
    const spark = new SparkRenderer({ renderer })
    escena.add(spark)

    // el cielo del choque de dominios, detrás de todo (el dataset se renderizó con fondo negro)
    const heroe = RELICARIO.camaraHeroe
    const cielo = crearCielo({
      derecha: new THREE.Vector3(...heroe.derecha),
      arriba: new THREE.Vector3(...heroe.arriba),
      frente: new THREE.Vector3(...heroe.frente),
    })
    escena.add(cielo.malla)

    // los cortes del santuario: cintas de luz en el espacio 3D, después del splat. Caen por todo el relicario
    // (templo en z ≈ −3, Gojo en z ≈ 14, Sukuna en el tejado a ~8 m, el anillo de cráneos alrededor), no donde mira la cámara
    // como caen por todo el mapa y solo una parte entra en cuadro, el ritmo va ×4: una tormenta de tajos separados
    // estilo del anime: grietas negras finas con filo blanco sobre el cielo rojo del dominio (sin sonido propio)
    // en una laptop con gráficos integrados la tormenta es un poco menos densa
    const cortes = crearCortes({ ritmo: segun({ alta: 4, media: 3, baja: 2 }), estilo: 'anime', zona: { x: 0, z: 1, radio: 20, alto: 14 } })
    escena.add(cortes.malla)
    let cortesActivos = false

    // el Vacío Infinito: la barrera, su cielo, las motas que caen y el refuerzo del agujero (vacioMundo.ts), más el
    // splat del vacío (más abajo), en este mismo mundo
    const vacioMundo = crearVacio(renderer)
    escena.add(vacioMundo.grupo)
    let vacioObjetivo = 0
    let vacioActual = 0
    let enVacio = false
    // ángulo horizontal de la cámara: 84° en el santuario, 36° (el 55 mm del .blend) dentro del vacío
    let fovH = RELICARIO.fovHorizontal
    let fovDestino = fovH

    // la entrada al vacío: mientras la cámara viaja a la toma del vacío, la barrera termina de desintegrar el
    // santuario y barre todo el infinito (no espera al scroll)
    let barrido: { t0: number; r0: number } | null = null
    // al salir del vacío la barrera se encoge de a poco (no de golpe al radio del scroll)
    let salida: { t0: number; r0: number } | null = null
    let rBAnterior = 0

    // siluetas invisibles: solo escriben profundidad, después del splat (que no la escribe) y antes de los cortes,
    // así los tajos que caen detrás del templo o de los personajes quedan tapados. Con `?siluetas` se ven en alambre.
    // Lo que la barrera del vacío ya borró deja de tapar.
    const verSiluetas = new URLSearchParams(window.location.search).has('siluetas')
    const usSilueta = { uCentroD: { value: CENTRO_DOMINIO.clone() }, uRadioD: { value: 0 } }
    const materialSilueta = new THREE.ShaderMaterial({
      uniforms: usSilueta,
      vertexShader: /* glsl */ `
        varying vec3 vMundo;
        void main() {
          vec4 m = modelMatrix * vec4(position, 1.0);
          vMundo = m.xyz;
          gl_Position = projectionMatrix * viewMatrix * m;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uCentroD;
        uniform float uRadioD;
        varying vec3 vMundo;
        void main() {
          if (distance(vMundo, uCentroD) < uRadioD * 0.9) discard;
          gl_FragColor = vec4(0.0, 1.0, 0.55, 0.5);
        }`,
      colorWrite: verSiluetas,
      wireframe: verSiluetas,
      depthWrite: true,
      transparent: true,
      side: THREE.DoubleSide,
    })
    // se descargan cuando el splat ya está listo: no compiten con él (los cortes empiezan después de la apertura)
    let siluetas: THREE.Object3D | null = null
    function cargarSiluetas() {
      new GLTFLoader().load(
        SILUETAS_URL,
        (gltf) => {
          if (destruido) return
          siluetas = gltf.scene
          siluetas.traverse((o) => {
            if ((o as THREE.Mesh).isMesh) {
              const m = o as THREE.Mesh
              m.material = materialSilueta
              m.renderOrder = 5 // splat (0) → siluetas (5) → cortes (10); el cielo no prueba profundidad
            }
          })
          siluetas.position.z = -3 // el splat se recentró en (0, −3, 0) de Blender (ver escena.ts)
          escena.add(siluetas)
        },
        undefined,
        (err) => console.warn('Siluetas de los cortes:', err),
      )
    }
    const giroTemblor = new THREE.Quaternion()
    const ejeTemblor = new THREE.Euler()

    const controles = new OrbitControls(camara, canvas)
    controles.enableDamping = true
    controles.dampingFactor = 0.08
    controles.enablePan = false
    controles.rotateSpeed = 0.6
    controles.zoomSpeed = 0.8
    controles.minDistance = RELICARIO.distanciaMin
    controles.maxDistance = RELICARIO.distanciaMax
    controles.minPolarAngle = 0.15
    controles.maxPolarAngle = THREE.MathUtils.degToRad(90 - RELICARIO.elevacionMin)
    controles.autoRotate = false
    // la rueda queda para el scroll (la transición al vacío va con el scroll); se acerca con Ctrl/⌘ + rueda o pellizco
    controles.enableZoom = false
    controles.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_ROTATE }
    const alAcercar = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      viaje = null
      vaiven = null
      const k = Math.exp(Math.max(-0.5, Math.min(0.5, e.deltaY * 0.0022)))
      tmp.copy(camara.position).sub(controles.target)
      const d = THREE.MathUtils.clamp(tmp.length() * k, controles.minDistance, controles.maxDistance)
      camara.position.copy(controles.target).addScaledVector(tmp.normalize(), d)
      cbRef.current.onInteraccion?.()
    }
    canvas.addEventListener('wheel', alAcercar, { passive: false })
    let autoGiro = inicial.current.autoGiro
    let vaiven: { base: number; t0: number } | null = null

    // ---- viaje de cámara: el objetivo se mueve en línea recta, la cámara en esfera (rodea, no atraviesa);
    // el lente cambia junto con el viaje (al entrar o salir del vacío)
    type Viaje = { t0: number; dur: number; o0: THREE.Vector3; o1: THREE.Vector3; s0: THREE.Spherical; s1: THREE.Spherical; f0: number; f1: number }
    let viaje: Viaje | null = null
    const tmp = new THREE.Vector3()
    const esf = new THREE.Spherical()

    function colocar(v: Vista) {
      controles.target.set(...v.objetivo)
      camara.position.set(...posicionDe(v))
      controles.update()
    }

    function irA(v: Vista, duracion: number) {
      if (duracion <= 0) {
        viaje = null
        colocar(v)
        if (fovH !== fovDestino) {
          fovH = fovDestino
          ajustarFov()
        }
        return
      }
      const o1 = new THREE.Vector3(...v.objetivo)
      const s0 = new THREE.Spherical().setFromVector3(tmp.copy(camara.position).sub(controles.target))
      const s1 = new THREE.Spherical().setFromVector3(tmp.set(...posicionDe(v)).sub(o1))
      let d = s1.theta - s0.theta
      d = Math.atan2(Math.sin(d), Math.cos(d)) // camino corto alrededor
      s1.theta = s0.theta + d
      viaje = { t0: performance.now(), dur: duracion, o0: controles.target.clone(), o1, s0, s1, f0: fovH, f1: fovDestino }
    }

    controles.addEventListener('start', () => {
      viaje = null
      vaiven = null
      cbRef.current.onInteraccion?.()
    })

    // ---- tamaño (con resolución dinámica: si los cuadros tardan, baja la densidad de píxeles)
    const gobernador = crearGobernador(() => ajustar(), 0.55)
    function ajustar() {
      const w = contenedor.clientWidth
      const h = contenedor.clientHeight
      if (!w || !h) return
      const dpr = Math.min(window.devicePixelRatio || 1, DPR_MAX[calidad]) * gobernador.escala
      renderer.setPixelRatio(dpr)
      renderer.setSize(w, h, false)
      camara.aspect = w / h
      // en vertical el título ocupa el tercio inferior: subimos la imagen para centrar a los personajes en el espacio libre
      if (h > w * 1.15) camara.setViewOffset(w, h, 0, h * 0.09, w, h)
      else camara.clearViewOffset()
      ajustarFov()
    }
    /** `cierre`: cuánto se cierra el lente un instante (el latido del vacío), 0..1. */
    function ajustarFov(cierre = 0) {
      camara.fov = fovPara(camara.aspect, fovH * (1 - 0.07 * cierre))
      camara.updateProjectionMatrix()
    }
    const ro = new ResizeObserver(ajustar)
    ro.observe(contenedor)
    ajustar()

    // ---- splat
    const malla = new SplatMesh({
      url: SPLAT_URL,
      onProgress: (e: ProgressEvent) => {
        const total = e.lengthComputable && e.total > 0 ? e.total : SPLAT_BYTES
        cbRef.current.onProgreso?.(Math.min(1, e.loaded / total))
      },
    })
    malla.quaternion.set(1, 0, 0, 0) // convención de splats (Y abajo) → three.js (Y arriba)
    escena.add(malla)

    // la barrera del vacío desintegra el santuario: cada gaussiana que queda dentro se encoge y se apaga,
    // y las del frente de la onda se encienden en blanco azulado (en el espacio del mundo, en la GPU)
    const dCentro = new dyno.DynoVec3({ value: CENTRO_DOMINIO.clone() })
    const dRadio = new dyno.DynoFloat({ value: 0 })
    malla.worldModifier = dyno.dynoBlock({ gsplat: dyno.Gsplat }, { gsplat: dyno.Gsplat }, ({ gsplat }) => {
      const disolver = new dyno.Dyno({
        inTypes: { gsplat: dyno.Gsplat, centro: 'vec3', radio: 'float' },
        outTypes: { gsplat: dyno.Gsplat },
        statements: ({ inputs, outputs }) => [
          `${outputs.gsplat} = ${inputs.gsplat};`,
          `float rD = max(${inputs.radio}, 1e-4);`,
          `float dD = distance(${inputs.gsplat}.center, ${inputs.centro});`,
          `float queda = smoothstep(rD * 0.8, rD, dD);`,
          `float onda = smoothstep(rD * 0.7, rD * 0.95, dD) * (1.0 - smoothstep(rD * 0.97, rD * 1.1, dD));`,
          `${outputs.gsplat}.rgba.rgb = mix(${outputs.gsplat}.rgba.rgb, vec3(0.8, 0.9, 1.0) * 1.4, onda * 0.85);`,
          `${outputs.gsplat}.rgba.a *= queda;`,
          `${outputs.gsplat}.scales *= mix(0.12, 1.0, queda);`,
        ],
      })
      return { gsplat: disolver.apply({ gsplat, centro: dCentro, radio: dRadio }).gsplat }
    })
    let radioSplat = -1

    // ---- el splat del Vacío Infinito (Gojo volando hacia Sukuna, el remolino, el agujero, la tinta, las estrellas).
    // Se descarga cuando el santuario ya está listo (no compite con la carga de la portada). Con ?quieto no hay
    // scroll al vacío: ni se descarga.
    // No aparece con la barrera (eso lo mostraba a pedazos sobre el cielo del santuario, como un boceto): cuando el
    // santuario ya se desintegró, el vacío se abre desde el agujero hacia afuera (`abre`, 0..1): primero el negro,
    // después el remolino, la tinta y al final los personajes; el fondo lejano (nebulosas, estrellas) con el cielo.
    // Cada gaussiana crece desde chiquita con un brillo leve, en un orden con algo de azar (no hay un borde que se vea).
    // Además lo anima (en la GPU, cada cuadro):
    //   - el remolino (embudo, aros y esquirlas: de −20 a +5 m sobre el eje y hasta ~48 m de radio) gira alrededor del
    //     eje del agujero, un poco más rápido cerca del negro; la tinta (delante), los personajes, las nebulosas y las
    //     estrellas quedan quietos;
    //   - una onda de luz baja en espiral por el remolino hacia el agujero;
    //   - las esquirlas (trocitos chicos y opacos, ~350) caen en espiral al agujero y vuelven a empezar;
    //   - Sukuna, sobrecargado de información: tiembla, se corta en franjas que saltan de lado (cian o rojo) y destella
    //     en blanco con cada latido;
    //   - Gojo respira un aura azul;
    //   - la tinta (manchas planas de cara a la cámara del héroe del .blend) se mueve como en agua: ondula, se corre y
    //     sus bordes se desflecan; vista de canto se desvanece, así nunca se nota que es una cartulina.
    let mallaVacio: SplatMesh | null = null
    let vacioListo = false
    let abreAnterior = -1
    let calentarVacio = 0
    const dTiempo = new dyno.DynoFloat({ value: 0 })
    const dPulso = new dyno.DynoFloat({ value: 0 })
    const dAbre = new dyno.DynoFloat({ value: 0 })
    const dCamara = new dyno.DynoVec3({ value: new THREE.Vector3() })
    const dAgujero = new dyno.DynoVec3({ value: new THREE.Vector3(...VACIO.agujero) })
    const dEje = new dyno.DynoVec3({ value: new THREE.Vector3(...VACIO.eje) })
    // constantes de los personajes y de la tinta para el shader
    const v3 = (v: ArrayLike<number>) => `vec3(${Array.from(v, (n) => n.toFixed(4)).join(', ')})`
    const PV = PERSONAJES_VACIO
    const cajaSukuna = v3([PV.sukuna[0], PV.sukuna[1] + PV.altoSukuna / 2, PV.sukuna[2]])
    const mediaSukuna = PV.mediaCajaSukuna.map((n) => n.toFixed(3))
    const fTinta = new THREE.Vector3(...VACIO.agujero).sub(new THREE.Vector3(...CAMARA_TINTA)).normalize()
    const verTinta = new URLSearchParams(window.location.search).has('tinta')
    // Gojo reubicado (escena.ts, POSE_GOJO): el giro más corto de su rumbo del .blend al nuevo, más un giro sobre su eje
    const rumboNuevo = new THREE.Vector3(...POSE_GOJO.rumbo)
    const giroGojo = new THREE.Quaternion()
      .setFromUnitVectors(new THREE.Vector3(...PV.rumboGojo).normalize(), rumboNuevo)
      .premultiply(new THREE.Quaternion().setFromAxisAngle(rumboNuevo, POSE_GOJO.giro))
    const qGojo = `vec4(${[giroGojo.x, giroGojo.y, giroGojo.z, giroGojo.w].map((n) => n.toFixed(5)).join(', ')})`
    const ANIMAR_VACIO = /* glsl */ `
      float hashV(float n) { return fract(sin(n * 12.9898 + 4.1414) * 43758.5453); }
      vec4 quatEjeV(vec3 e, float a) { return vec4(e * sin(a * 0.5), cos(a * 0.5)); }
      vec4 mulQuatV(vec4 a, vec4 b) {
        return vec4(a.w * b.xyz + b.w * a.xyz + cross(a.xyz, b.xyz), a.w * b.w - dot(a.xyz, b.xyz));
      }
      vec3 rotarV(vec4 q, vec3 v) { vec3 t = 2.0 * cross(q.xyz, v); return v + q.w * t + cross(q.xyz, t); }
    `
    function cargarVacio() {
      const m = new SplatMesh({ url: VACIO.url })
      m.quaternion.set(1, 0, 0, 0)
      m.position.set(...VACIO.posicion)
      m.visible = false
      m.worldModifier = dyno.dynoBlock({ gsplat: dyno.Gsplat }, { gsplat: dyno.Gsplat }, ({ gsplat }) => {
        const animar = new dyno.Dyno({
          inTypes: { gsplat: dyno.Gsplat, abre: 'float', t: 'float', pulso: 'float', camara: 'vec3', agujero: 'vec3', eje: 'vec3' },
          outTypes: { gsplat: dyno.Gsplat },
          globals: () => [ANIMAR_VACIO],
          statements: ({ inputs, outputs }) => {
            const g = inputs.gsplat
            const o = outputs.gsplat
            return [
              `${o} = ${g};`,
              // ---- cuándo aparece: según la distancia al agujero (los personajes, a ~64 m, casi al final); lo que
              // está más allá de 85 m es el fondo y llega con el cielo
              `float dH = distance(${g}.center, ${inputs.agujero});`,
              `float orden = dH > 85.0 ? 0.3 : clamp((dH - ${VACIO.radioAgujero.toFixed(1)}) / 75.0, 0.0, 1.0);`,
              `float umbral = orden * 0.72 + hashV(float(${g}.index) * 1.31 + 7.0) * 0.1;`,
              `float dentro = smoothstep(umbral, umbral + 0.18, ${inputs.abre});`,
              // ---- dónde está respecto del remolino
              `vec3 E = ${inputs.eje};`,
              `vec3 U = normalize(cross(E, vec3(0.0, 1.0, 0.0)));`,
              `vec3 V = cross(E, U);`,
              `vec3 p = ${g}.center - ${inputs.agujero};`,
              `float ax = dot(p, E);`,
              `float r = length(p - E * ax);`,
              `float rn = max(r / ${VACIO.radioAgujero.toFixed(1)}, 1.0);`,
              `float gira = smoothstep(-20.0, -15.0, ax) * (1.0 - smoothstep(4.5, 8.0, ax)) * (1.0 - smoothstep(44.0, 52.0, r));`,
              `float tt = ${inputs.t};`,
              // ---- esquirlas: chicas, opacas, dentro del remolino; caen por su brazo hacia el negro
              `float h = hashV(float(${g}.index));`,
              `float smax = max(${g}.scales.x, max(${g}.scales.y, ${g}.scales.z));`,
              `float cae = gira * step(0.5, ${g}.rgba.a) * (1.0 - step(0.4, smax)) * step(1.25, rn);`,
              `float fase = fract(tt * (0.05 + 0.06 * h) + h * 13.0);`,
              `float rn2 = mix(rn, 1.03 + (rn - 1.03) * pow(1.0 - fase, 1.4), cae);`,
              `float dth = cae * 4.0 * log(rn / rn2);`,
              `float dax = cae * ${VACIO.hondo.toFixed(2)} * (1.0 / (rn * rn) - 1.0 / (rn2 * rn2));`,
              // ---- giro del remolino (todo junto, bastante más rápido cerca del agujero) + la caída
              `float ang = gira * tt * ${GIRO_REMOLINO.toFixed(4)} * (1.0 + 0.6 / (rn * rn)) + dth;`,
              `vec3 radial = (p - E * ax) * (rn2 / rn);`,
              `vec4 q = quatEjeV(E, ang);`,
              `${o}.center = ${inputs.agujero} + rotarV(q, radial) + E * (ax + dax);`,
              `${o}.quaternion = mulQuatV(q, ${g}.quaternion);`,
              // ---- la onda de luz que baja en espiral (el brillo se mueve hacia adentro, rápido); con el latido el
              // remolino entero se enciende un instante, más cerca del negro
              `float th = atan(dot(p, V), dot(p, U));`,
              `float luz = sin(7.0 * log(rn) + th - 4.2 * tt);`,
              `float pul = ${inputs.pulso};`,
              `${o}.rgba.rgb *= 1.0 + gira * (1.0 - cae) * smoothstep(1.1, 1.5, rn) * ((0.3 + 0.25 * pul) * luz + 0.45 * pul / rn);`,
              // ---- las esquirlas se encienden al empezar a caer y se apagan en el borde del negro
              `float vive = smoothstep(0.0, 0.15, fase) * (1.0 - smoothstep(0.8, 1.0, fase));`,
              `${o}.rgba.a *= mix(1.0, vive, cae);`,
              // ---- quién es quién: los personajes por su caja; la tinta por dónde está, su color y que no gira
              `vec3 c0 = ${g}.center;`,
              `vec3 aCam = normalize(${inputs.camara} - c0);`,
              `vec3 dS = abs(c0 - ${cajaSukuna});`,
              `float wS = 1.0 - smoothstep(0.8, 1.0, max(max(dS.x / ${mediaSukuna[0]}, dS.y / ${mediaSukuna[1]}), dS.z / ${mediaSukuna[2]}));`,
              `vec3 qG = c0 - ${v3(PV.gojo)};`,
              `float tG = clamp(dot(qG, ${v3(PV.rumboGojo)}), -${(PV.largoGojo / 2 + 0.1).toFixed(3)}, ${(PV.largoGojo / 2 + 0.1).toFixed(3)});`,
              `float wG = 1.0 - smoothstep(0.55, 0.85, length(qG - ${v3(PV.rumboGojo)} * tG));`,
              // ---- Sukuna sobrecargado: tiembla, franjas que saltan de lado (más y más lejos con cada latido),
              // teñidas de cian o rojo, y destellos blancos por todo el cuerpo con el golpe
              `float cuadroG = mod(floor(tt * 12.0), 997.0);`,
              `float franja = floor((c0.y - ${PV.sukuna[1].toFixed(3)}) * 9.0);`,
              `float salta = step(0.86 - 0.4 * pul, hashV(franja * 7.13 + cuadroG * 3.71)) * wS;`,
              `vec3 derCam = normalize(cross(vec3(0.0, 1.0, 0.0), aCam));`,
              `float hj = hashV(float(${g}.index) * 0.71 + mod(floor(tt * 30.0), 991.0) * 1.37);`,
              `${o}.center += derCam * ((hashV(franja * 3.1 + cuadroG * 1.9) - 0.5) * (0.22 + 0.5 * pul) * salta + (hj - 0.5) * (0.025 + 0.06 * pul) * wS);`,
              `vec3 tinteS = mix(vec3(0.55, 1.05, 1.35), vec3(1.35, 0.6, 0.6), step(0.5, hashV(franja + cuadroG * 5.3)));`,
              `${o}.rgba.rgb *= mix(vec3(1.0), tinteS, salta * 0.8);`,
              `float chispa = step(0.55, hashV(float(${g}.index) * 0.37 + cuadroG)) * pul;`,
              `${o}.rgba.rgb = mix(${o}.rgba.rgb, vec3(1.0), wS * min(1.0, chispa * 0.9 + pul * 0.25));`,
              // ---- Gojo: un aura azul que respira, sobre todo en el borde de su silueta (las chispas van en three.js);
              // leve, para que se le siga reconociendo
              `float respira = 0.5 + 0.5 * sin(tt * 1.7);`,
              `float bordeG = smoothstep(0.12, 0.5, length(qG - ${v3(PV.rumboGojo)} * tG));`,
              `${o}.rgba.rgb = mix(${o}.rgba.rgb, ${o}.rgba.rgb * vec3(0.88, 0.97, 1.18) + vec3(0.03, 0.08, 0.22) * (0.4 + 0.6 * respira), wG * (0.15 + 0.4 * bordeG));`,
              // ---- la tinta
              `vec3 vH = c0 - ${v3(CAMARA_TINTA)};`,
              `float dF = dot(vH, ${v3(fTinta.toArray())});`,
              `float lat = length(vH - ${v3(fTinta.toArray())} * dF) / max(dF, 1.0);`,
              `vec3 col0 = ${g}.rgba.rgb;`,
              `float luma = dot(col0, vec3(0.299, 0.587, 0.114));`,
              `float sat = max(col0.r, max(col0.g, col0.b)) - min(col0.r, min(col0.g, col0.b));`,
              // (el relleno de cada mancha son muchas gaussianas semitransparentes y no tan puras: no se filtra por
              // opacidad, y el blanco y el negro van con margen)
              `float tinta = step(18.0, dF) * step(dF, 75.0) * step(0.1, lat) * step(lat, 0.85) * step(gira, 0.001)`,
              `  * max(step(0.55, luma) * step(sat, 0.2), step(luma, 0.12)) * (1.0 - wS) * (1.0 - wG);`,
              `vec3 nT = normalize(-vH);`,
              `vec3 t1 = normalize(cross(nT, vec3(0.0, 1.0, 0.0)));`,
              `vec3 t2 = cross(nT, t1);`,
              `float ft = tt * 0.35;`,
              `vec2 corre = vec2(sin(ft + c0.x * 0.35 + c0.y * 0.21 + h * 1.3), cos(ft * 0.8 + c0.y * 0.3 - c0.z * 0.17 + h * 0.7));`,
              `float suelto = 0.18 + 0.4 * (1.0 - ${g}.rgba.a);`,
              `${o}.center += tinta * ((t1 * corre.x + t2 * corre.y) * suelto + nT * sin(ft * 1.3 + c0.x * 0.5 + c0.y * 0.4) * 0.35);`,
              `${o}.scales *= 1.0 + tinta * 0.1 * sin(ft * 1.7 + h * 6.2832);`,
              // desde la toma principal se la ve a 16–24° de la cámara a la que mira (cos ≥ 0.91): ahí entera; a ~30°
              // ya a medias y a ~35° no queda (también al pasar cerca en la caída)
              `${o}.rgba.a *= mix(1.0, smoothstep(0.8, 0.9, dot(nT, aCam)), tinta);`,
              // con ?tinta se ve en rojo lo que se tomó por tinta (y en verde Sukuna, en azul Gojo)
              verTinta ? `${o}.rgba.rgb = mix(${o}.rgba.rgb, vec3(1.0, 0.0, 0.0), tinta); ${o}.rgba.rgb = mix(${o}.rgba.rgb, vec3(0.0, 1.0, 0.0), wS); ${o}.rgba.rgb = mix(${o}.rgba.rgb, vec3(0.0, 0.3, 1.0), wG);` : '',
              // ---- Gojo reubicado: todo su cuerpo (la cápsula, un poco más ancha que la del tinte) se mueve y gira
              // como un bloque a POSE_GOJO
              `if (length(qG - ${v3(PV.rumboGojo)} * tG) < 0.9) {`,
              `  ${o}.center = ${v3(POSE_GOJO.centro)} + rotarV(${qGojo}, c0 - ${v3(PV.gojo)});`,
              `  ${o}.quaternion = mulQuatV(${qGojo}, ${o}.quaternion);`,
              `}`,
              // ---- aparecer: crece desde chiquita con un brillo leve que se apaga al llegar
              `${o}.rgba.rgb = mix(${o}.rgba.rgb, vec3(0.8, 0.9, 1.0) * 1.3, (1.0 - dentro) * 0.5);`,
              `${o}.rgba.a *= dentro;`,
              `${o}.scales *= mix(0.15, 1.0, dentro);`,
            ]
          },
        })
        return {
          gsplat: animar.apply({ gsplat, abre: dAbre, t: dTiempo, pulso: dPulso, camara: dCamara, agujero: dAgujero, eje: dEje }).gsplat,
        }
      })
      escena.add(m)
      mallaVacio = m
      m.initialized
        .then(() => {
          if (destruido) return
          vacioListo = true
          abreAnterior = -1
          // se dibuja (invisible) unos cuadros apenas baja: así su primera vez (shaders, armado en la GPU, orden)
          // no cae justo en la transición, que se trababa casi un segundo
          calentarVacio = 45
          // el cielo del vacío se hornea ahora (un tirón chico), no en el momento de la transición
          vacioMundo.preparar()
        })
        .catch((err: unknown) => console.warn('Splat del vacío:', err))
    }

    // ---- la entrada: la barrera termina de desintegrar el santuario (~1 s), queda todo a oscuras un instante y el
    // vacío se abre desde el agujero mientras la cámara se aleja y el lente se cierra (todo en ~3.4 s)
    const VIAJE_VACIO = 3400 // ms
    const BARRIDO = 1800 // ms: de donde estaba la barrera a 1 km
    const ESPERA_ABRIR = 700 // ms desde el umbral hasta que empieza a abrirse el vacío
    const ABRIR = 2600 // ms
    const CERRAR = 900 // ms: al volver, el vacío se cierra hacia el agujero antes de que vuelva el santuario
    let abre = 0
    let cuadroAnterior = 0
    function entrarAlVacio(ahora: number) {
      soltarLimites()
      fovDestino = VACIO.fovHorizontal
      irA(VISTA_VACIO, VIAJE_VACIO)
      barrido = { t0: ahora, r0: Math.max(rBAnterior, 1) }
      salida = null
    }
    let cuentaCuadros = 0

    // ---- la caída al agujero (al final de la portada): el scroll maneja la cámara. Sale de donde esté (la toma
    // principal o donde la dejó la persona) por una curva que pasa a la derecha de Gojo y de Sukuna, vuelve al eje,
    // entra al remolino y termina en el centro del agujero; el lente se abre (velocidad) y la cámara gira con el
    // remolino. Al volver a subir, regresa por el mismo camino y los controles siguen desde donde empezó.
    const AGUJERO_V = new THREE.Vector3(...VACIO.agujero)
    const puntosCaida = CAIDA.map(([d, x, y]) => new THREE.Vector3(...puntoDuelo(d, x, y)))
    let caidaActual = 0
    let baseCaida: { pos: THREE.Vector3; obj: THREE.Vector3; fov: number; curva: THREE.CatmullRomCurve3 } | null = null
    const pCaida = new THREE.Vector3()
    const tCaida = new THREE.Vector3()
    const aCaida = new THREE.Vector3()
    const mCaida = new THREE.Vector3()
    function colocarCaida(c: number) {
      if (!baseCaida) {
        viaje = null
        vaiven = null
        baseCaida = {
          pos: camara.position.clone(),
          obj: controles.target.clone(),
          fov: fovH,
          curva: new THREE.CatmullRomCurve3([camara.position.clone(), ...puntosCaida], false, 'centripetal'),
        }
        controles.enabled = false
      }
      // acelera hacia el final
      const u = Math.pow(c, 1.6)
      baseCaida.curva.getPointAt(u, pCaida)
      baseCaida.curva.getTangentAt(u, tCaida)
      // mira hacia adelante por el camino, con algo del agujero mientras pasa a los personajes (no se va de lado);
      // al principio, al mismo objetivo de antes (sin salto)
      aCaida.subVectors(AGUJERO_V, pCaida)
      if (aCaida.lengthSq() > 1) tCaida.lerp(aCaida.normalize(), 0.5 * (1 - THREE.MathUtils.smoothstep(u, 0.8, 0.97))).normalize()
      mCaida.copy(pCaida).addScaledVector(tCaida, 20)
      mCaida.lerpVectors(baseCaida.obj, mCaida, THREE.MathUtils.smoothstep(u, 0, 0.12))
      camara.position.copy(pCaida)
      camara.up.set(0, 1, 0)
      camara.lookAt(mCaida)
      camara.rotateZ(-1.1 * Math.pow(THREE.MathUtils.smoothstep(u, 0.45, 1), 1.5))
      fovH = THREE.MathUtils.lerp(baseCaida.fov, 64, THREE.MathUtils.smoothstep(u, 0.1, 0.9))
      ajustarFov()
    }
    function soltarCaida() {
      if (!baseCaida) return
      camara.position.copy(baseCaida.pos)
      controles.target.copy(baseCaida.obj)
      fovH = baseCaida.fov
      ajustarFov()
      baseCaida = null
      caidaActual = 0
      controles.enabled = true
      controles.update()
    }

    // entrada: arranca más lejos y alto, y se acerca al plano inicial cuando el splat está listo
    const destino = vistaPorId(inicial.current.vista)
    let ultimaVista: Vista = destino
    if (inicial.current.quieto) colocar(destino)
    else colocar({ ...destino, distancia: destino.distancia * 1.7, elevacion: destino.elevacion + 18, azimut: destino.azimut + 35 })

    // la escena arranca (cámara que entra + primera ráfaga) cuando el splat está listo Y la apertura se soltó
    let splatListo = false
    let pedidoAbrir = inicial.current.abierto
    let arrancado = false
    let esperaVacio = 0
    function arrancar() {
      if (arrancado || !splatListo || !pedidoAbrir || inicial.current.quieto) return
      arrancado = true
      cortesActivos = true
      camara.updateMatrixWorld()
      cortes.rafagaYa(camara, performance.now() / 1000)
      irA(destino, 2600)
      // el vacío (13 MB) baja recién cuando la persona soltó la apertura y la cámara terminó de entrar:
      // el scroll está bloqueado hasta entonces, así que llega a tiempo
      esperaVacio = window.setTimeout(cargarVacio, 2800)
    }

    malla.initialized
      .then(() => {
        if (destruido) return
        splatListo = true
        cbRef.current.onProgreso?.(1)
        cbRef.current.onListo?.()
        // lo que no hace falta para ver la portada, recién ahora (la rueda de Mahoraga escucha este aviso)
        document.documentElement.dataset.portada = 'lista'
        window.dispatchEvent(new Event('portada-lista'))
        cargarSiluetas()
        arrancar()
      })
      .catch((err: unknown) => {
        if (!destruido) cbRef.current.onError?.(err instanceof Error ? err.message : String(err))
      })

    // límites del santuario o del vacío (se aplican al terminar el viaje, para que no salte la cámara).
    // En el vacío no hay arriba ni abajo: se puede mirar desde abajo (la cámara principal ya está por debajo de Sukuna).
    const POLAR_SANTUARIO = THREE.MathUtils.degToRad(90 - RELICARIO.elevacionMin)
    function aplicarLimites() {
      controles.minDistance = enVacio ? VACIO.distanciaMin : RELICARIO.distanciaMin
      controles.maxDistance = enVacio ? VACIO.distanciaMax : RELICARIO.distanciaMax
      controles.minPolarAngle = enVacio ? 0.08 : 0.15
      controles.maxPolarAngle = enVacio ? Math.PI - 0.08 : POLAR_SANTUARIO
    }
    // durante un viaje los controles no deben recortar nada
    function soltarLimites() {
      controles.minDistance = 1
      controles.maxDistance = 400
      controles.minPolarAngle = 0.01
      controles.maxPolarAngle = Math.PI - 0.01
    }

    // ---- bucle
    function cuadro(ahora: number) {
      gobernador.cuadro(ahora)
      // ---- el vacío: la barrera sigue al scroll (suavizado); pasado el umbral, la cámara viaja adentro
      vacioObjetivo = cbRef.current.leerVacio?.() ?? 0
      vacioActual += (vacioObjetivo - vacioActual) * 0.07
      if (Math.abs(vacioObjetivo - vacioActual) < 1e-4) vacioActual = vacioObjetivo
      if (!enVacio && vacioObjetivo > 0.62) {
        enVacio = true
        entrarAlVacio(ahora)
      } else if (enVacio && vacioObjetivo < 0.5) {
        enVacio = false
        soltarCaida()
        barrido = null
        salida = { t0: ahora, r0: rBAnterior }
        soltarLimites()
        fovDestino = RELICARIO.fovHorizontal
        irA(ultimaVista, 2600)
      }

      // ---- la caída: con el scroll (suavizado), solo dentro del vacío
      const caidaObjetivo = enVacio ? (cbRef.current.leerCaida?.() ?? 0) : 0
      caidaActual += (caidaObjetivo - caidaActual) * 0.08
      if (Math.abs(caidaObjetivo - caidaActual) < 1e-4) caidaActual = caidaObjetivo
      const cayendo = enVacio && caidaActual > 0.0005
      if (cayendo) colocarCaida(caidaActual)
      else if (baseCaida) soltarCaida()

      if (cayendo) {
        // la cámara ya quedó puesta
      } else if (viaje) {
        const k = Math.min(1, (ahora - viaje.t0) / viaje.dur)
        const e = easeInOut(k)
        controles.target.lerpVectors(viaje.o0, viaje.o1, e)
        esf.set(
          THREE.MathUtils.lerp(viaje.s0.radius, viaje.s1.radius, e),
          THREE.MathUtils.lerp(viaje.s0.phi, viaje.s1.phi, e),
          THREE.MathUtils.lerp(viaje.s0.theta, viaje.s1.theta, e),
        )
        camara.position.setFromSpherical(esf).add(controles.target)
        if (viaje.f0 !== viaje.f1) {
          fovH = THREE.MathUtils.lerp(viaje.f0, viaje.f1, e)
          ajustarFov()
        }
        if (k >= 1) {
          viaje = null
          aplicarLimites()
        }
        vaiven = null
      } else if (autoGiro) {
        // vaivén lento alrededor del encuadre actual
        esf.setFromVector3(tmp.copy(camara.position).sub(controles.target))
        if (!vaiven) vaiven = { base: esf.theta, t0: ahora }
        esf.theta = vaiven.base + VAIVEN.amplitud * Math.sin(((ahora - vaiven.t0) / 1000) * VAIVEN.velocidad)
        camara.position.setFromSpherical(esf).add(controles.target)
      }
      if (!cayendo) controles.update()
      // en el santuario, nunca por debajo del piso: ahí abajo está el reflejo invertido de la escena
      // (en el vacío no hay piso, y en los viajes de entrada o salida la cámara viene de abajo)
      if (!enVacio && !viaje && camara.position.y < RELICARIO.sueloMinimo) camara.position.y = RELICARIO.sueloMinimo
      camara.updateMatrixWorld()
      dCamara.value.copy(camara.position)

      // la barrera: con el scroll; al entrar termina de barrer el santuario en ~1 s; al salir se encoge de a poco
      // mientras el vacío se cierra hacia el agujero (el cielo del choque vuelve a ~0.85 s, el santuario a ~1.2 s,
      // desde afuera)
      let rB = radioDominio(vacioActual)
      const dtCuadro = Math.min(100, Math.max(0, ahora - cuadroAnterior))
      cuadroAnterior = ahora
      if (enVacio) {
        const dt = barrido ? ahora - barrido.t0 : Infinity
        const k = Math.min(1, dt / BARRIDO)
        rB = Math.max(rB, barrido ? barrido.r0 * Math.pow(1000 / barrido.r0, Math.pow(k, 1.5)) : 1000)
        // el vacío se abre (si ya bajó; si no, espera a oscuras). Si se vuelve a entrar mientras se cerraba, sigue
        // desde donde quedó, sin esperar
        if (vacioListo && (dt > ESPERA_ABRIR || abre > 0)) abre = Math.min(1, abre + dtCuadro / ABRIR)
      } else {
        abre = Math.max(0, abre - dtCuadro / CERRAR)
        if (salida) {
          const rS = salida.r0 * Math.exp(-(ahora - salida.t0) / 450)
          if (rS <= rB) salida = null
          else rB = rS
        }
      }
      rBAnterior = rB
      dAbre.value = abre
      const t = ahora / 1000
      const verVacio = vacioMundo.actualizar(camara, t, rB, abre, caidaActual)
      // el latido del vacío: el lente se cierra un instante (no durante viajes, que mueven el lente ellos)
      const pulso = enVacio ? vacioMundo.pulso : 0
      dPulso.value = pulso
      if (enVacio && !viaje && (pulso > 0.002 || camara.fov !== fovPara(camara.aspect, fovH))) {
        ajustarFov(pulso)
        camara.updateMatrixWorld()
      }
      usSilueta.uRadioD.value = rB
      dRadio.value = rB
      if (Math.abs(rB - radioSplat) > 1e-3) {
        radioSplat = rB
        malla.updateVersion()
      }
      // del santuario ya no queda nada: ni se dibuja (en una laptop esto libera casi toda la GPU)
      malla.visible = rB < 70
      // el vacío se ve solo abierto, pero se dibuja (con todo transparente) desde que la barrera empieza a crecer: así
      // ya está en el orden de Spark cuando se abre y no hay tirón. Está animado: se recalcula cada cuadro
      // (con gráficos integrados, uno sí y uno no, salvo que se esté abriendo o cerrando)
      if (mallaVacio) {
        if (calentarVacio > 0) calentarVacio--
        mallaVacio.visible = vacioListo && (abre > 0.001 || rB > 0.005 || calentarVacio > 0)
        if (mallaVacio.visible) {
          dTiempo.value = t
          const toca = calidad !== 'baja' || (cuentaCuadros++ & 1) === 0
          if (toca || abre !== abreAnterior) {
            abreAnterior = abre
            mallaVacio.updateVersion()
          }
        }
      }
      cielo.malla.visible = verVacio < 0.999
      // los cortes de Sukuna paran cuando la barrera alcanza a la cámara
      const alcanzada = rB > camara.position.distanceTo(CENTRO_DOMINIO) * 0.8

      const [sacudidaCortes, destello] = cortes.actualizar(camara, ahora / 1000, cortesActivos && !alcanzada)
      // dentro del vacío no queda ningún corte de Sukuna; la cámara vibra siempre un poco, se sacude con cada latido y
      // cada vez más mientras cae al agujero
      cortes.malla.visible = !enVacio
      const sacudida = enVacio ? 0.14 + 0.85 * pulso + 0.5 * caidaActual * caidaActual : sacudidaCortes
      cielo.actualizar(camara, ahora / 1000, destello)
      // temblor de los cortes: un giro mínimo solo para este cuadro (los controles no se enteran)
      const guardado = camara.quaternion.clone()
      if (sacudida > 0.01) {
        const a = sacudida * 0.012
        giroTemblor.setFromEuler(ejeTemblor.set((Math.random() - 0.5) * a, (Math.random() - 0.5) * a, (Math.random() - 0.5) * a * 0.5))
        camara.quaternion.multiply(giroTemblor)
        camara.updateMatrixWorld()
      }
      renderer.render(escena, camara)
      camara.quaternion.copy(guardado)
    }
    renderer.setAnimationLoop(inicial.current.activo ? cuadro : null)

    apiRef.current = {
      irA: (v, duracion) => {
        ultimaVista = v
        // en el vacío las vistas del santuario no aplican: se guardan para cuando vuelva
        if (!enVacio) irA(v, duracion)
      },
      setAutoGiro: (on) => {
        autoGiro = on
        vaiven = null
      },
      setActivo: (on) => renderer.setAnimationLoop(on ? cuadro : null),
      abrir: () => {
        pedidoAbrir = true
        arrancar()
      },
    }

    if (import.meta.env.DEV) {
      ;(window as unknown as { __visor: unknown }).__visor = {
        camara,
        controles,
        renderer,
        escena,
        malla,
        cortes,
        get mallaVacio() {
          return mallaVacio
        },
        pararCortes: () => (cortesActivos = false),
      }
    }

    return () => {
      destruido = true
      apiRef.current = null
      ro.disconnect()
      renderer.setAnimationLoop(null)
      canvas.removeEventListener('wheel', alAcercar)
      controles.dispose()
      escena.remove(malla)
      malla.dispose()
      if (mallaVacio) {
        escena.remove(mallaVacio)
        mallaVacio.dispose()
      }
      window.clearTimeout(esperaVacio)
      cortes.dispose()
      vacioMundo.dispose()
      siluetas?.traverse((o) => (o as THREE.Mesh).geometry?.dispose())
      materialSilueta.dispose()
      spark.dispose()
      renderer.dispose()
    }
  }, [])

  // vistas pedidas desde la interfaz (el primer render ya lo resuelve la entrada)
  const primero = useRef(true)
  useEffect(() => {
    if (primero.current) {
      primero.current = false
      return
    }
    apiRef.current?.irA(vistaPorId(vista), quieto ? 0 : 1500)
  }, [vista, pedido, quieto])

  useEffect(() => apiRef.current?.setAutoGiro(autoGiro), [autoGiro])
  useEffect(() => apiRef.current?.setActivo(activo), [activo])
  useEffect(() => {
    if (abierto) apiRef.current?.abrir()
  }, [abierto])

  return (
    // la rueda hace scroll (la transición al vacío va con el scroll); Ctrl/⌘ + rueda acerca.
    // En pantallas táctiles el dedo en vertical hace scroll y en horizontal orbita.
    <div className={cn('relative', className)}>
      <canvas
        ref={canvasRef}
        className="block size-full cursor-grab touch-pan-y active:cursor-grabbing"
        aria-label="Escena 3D del santuario de Sukuna con Gojo al frente. Arrastra para orbitar; Ctrl y la rueda, o el pellizco, para acercar."
      />
    </div>
  )
}
