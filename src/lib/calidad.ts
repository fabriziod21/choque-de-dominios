/*
  Calidad según el equipo, para que la página corra bien también en una laptop (p. ej. un Ryzen 5 con gráficos
  integrados Radeon Vega).
  - `nivelCalidad()` mira la tarjeta gráfica (WEBGL_debug_renderer_info), los núcleos, la memoria y si es móvil:
      alta  → tarjeta dedicada (RTX/GTX, Radeon RX…): todo al máximo
      media → gráficos integrados (Radeon Graphics/Vega, Intel Iris/UHD, Apple): menos partículas y resolución
      baja  → celulares y equipos con ≤ 4 núcleos o ≤ 4 GB
    `?calidad=alta|media|baja` en la URL lo fuerza (para probar).
  - `crearGobernador()` mide los cuadros por segundo de una escena y baja (o vuelve a subir) su resolución
    en vivo para sostener ~50 fps sin que se note.
*/

export type Nivel = 'alta' | 'media' | 'baja'

let nivel: Nivel | null = null
let gpu = ''

function leerGpu() {
  try {
    const c = document.createElement('canvas')
    const gl = (c.getContext('webgl2') || c.getContext('webgl')) as WebGLRenderingContext | null
    if (!gl) return ''
    const ext = gl.getExtension('WEBGL_debug_renderer_info')
    const nombre = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER))
    gl.getExtension('WEBGL_lose_context')?.loseContext()
    return nombre
  } catch {
    return ''
  }
}

export function nivelCalidad(): Nivel {
  if (nivel) return nivel
  const pedido = new URLSearchParams(window.location.search).get('calidad')
  if (pedido === 'alta' || pedido === 'media' || pedido === 'baja') return (nivel = pedido)
  gpu = leerGpu()
  const movil = window.matchMedia('(pointer: coarse)').matches || Math.min(screen.width, screen.height) < 700
  const nucleos = navigator.hardwareConcurrency || 4
  const memoria = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8
  const dedicada = /nvidia|geforce|rtx|gtx|quadro|radeon rx|rx \d{3,4}|radeon pro|arc\(tm\) a|arc a\d/i.test(gpu)
  if (movil || nucleos <= 4 || memoria <= 4) nivel = 'baja'
  else if (dedicada) nivel = 'alta'
  else nivel = 'media' // integrada o desconocida: mejor quedarse corto que trabarse
  if (import.meta.env.DEV) console.info(`[calidad] ${nivel} · ${gpu || 'GPU desconocida'} · ${nucleos} núcleos`)
  return nivel
}

/** Tope de densidad de píxeles por nivel (1 = un píxel del lienzo por píxel CSS). */
export const DPR_MAX: Record<Nivel, number> = { alta: 1.5, media: 1, baja: 0.85 }

/** Elige un valor según el nivel. */
export const segun = <T,>(v: Record<Nivel, T>): T => v[nivelCalidad()]

/**
  Resolución dinámica: llama `cuadro(ahora)` en cada cuadro; cuando cambia la escala (0.5–1) llama `aplicar`.
  Baja rápido si los cuadros tardan (> 22 ms de media) y sube despacio si sobra (< 14 ms).
*/
export function crearGobernador(aplicar: (escala: number) => void, minimo = 0.5) {
  let escala = 1
  let antes = 0
  let suma = 0
  let cuenta = 0
  let ventana = 0
  return {
    get escala() {
      return escala
    },
    cuadro(ahora: number) {
      if (antes) {
        const dt = ahora - antes
        // pestañas en segundo plano, pausas del scroll: no cuentan
        if (dt < 250) {
          suma += dt
          cuenta++
          ventana += dt
        }
      }
      antes = ahora
      if (ventana < 1200 || cuenta < 20) return
      const media = suma / cuenta
      suma = cuenta = ventana = 0
      let nueva = escala
      if (media > 22) nueva = Math.max(minimo, escala * (media > 33 ? 0.8 : 0.9))
      else if (media < 14 && escala < 1) nueva = Math.min(1, escala * 1.07)
      if (Math.abs(nueva - escala) > 0.01) {
        escala = nueva
        aplicar(escala)
      }
    },
    /** Al volver a la sección: no contar la pausa. */
    reiniciar() {
      antes = 0
    },
  }
}
