import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { dyno, SparkRenderer, SplatMesh } from '@sparkjsdev/spark'
import { crearCielo } from '@/lib/cieloChoque'
import { crearCortes } from '@/lib/cortes3d'
import { crearGobernador, DPR_MAX, nivelCalidad, segun } from '@/lib/calidad'
import { RELICARIO, SPLAT_BYTES, SPLAT_URL, VACIO, VISTA_VACIO, posicionDe, vistaPorId, type Vista, type VistaId } from '@/lib/escena'
import { CENTRO_DOMINIO, GIRO_REMOLINO, crearVacio, radioDominio } from '@/lib/vacioMundo'
import { crearRuptura } from '@/lib/ruptura'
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

    // la entrada al vacío (ruptura.ts): la última imagen del santuario se congela como un vidrio delante de la cámara del
    // vacío, a 3 m detrás de Gojo, y Gojo la rompe. Mientras vuelan los pedazos, la barrera barre todo el vacío de golpe.
    const ruptura = crearRuptura()
    escena.add(ruptura.malla)
    const captura = new THREE.WebGLRenderTarget(2, 2, { depthBuffer: true })
    let estallido: { t0: number; r0: number } | null = null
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
    // Se descarga cuando el santuario ya está listo (no compite con la carga de la portada). Es lo opuesto del
    // santuario: cada gaussiana aparece cuando la barrera la alcanza, creciendo desde chiquita, con un brillo leve
    // en el frente de la onda. Con ?quieto no hay scroll al vacío: ni se descarga.
    // Además lo anima (en la GPU, cada cuadro):
    //   - el remolino (embudo, aros y esquirlas: de −20 a +5 m sobre el eje y hasta ~48 m de radio) gira alrededor del
    //     eje del agujero, un poco más rápido cerca del negro; la tinta (delante), los personajes, las nebulosas y las
    //     estrellas quedan quietos;
    //   - una onda de luz baja en espiral por el remolino hacia el agujero;
    //   - las esquirlas (trocitos chicos y opacos, ~350) caen en espiral al agujero y vuelven a empezar;
    //   - Gojo no aparece hasta que rompe el vidrio (si no, la barrera lo mostraría pegado a la cámara del santuario).
    let mallaVacio: SplatMesh | null = null
    let vacioListo = false
    let radioVacio = -1
    const dTiempo = new dyno.DynoFloat({ value: 0 })
    const dPulso = new dyno.DynoFloat({ value: 0 })
    const dConGojo = new dyno.DynoFloat({ value: 0 })
    const dAgujero = new dyno.DynoVec3({ value: new THREE.Vector3(...VACIO.agujero) })
    const dEje = new dyno.DynoVec3({ value: new THREE.Vector3(...VACIO.eje) })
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
          inTypes: { gsplat: dyno.Gsplat, centro: 'vec3', radio: 'float', t: 'float', pulso: 'float', conGojo: 'float', agujero: 'vec3', eje: 'vec3' },
          outTypes: { gsplat: dyno.Gsplat },
          globals: () => [ANIMAR_VACIO],
          statements: ({ inputs, outputs }) => {
            const g = inputs.gsplat
            const o = outputs.gsplat
            return [
              `${o} = ${g};`,
              // ---- aparecer dentro de la barrera (y Gojo, solo después de romper el vidrio)
              `float rD = max(${inputs.radio}, 1e-4);`,
              `float dD = distance(${g}.center, ${inputs.centro});`,
              `float dentro = 1.0 - smoothstep(rD * 0.82, rD, dD);`,
              `dentro *= mix(smoothstep(2.2, 3.2, dD), 1.0, ${inputs.conGojo});`,
              `float onda = smoothstep(rD * 0.6, rD * 0.9, dD) * dentro;`,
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
              // ---- barrera
              `${o}.rgba.rgb = mix(${o}.rgba.rgb, vec3(0.8, 0.9, 1.0) * 1.3, onda * 0.45);`,
              `${o}.rgba.a *= dentro;`,
              `${o}.scales *= mix(0.15, 1.0, dentro);`,
            ]
          },
        })
        return {
          gsplat: animar.apply({ gsplat, centro: dCentro, radio: dRadio, t: dTiempo, pulso: dPulso, conGojo: dConGojo, agujero: dAgujero, eje: dEje }).gsplat,
        }
      })
      escena.add(m)
      mallaVacio = m
      m.initialized
        .then(() => {
          if (destruido) return
          vacioListo = true
          radioVacio = -1
          // el cielo del vacío se hornea ahora (un tirón chico), no en el momento de la transición
          vacioMundo.preparar()
        })
        .catch((err: unknown) => console.warn('Splat del vacío:', err))
    }

    // ---- la entrada: Gojo rompe el dominio de Sukuna
    function entrarAlVacio(ahora: number) {
      // 1. la última imagen del santuario, tal como está en pantalla
      const tam = renderer.getDrawingBufferSize(new THREE.Vector2())
      captura.setSize(tam.x, tam.y)
      renderer.setRenderTarget(captura)
      renderer.render(escena, camara)
      renderer.setRenderTarget(null)
      // 2. corte seco a la toma principal del vacío, con su lente (el vidrio tapa el salto)
      viaje = null
      vaiven = null
      fovH = fovDestino = VACIO.fovHorizontal
      colocar(VISTA_VACIO)
      ajustarFov()
      aplicarLimites()
      camara.updateMatrixWorld()
      // 3. el vidrio, 3 m detrás de Gojo; él aparece al romperlo y la barrera barre todo el vacío
      dConGojo.value = 1
      ruptura.romper(camara, captura.texture, CENTRO_DOMINIO, camara.position.distanceTo(CENTRO_DOMINIO) - 3, ahora / 1000)
      estallido = { t0: ahora, r0: Math.max(rBAnterior, 1) }
      salida = null
    }
    let cuentaCuadros = 0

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
      // ---- el vacío: la barrera sigue al scroll (suavizado); pasado el umbral, Gojo rompe el dominio y estamos adentro
      vacioObjetivo = cbRef.current.leerVacio?.() ?? 0
      vacioActual += (vacioObjetivo - vacioActual) * 0.07
      if (Math.abs(vacioObjetivo - vacioActual) < 1e-4) vacioActual = vacioObjetivo
      if (!enVacio && vacioObjetivo > 0.62) {
        enVacio = true
        entrarAlVacio(ahora)
      } else if (enVacio && vacioObjetivo < 0.5) {
        enVacio = false
        ruptura.ocultar()
        estallido = null
        salida = { t0: ahora, r0: rBAnterior }
        dConGojo.value = 0
        soltarLimites()
        fovDestino = RELICARIO.fovHorizontal
        irA(ultimaVista, 2600)
      }

      if (viaje) {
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
      } else if (autoGiro && !ruptura.activa) {
        // vaivén lento alrededor del encuadre actual (quieto mientras se rompe el vidrio, que está fijo en el mundo)
        esf.setFromVector3(tmp.copy(camara.position).sub(controles.target))
        if (!vaiven) vaiven = { base: esf.theta, t0: ahora }
        esf.theta = vaiven.base + VAIVEN.amplitud * Math.sin(((ahora - vaiven.t0) / 1000) * VAIVEN.velocidad)
        camara.position.setFromSpherical(esf).add(controles.target)
      }
      controles.update()
      // en el santuario, nunca por debajo del piso: ahí abajo está el reflejo invertido de la escena
      // (en el vacío no hay piso, y en los viajes de entrada o salida la cámara viene de abajo)
      if (!enVacio && !viaje && camara.position.y < RELICARIO.sueloMinimo) camara.position.y = RELICARIO.sueloMinimo
      camara.updateMatrixWorld()

      // la barrera: con el scroll; al romperse el vidrio barre todo el vacío en ~1.4 s; al salir se encoge de a poco
      let rB = radioDominio(vacioActual)
      if (enVacio) {
        const k = estallido ? Math.min(1, (ahora - estallido.t0) / 1400) : 1
        rB = Math.max(rB, estallido ? estallido.r0 * Math.pow(1000 / estallido.r0, k * k) : 1000)
      } else if (salida) {
        const rS = salida.r0 * Math.exp(-(ahora - salida.t0) / 450)
        if (rS <= rB) salida = null
        else rB = rS
      }
      rBAnterior = rB
      const t = ahora / 1000
      const verVacio = vacioMundo.actualizar(camara, t, rB)
      ruptura.actualizar(t)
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
      // el vacío solo existe dentro de la barrera; está animado, así que se recalcula cada cuadro
      // (con gráficos integrados, uno sí y uno no, salvo que la barrera se esté moviendo)
      if (mallaVacio) {
        mallaVacio.visible = vacioListo && rB > 0.005
        if (mallaVacio.visible) {
          dTiempo.value = t
          const toca = calidad !== 'baja' || (cuentaCuadros++ & 1) === 0
          if (toca || Math.abs(rB - radioVacio) > 1e-3) {
            radioVacio = rB
            mallaVacio.updateVersion()
          }
        }
      }
      cielo.malla.visible = verVacio < 0.999
      // los cortes de Sukuna paran cuando la barrera alcanza a la cámara
      const alcanzada = rB > camara.position.distanceTo(CENTRO_DOMINIO) * 0.8

      const [sacudidaCortes, destello] = cortes.actualizar(camara, ahora / 1000, cortesActivos && !alcanzada)
      // dentro del vacío no queda ningún corte de Sukuna; la cámara vibra siempre un poco y se sacude con cada latido
      cortes.malla.visible = !enVacio
      const sacudida = enVacio ? 0.14 + 0.85 * pulso : sacudidaCortes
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
      ruptura.dispose()
      captura.dispose()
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
