/**
 * Escena de la portada: el relicario (santuario de Sukuna, Gojo al frente, pilas de cráneos).
 * Coordenadas en el espacio de three.js del visor: X = X de Blender, Y = Z de Blender, Z = −(Y de Blender + 3).
 * El splat se exportó recentrado en (0, −3, 0) de Blender, el suelo bajo el centro del santuario.
 * ESPIRAL y CIFRAS solo los usan las secciones del "cómo se hizo", retiradas de la página (están en _retirado/).
 */

export type V3 = [number, number, number]

/** De Blender (Z arriba) al espacio del visor. */
const b = (x: number, y: number, z: number): V3 => [x, z, -(y + 3)]

export const RELICARIO = {
  url: '/splat/relicario.compressed.ply',
  bytes: 10_955_746,
  gaussianas: 433_320,
  vistas: 300,
  /** Base de la cámara de héroe (derecha, arriba, frente): el cielo de Blender vive en su plano. */
  camaraHeroe: { derecha: [1, 0, 0] as V3, arriba: [0, 0.966, 0.259] as V3, frente: [0, 0.259, -0.966] as V3 },
  /** La cámara nunca baja de aquí: debajo del piso está el "mundo espejo" de los reflejos. */
  sueloMinimo: 0.3,
  /** FOV vertical inicial y ángulo horizontal de la cámara de héroe (20 mm en sensor de 36 mm). */
  fov: 54,
  fovHorizontal: 84,
  distanciaMin: 1.8,
  distanciaMax: 34,
  /** Elevación mínima (grados): la de la cámara de héroe, que mira desde el suelo hacia arriba. */
  elevacionMin: -16,
}

/** Compatibilidad con el visor. */
export const SPLAT_URL = RELICARIO.url
export const SPLAT_BYTES = RELICARIO.bytes

export type VistaId = 'plano' | 'santuario' | 'sukuna' | 'gojo' | 'cenital' | 'vacio'

export type Vista = {
  id: VistaId
  etiqueta: string
  /** Etiqueta para pantallas chicas. */
  corta?: string
  descripcion: string
  objetivo: V3
  /** Azimut como en Blender: 0° = +X, −90° = frente (−Y de Blender). */
  azimut: number
  elevacion: number
  distancia: number
}

// "plano" es la cámara de héroe del .blend: (−6, −18.5, 0.45) mirando a +Y con 15° hacia arriba
export const VISTAS: Vista[] = [
  { id: 'plano', etiqueta: 'Plano', descripcion: 'El encuadre del render original, detrás de Gojo', objetivo: [-6, 4.59, 0.04], azimut: -90, elevacion: -15, distancia: 16 },
  { id: 'santuario', etiqueta: 'Santuario', descripcion: 'El santuario completo', objetivo: [0, 4, -1], azimut: -90, elevacion: 10, distancia: 27 },
  { id: 'sukuna', etiqueta: 'Sukuna', descripcion: 'Sukuna sobre el tejado', objetivo: b(0, -2.8, 8.4), azimut: -100, elevacion: 8, distancia: 3.6 },
  { id: 'gojo', etiqueta: 'Gojo', descripcion: 'Gojo de frente, con el fuego azul en las manos', objetivo: b(-6.85, -16.8, 0.85), azimut: 72, elevacion: 14, distancia: 3.6 },
  { id: 'cenital', etiqueta: 'Cenital', descripcion: 'Vista desde arriba', objetivo: [0, 2, -1], azimut: -90, elevacion: 52, distancia: 30 },
]

/* ---------------- El Vacío Infinito (無量空処) ---------------- */

/** Gojo en el splat del santuario (Blender (−6.85, −16.8, 0.85)): de sus manos nace la barrera del dominio. */
export const CENTRO_BARRERA: V3 = [-6.85, 1.0, 13.8]

/**
 * El vacío es un splat aparte (Documents\VacioInfinito), exportado con origen en los pies de Sukuna
 * (Blender (0, 8, 0) de esa escena) y la misma convención que el relicario. Se coloca de modo que su Gojo
 * (Blender (−1.223, 0.027, 0.016), volando hacia Sukuna) caiga justo donde nace la barrera: el santuario se
 * desintegra desde Gojo y el vacío aparece desde el mismo punto. Sin girar: los dos miran hacia −Z del visor.
 */
const GOJO_VACIO: V3 = [-1.223, 0.016, -(0.027 - 8)]
const ORIGEN_VACIO: V3 = [CENTRO_BARRERA[0] - GOJO_VACIO[0], CENTRO_BARRERA[1] - GOJO_VACIO[1], CENTRO_BARRERA[2] - GOJO_VACIO[2]]
/** De Blender (escena del vacío) al espacio del visor. */
const vb = (x: number, y: number, z: number): V3 => [ORIGEN_VACIO[0] + x, ORIGEN_VACIO[1] + z, ORIGEN_VACIO[2] - (y - 8)]

export const VACIO = {
  url: '/splat/vacio.compressed.ply',
  posicion: ORIGEN_VACIO,
  /** El agujero negro (Blender (0, 62, 17), radio 9). */
  agujero: vb(0, 62, 17),
  radioAgujero: 9,
  /**
   * Eje del remolino: sale del agujero hacia los personajes (en Blender, de (0, 62, 17) hacia (0, 0, 1.6)).
   * El remolino ocupa hasta ~40 m de radio y de −12 a +1 m sobre este eje; la tinta está delante (> 9 m) y los
   * personajes a 55 m: así se anima solo el remolino.
   */
  eje: [0, -0.241062, 0.970519] as V3,
  /** Profundidad del embudo: z(r) = −hondo·(R/r)² sobre el eje (como zf() en armar_vacio.py). */
  hondo: 9.9,
  /** Ángulo horizontal de la cámara principal del vacío (55 mm en sensor de 36 mm). */
  fovHorizontal: 36.2,
  /** Distancias de órbita: los personajes se ven de lejos (el dataset no se acercó a menos de 13 m). */
  distanciaMin: 14,
  distanciaMax: 120,
}

/**
 * La toma principal del vacío: la línea de Camara_Duelo del .blend (cámara → pecho de Sukuna → centro del agujero),
 * pero más cerca (22 m de Sukuna en vez de 28): Sukuna queda centrado dentro del círculo negro, de frente y de espaldas
 * al agujero, y Gojo (reubicado, ver POSE_GOJO) arriba a la izquierda sobre el anillo blanco del remolino.
 * No es un botón: se llega con el scroll.
 */
export const VISTA_VACIO: Vista = {
  id: 'vacio',
  etiqueta: 'Vacío',
  descripcion: 'Dentro del Vacío Infinito: Gojo contra Sukuna frente al agujero',
  objetivo: vb(0, 8.48, 1.39),
  azimut: -90,
  elevacion: -16.26,
  distancia: 22.5,
}

/* La base del duelo (la del .blend): MIRA de Sukuna al agujero, DER a la derecha de la toma, ARR hacia arriba. */
const resta = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const unitario = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2])
  return [a[0] / l, a[1] / l, a[2] / l]
}
const combinar = (base: V3, ...pares: [V3, number][]): V3 =>
  pares.reduce<V3>((p, [v, k]) => [p[0] + v[0] * k, p[1] + v[1] * k, p[2] + v[2] * k], base)
/** El pecho de Sukuna en el vacío: el centro de la toma y del duelo. */
export const PECHO_SUKUNA: V3 = vb(0, 8, 1.25)
const MIRA = unitario(resta(VACIO.agujero, PECHO_SUKUNA))
const DER = unitario([-MIRA[2], 0, MIRA[0]]) // MIRA × (0, 1, 0)
const ARR: V3 = [DER[1] * MIRA[2] - DER[2] * MIRA[1], DER[2] * MIRA[0] - DER[0] * MIRA[2], DER[0] * MIRA[1] - DER[1] * MIRA[0]]
/** Un punto del duelo: `d` metros desde el pecho de Sukuna hacia el agujero (negativo = hacia la cámara), x a la derecha, y arriba. */
export const puntoDuelo = (d: number, x: number, y: number): V3 => combinar(PECHO_SUKUNA, [MIRA, d], [DER, x], [ARR, y])

/**
 * Gojo reubicado en la toma (se mueve y gira como un bloque en el shader del splat; el entrenamiento no cambia):
 * 9 m delante de Sukuna, arriba a la izquierda, sobre el anillo blanco del remolino (en el .blend estaba casi en la
 * línea de la cámara, de espaldas y contra el negro, donde no se leía). Se lanza en picada hacia Sukuna: hacia la
 * derecha, abajo y al fondo, así se lo ve casi de perfil (~70°). A ~13 m de la cámara: más cerca los modelos se ven mal.
 */
export const POSE_GOJO = {
  centro: puntoDuelo(-9, -2.6, 1.15),
  rumbo: unitario(combinar([0, 0, 0], [DER, 0.75], [MIRA, 0.5], [ARR, -0.3])),
  /** Giro extra sobre su propio eje (rad), por si el giro más corto lo deja de espaldas. */
  giro: 0,
}

/**
 * Los personajes del vacío (para sus efectos en el splat y en three.js), medidos en armar_vacio.py:
 *   - Gojo: centro de su caja (es CENTRO_BARRERA), hacia dónde vuela (al pecho de Sukuna) y su largo;
 *   - Sukuna: sus pies, su alto (agachado, piernas abiertas, puños) y media caja.
 */
export const PERSONAJES_VACIO = {
  gojo: CENTRO_BARRERA,
  rumboGojo: [0.1499, 0.1512, -0.9771] as V3,
  largoGojo: 1.75,
  sukuna: vb(0, 8, 0),
  altoSukuna: 1.65,
  mediaCajaSukuna: [0.95, 0.95, 0.75] as V3,
}

/**
 * La cámara del héroe de armar_vacio.py (no es la de la web): todas las manchas de tinta miran hacia ella, a 18–75 m,
 * entre 6° y 40° del eje que va de ella al agujero. Sirve para encontrar la tinta en el splat.
 */
export const CAMARA_TINTA: V3 = vb(5.5, -16, 2.6)

/**
 * La caída al agujero con el scroll: puntos del duelo (puntoDuelo: d desde el pecho de Sukuna hacia el agujero, x a la
 * derecha, y arriba). Pasa por la derecha, lejos de Gojo (arriba a la izquierda, 9 m antes de Sukuna) y de Sukuna (los
 * modelos no aguantan primeros planos), vuelve al eje, entra al remolino y termina en el centro del agujero (56.25 m).
 */
export const CAIDA: [number, number, number][] = [
  [-14, 3.6, -2.0],
  [-6, 5.4, -2.2],
  [1.5, 5.2, -1.3],
  [17, 2.0, 0],
  [38, 0, 0],
  [56.25, 0, 0],
]

export function vistaPorId(id: VistaId): Vista {
  return VISTAS.find((v) => v.id === id) ?? VISTAS[0]
}

const RAD = Math.PI / 180

/** Posición de cámara (three.js) para una vista. */
export function posicionDe(v: Vista): V3 {
  const az = v.azimut * RAD
  const el = v.elevacion * RAD
  const [tx, ty, tz] = v.objetivo
  return [
    tx + v.distancia * Math.cos(el) * Math.cos(az),
    ty + v.distancia * Math.sin(el),
    tz - v.distancia * Math.cos(el) * Math.sin(az),
  ]
}

/* ---------------- La espiral del dataset (igual que en el .blend) ---------------- */

export const ESPIRAL = {
  vistas: 180,
  vueltas: 2,
  elevacionInicial: -4,
  elevacionFinal: 62,
  distancia: 2.009,
  /** Azimut de la cámara cinematográfica original, donde empieza la espiral. */
  azimutInicial: Math.atan2(-2.95, 0.958) / RAD,
  resolucion: 1080,
  /** Cuadros incluidos en la web: uno de cada tres. */
  paso: 3,
}

export const CUADROS_WEB = Math.ceil(ESPIRAL.vistas / ESPIRAL.paso)

export function cuadroDeDataset(indiceWeb: number) {
  return 1 + ESPIRAL.paso * indiceWeb
}

export function poseDeCuadro(cuadro: number) {
  const t = (cuadro - 1) / (ESPIRAL.vistas - 1)
  const giro = ((cuadro - 1) * 360 * ESPIRAL.vueltas) / ESPIRAL.vistas
  const elevacion = ESPIRAL.elevacionInicial + (ESPIRAL.elevacionFinal - ESPIRAL.elevacionInicial) * t
  return { giro, elevacion, vuelta: Math.floor(giro / 360) + 1 }
}

/** Posición en Blender (Z arriba, relativa al centro) de la cámara del cuadro dado. */
export function camaraBlender(cuadro: number): V3 {
  const { giro, elevacion } = poseDeCuadro(cuadro)
  const phi = (ESPIRAL.azimutInicial + giro) * RAD
  const el = elevacion * RAD
  const r = ESPIRAL.distancia
  return [r * Math.cos(el) * Math.cos(phi), r * Math.cos(el) * Math.sin(phi), r * Math.sin(el)]
}

/* ---------------- Cifras reales del proceso ---------------- */

export const CIFRAS = {
  triangulosModelo: 1_928_500,
  puntosIniciales: 134_997,
  gaussianasEntrenadas: 220_247,
  gaussianasWeb: 158_951,
  iteraciones: 30_000,
  megabytes: 9_742_471 / 1_000_000, // el splat de Gojo y Sukuna (gojo.compressed.ply)
  segundosPorVista: 6,
}

export const numero = (n: number, decimales = 0) =>
  n.toLocaleString('es-PE', { minimumFractionDigits: decimales, maximumFractionDigits: decimales }).replace('-', '−')
