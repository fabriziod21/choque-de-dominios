import * as THREE from 'three'
import { dyno, SparkRenderer, SplatMesh } from '@sparkjsdev/spark'
import { crearCortes } from '@/lib/cortes3d'
import { DPR_MAX, nivelCalidad } from '@/lib/calidad'

/*
  "Tres contra uno": Sukuna entre Agito y Mahoraga, como en la viñeta del manga, como splat (Documents\DosContraUno:
  el .blend renderizado desde ~280 vistas, entrenado y limpiado con splat\dos_tools.py). La versión anterior, con los
  GLB de Tripo tal cual (~126 MB) y luces de three.js, está en _retirado/dosContraUnoEscena_glb.ts.
  El splat tiene el origen del .blend (el piso entre los tres) y la misma conversión que tenían los GLB:
  (x, y, z) de Blender → (x, z, −y). La cámara es Gojo: baja desde lo alto hasta el encuadre de la viñeta, el mismo
  camino con el que se renderizó el dataset.
  Las luces vienen horneadas en el splat; el encendido de cada personaje con el scroll (y la bruma, y el destello
  rojo de los cortes) se hace en la GPU, sobre cada gaussiana.
*/

export const SPLAT_DOS = { url: '/splat/dos.compressed.ply', bytes: 24_498_792 }

export type EstadoDos = {
  t: number
  aparece: number // 0..1 luz general
  sukuna: number // 0..1 su contraluz rojo
  agito: number
  mahoraga: number
  camara: number // 0..1 recorrido
  cortes: boolean
  puntero: { x: number; y: number }
  /** 0..1 los resplandores (se apagan mientras la escena está entintada por la viñeta) */
  brillo?: number
}

/** Resplandores (el bloom de la versión con luces): un div por personaje, se ubican sobre la escena. */
export type BrillosDos = Partial<Record<'sukuna' | 'agito' | 'mahoraga', HTMLElement | null>>
/** Tamaño base (px) de los divs de los resplandores. */
export const BRILLO_PX = 100

export type EscenaDos = {
  actualizar: (e: EstadoDos) => void
  ajustar: () => void
  destruir: () => void
}

const rad = THREE.MathUtils.degToRad
/** Ángulo horizontal del lente de 34 mm del render. */
const FOV_HORIZONTAL = 55.8
const FONDO = 0x06070b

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

/*
  Las luces sobre el splat. Cada personaje es una zona (cilindro sobre el piso, en el espacio del mundo):
    Sukuna   pies en (0, −0.9), ~2.4 m de alto        contraluz rojo
    Agito    pies en (−1.55, 0.2), a la izquierda     contraluz azul
    Mahoraga pies en (1.6, 0.1), a la derecha         contraluz cálido
  Con su luz apagada un personaje queda en penumbra (42 %); al encenderse destella con el color de su contraluz.
  El resplandor rojo del piso alrededor de Sukuna se enciende con él. La bruma se calcula desde el encuadre de la
  viñeta (fija: así no hay que recalcular el splat cada vez que la cámara se mueve con el puntero).
*/
const LUCES = /* glsl */ `
  float zonaDe(vec3 c, vec2 pie, float radio, float alto) {
    return step(0.04, c.y) * step(c.y, alto) * (1.0 - smoothstep(radio * 0.85, radio, length(c.xz - pie)));
  }
`

// dónde y de qué tamaño (m) es el resplandor de cada uno: el aura de Sukuna y el contraluz sobre la cabeza de los otros
const BRILLOS = {
  sukuna: { punto: new THREE.Vector3(0, 1.1, -0.9), tam: 2.8 },
  agito: { punto: new THREE.Vector3(-1.5, 2.95, 0.05), tam: 2.6 },
  mahoraga: { punto: new THREE.Vector3(1.45, 2.95, 0.1), tam: 3.0 },
} as const

export async function crearEscenaDos(
  canvas: HTMLCanvasElement,
  onProgreso?: (fraccion: number) => void,
  brillos: BrillosDos = {},
): Promise<EscenaDos> {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' })
  renderer.setClearColor(FONDO, 1)

  const escena = new THREE.Scene()
  const camara = new THREE.PerspectiveCamera(40, 1, 0.05, 80)
  const spark = new SparkRenderer({ renderer })
  escena.add(spark)

  // ---- el splat
  const malla = new SplatMesh({
    url: SPLAT_DOS.url,
    onProgress: (e: ProgressEvent) => {
      const total = e.lengthComputable && e.total > 0 ? e.total : SPLAT_DOS.bytes
      onProgreso?.(Math.min(0.99, e.loaded / total))
    },
  })
  malla.quaternion.set(1, 0, 0, 0) // convención de splats (Y abajo) → three.js (Y arriba)
  escena.add(malla)

  const dAparece = new dyno.DynoFloat({ value: 0 })
  const dSukuna = new dyno.DynoFloat({ value: 0 })
  const dAgito = new dyno.DynoFloat({ value: 0 })
  const dMahoraga = new dyno.DynoFloat({ value: 0 })
  const dDestello = new dyno.DynoFloat({ value: 0 })
  malla.worldModifier = dyno.dynoBlock({ gsplat: dyno.Gsplat }, { gsplat: dyno.Gsplat }, ({ gsplat }) => {
    const luces = new dyno.Dyno({
      inTypes: { gsplat: dyno.Gsplat, aparece: 'float', sukuna: 'float', agito: 'float', mahoraga: 'float', destello: 'float' },
      outTypes: { gsplat: dyno.Gsplat },
      globals: () => [LUCES],
      statements: ({ inputs, outputs }) => {
        const g = inputs.gsplat
        const o = outputs.gsplat
        return [
          `${o} = ${g};`,
          `vec3 c = ${g}.center;`,
          `float wS = zonaDe(c, vec2(0.0, -0.9), 0.85, 2.6);`,
          `float wA = zonaDe(c, vec2(-1.55, 0.2), 2.4, 7.5) * step(c.x, -0.25);`,
          `float wM = zonaDe(c, vec2(1.6, 0.1), 2.4, 7.5) * step(0.25, c.x);`,
          // el piso alrededor de Sukuna: sin su luz pierde el resplandor rojo (se le quita el exceso de rojo, no se
          // oscurece: oscurecido quedaba una mancha más oscura que las baldosas)
          `vec3 c0 = ${g}.rgba.rgb;`,
          `float wP = step(c.y, 0.04) * (1.0 - smoothstep(0.5, 2.6, length(c.xz - vec2(0.0, -1.5))));`,
          `float kS = ${inputs.sukuna};`,
          `float kA = ${inputs.agito};`,
          `float kM = ${inputs.mahoraga};`,
          `float luz = mix(0.03, 1.0, ${inputs.aparece});`,
          `luz *= mix(1.0, mix(0.42, 1.0, kS), wS) * mix(1.0, mix(0.42, 1.0, kA), wA) * mix(1.0, mix(0.42, 1.0, kM), wM);`,
          `vec3 rgb = mix(c0, vec3(min(c0.r, max(c0.g, c0.b) * 1.04), c0.g, c0.b), wP * (1.0 - kS)) * luz;`,
          // el cuarto como en la versión con luces: paredes azul noche y el piso que se apaga hacia los bordes
          // (el render del dataset lo dejó gris claro y plano)
          `float wC = max(wS, max(wA, wM));`,
          `float alto = step(0.04, c.y);`,
          `float lejos = smoothstep(1.5, 7.5, length(c.xz - vec2(0.0, -0.4)));`,
          `vec3 tonoPiso = mix(vec3(0.80, 0.84, 0.95), vec3(0.40, 0.44, 0.56), lejos);`,
          `rgb *= mix(vec3(1.0), mix(tonoPiso, vec3(0.30, 0.34, 0.48), alto), 1.0 - wC);`,
          // los personajes con más contraste; Sukuna más claro cuando tiene su luz
          `rgb = mix(rgb, pow(max(rgb, vec3(0.0)), vec3(1.2)) * 1.22, wC);`,
          `rgb *= 1.0 + 0.3 * wS * kS;`,
          // contraluces: la parte alta de Agito y de Mahoraga toma el color de su luz
          `rgb *= mix(vec3(1.0), vec3(0.92, 1.0, 1.18), wA * kA * smoothstep(1.4, 3.2, c.y));`,
          `rgb *= mix(vec3(1.0), vec3(1.25, 1.08, 0.9), wM * kM * smoothstep(1.4, 3.2, c.y));`,
          // al encenderse, cada contraluz destella con su color
          `float rojizo = clamp((c0.r - max(c0.g, c0.b)) * 6.0, 0.0, 1.0);`,
          `rgb += vec3(1.0, 0.1, 0.04) * 0.3 * max(wS, wP * rojizo * 0.6) * kS * (1.0 - kS) * 4.0;`,
          `rgb += vec3(0.45, 0.62, 1.0) * 0.22 * wA * kA * (1.0 - kA) * 4.0;`,
          `rgb += vec3(1.0, 0.82, 0.62) * 0.22 * wM * kM * (1.0 - kM) * 4.0;`,
          // la bruma del render (FogExp2 0.032), vista desde el encuadre de la viñeta
          `float dB = distance(c, vec3(0.0, 4.6, 4.3));`,
          `float bruma = 1.0 - exp(-pow(0.032 * dB, 2.0));`,
          `rgb = mix(rgb, vec3(0.024, 0.027, 0.043), bruma);`,
          // el destello de los cortes tiñe todo de rojo (más fuerte cerca de Sukuna)
          `float d = ${inputs.destello} * (0.55 + 0.45 * max(wS, wP));`,
          `rgb = mix(rgb, rgb * vec3(1.7, 0.45, 0.4) + vec3(0.16, 0.0, 0.0), clamp(d, 0.0, 1.0));`,
          `${o}.rgba.rgb = rgb;`,
        ]
      },
    })
    return {
      gsplat: luces.apply({ gsplat, aparece: dAparece, sukuna: dSukuna, agito: dAgito, mahoraga: dMahoraga, destello: dDestello }).gsplat,
    }
  })
  await malla.initialized
  onProgreso?.(1)

  // ---- los cortes de Sukuna al final (los mismos de la portada, carmesí)
  const cortes = crearCortes()
  escena.add(cortes.malla)

  const ajustar = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight
    if (!w || !h) return
    // tope según el equipo (calidad.ts). El splat aguanta 1080p completo con gráficos integrados (con 1 M de píxeles,
    // lo que pedían los GLB con bloom, en 1920×1080 se dibujaba al 74 % y se veía borroso); solo los celulares bajan
    const nivel = nivelCalidad()
    const dpr = Math.min(window.devicePixelRatio || 1, DPR_MAX[nivel], Math.sqrt((nivel === 'baja' ? 1.0e6 : 2.2e6) / (w * h)))
    renderer.setPixelRatio(dpr)
    renderer.setSize(w, h, false)
    camara.aspect = w / h
    const v = (2 * Math.atan(Math.tan(rad(FOV_HORIZONTAL / 2)) / camara.aspect) * 180) / Math.PI
    camara.fov = Math.min(Math.max(v, 30), 78)
    camara.updateProjectionMatrix()
  }
  ajustar()

  const pos = new THREE.Vector3(), mira = new THREE.Vector3(), proy = new THREE.Vector3()
  const giroTemblor = new THREE.Quaternion(), ejeTemblor = new THREE.Euler()
  // el splat se recalcula solo cuando cambia alguna luz
  const antes = { aparece: -1, sukuna: -1, agito: -1, mahoraga: -1, destello: -1 }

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
    // Sukuna late despacio
    const late = e.sukuna * (1 + 0.06 * Math.sin(t * 2.3))
    const ahora = { aparece: e.aparece, sukuna: Math.min(1, late), agito: e.agito, mahoraga: e.mahoraga, destello }
    let cambio = false
    for (const k of Object.keys(ahora) as (keyof typeof ahora)[]) {
      if (Math.abs(ahora[k] - antes[k]) > 2e-3) {
        antes[k] = ahora[k]
        cambio = true
      }
    }
    if (cambio) {
      dAparece.value = ahora.aparece
      dSukuna.value = ahora.sukuna
      dAgito.value = ahora.agito
      dMahoraga.value = ahora.mahoraga
      dDestello.value = ahora.destello
      malla.updateVersion()
    }

    // resplandores sobre la escena (proyectados con la cámara sin el temblor)
    const ancho = canvas.clientWidth, altoPx = canvas.clientHeight
    const fuerza = { sukuna: Math.min(1, late) * (1 + destello * 1.2), agito: e.agito, mahoraga: e.mahoraga }
    for (const k of Object.keys(BRILLOS) as (keyof typeof BRILLOS)[]) {
      const el = brillos[k]
      if (!el) continue
      const { punto, tam } = BRILLOS[k]
      proy.copy(punto).project(camara)
      const op = Math.min(1, fuerza[k] * (e.brillo ?? 1))
      if (op < 0.01 || proy.z > 1) {
        el.style.opacity = '0'
        continue
      }
      const px = (tam * altoPx) / (2 * camara.position.distanceTo(punto) * Math.tan(rad(camara.fov / 2)))
      const x = ((proy.x + 1) / 2) * ancho - BRILLO_PX / 2
      const y = ((1 - proy.y) / 2) * altoPx - BRILLO_PX / 2
      el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) scale(${(px / BRILLO_PX).toFixed(3)})`
      el.style.opacity = op.toFixed(3)
    }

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

  if (import.meta.env.DEV) Object.assign(window, { __dos: { camara, escena, renderer, malla } })

  return {
    actualizar,
    ajustar,
    destruir: () => {
      cortes.dispose()
      escena.remove(malla)
      malla.dispose()
      spark.dispose()
      renderer.dispose()
    },
  }
}
