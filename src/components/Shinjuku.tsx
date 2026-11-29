import { useEffect, useRef, useState } from 'react'
import { useEnPantalla, useMovimientoReducido } from '@/hooks/usePreferencias'
import type { EscenaShinjuku } from '@/lib/shinjukuEscena'

/*
  Epílogo I: el choque en Shinjuku en ruinas (splat de la escena de Blender, shinjukuEscena.ts). La sección mide
  varias pantallas y el escenario queda fijo: con el scroll la cámara se aleja de los puños hacia atrás y arriba por la
  avenida hasta ver la ciudad destruida. Arrastrar gira la mirada (en el celular, de lado: el dedo hacia arriba sigue
  siendo scroll) y vuelve sola al soltar. La versión anterior está en _retirado/Shinjuku_ciudad3js.tsx.
*/

const limitar = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x))
const suave = (a: number, b: number, x: number) => {
  const t = limitar((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}
const tramo = (p: number, a: number, b: number, c: number, d: number) => suave(a, b, p) * (1 - suave(c, d, p))

function mostrar(el: HTMLElement | null, opacidad: number, y = 0) {
  if (!el) return
  el.style.opacity = opacidad.toFixed(3)
  el.style.transform = `translate3d(0, ${y.toFixed(1)}px, 0)`
  el.style.visibility = opacidad < 0.005 ? 'hidden' : 'visible'
}

/** Cuánto se puede girar la mirada al arrastrar (radianes). */
const GIRO_MAX = { x: 0.6, y: 0.3 }

export function Shinjuku() {
  const raiz = useRef<HTMLElement>(null)
  const escenario = useRef<HTMLDivElement>(null)
  const lienzo = useRef<HTMLCanvasElement>(null)
  const texto = useRef<HTMLDivElement>(null)
  const frase = useRef<HTMLDivElement>(null)
  const velo = useRef<HTMLDivElement>(null)
  const negro = useRef<HTMLDivElement>(null)
  // giro de la mirada al arrastrar: el objetivo lo mueve el puntero, el actual lo sigue suave
  const giro = useRef({ x: 0, y: 0, objX: 0, objY: 0, arrastrando: false })

  const visible = useEnPantalla(raiz)
  const quieto = useMovimientoReducido()
  const [escena, setEscena] = useState<EscenaShinjuku | null>(null)
  const [progreso, setProgreso] = useState(0)
  const [fallo, setFallo] = useState(false)
  const montado = useRef(true)
  useEffect(
    () => () => {
      montado.current = false
    },
    [],
  )

  // el splat de Shinjuku (18–28 MB según el equipo) se descarga cuando la sección está a ~4 pantallas
  useEffect(() => {
    const seccion = raiz.current
    const canvas = lienzo.current
    if (!seccion || !canvas) return
    let empezado = false
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting || empezado) return
        empezado = true
        io.disconnect()
        import('@/lib/shinjukuEscena')
          .then((m) => m.crearEscenaShinjuku(canvas, (f) => montado.current && setProgreso(f)))
          .then((es) => (montado.current ? setEscena(es) : es.destruir()))
          .catch((err) => {
            console.error('Shinjuku:', err)
            setFallo(true)
          })
      },
      { rootMargin: '400% 0px' },
    )
    io.observe(seccion)
    return () => io.disconnect()
  }, [])

  useEffect(() => () => escena?.destruir(), [escena])

  // el lienzo sigue el tamaño de la pantalla; con movimiento reducido, un solo plano fijo a media avenida
  useEffect(() => {
    const canvas = lienzo.current
    if (!escena || !canvas) return
    const fijo = { a: 0.45, puntero: { x: 0, y: 0 }, t: 0 }
    const ro = new ResizeObserver(() => {
      escena.ajustar()
      if (quieto) escena.actualizar(fijo)
    })
    ro.observe(canvas)
    if (quieto) escena.actualizar(fijo)
    return () => ro.disconnect()
  }, [escena, quieto])

  // arrastrar para mirar alrededor
  useEffect(() => {
    const el = escenario.current
    if (!el || quieto) return
    const g = giro.current
    let x0 = 0, y0 = 0, gx0 = 0, gy0 = 0, id = -1
    const bajar = (e: PointerEvent) => {
      if (e.button !== 0) return
      id = e.pointerId
      x0 = e.clientX
      y0 = e.clientY
      gx0 = g.objX
      gy0 = g.objY
      g.arrastrando = true
      el.setPointerCapture(id)
      el.style.cursor = 'grabbing'
    }
    const mover = (e: PointerEvent) => {
      if (!g.arrastrando || e.pointerId !== id) return
      const escala = 2.2 / Math.max(window.innerWidth, 1)
      g.objX = limitar(gx0 + (e.clientX - x0) * escala, -GIRO_MAX.x, GIRO_MAX.x)
      // en el táctil solo de lado: el gesto vertical es del scroll
      if (e.pointerType !== 'touch') g.objY = limitar(gy0 + (e.clientY - y0) * escala, -GIRO_MAX.y, GIRO_MAX.y)
    }
    const soltar = (e: PointerEvent) => {
      if (e.pointerId !== id) return
      g.arrastrando = false
      id = -1
      el.style.cursor = ''
    }
    el.addEventListener('pointerdown', bajar)
    el.addEventListener('pointermove', mover)
    el.addEventListener('pointerup', soltar)
    el.addEventListener('pointercancel', soltar)
    return () => {
      el.removeEventListener('pointerdown', bajar)
      el.removeEventListener('pointermove', mover)
      el.removeEventListener('pointerup', soltar)
      el.removeEventListener('pointercancel', soltar)
    }
  }, [quieto])

  // el scroll aleja la cámara; el humo, las brasas y el cielo se mueven solos mientras la sección se ve
  useEffect(() => {
    const seccion = raiz.current
    if (!seccion || quieto || !visible) return
    const puntero = { x: 0, y: 0 }, objetivo = { x: 0, y: 0 }
    const g = giro.current
    const vista = { x: 0, y: 0 }
    const moverPuntero = (e: PointerEvent) => {
      objetivo.x = (e.clientX / window.innerWidth) * 2 - 1
      objetivo.y = -((e.clientY / window.innerHeight) * 2 - 1)
    }
    window.addEventListener('pointermove', moverPuntero, { passive: true })
    const medir = () => {
      const r = seccion.getBoundingClientRect()
      return limitar(-r.top / Math.max(1, r.height - window.innerHeight))
    }
    let pS = medir()
    let raf = 0
    let antes = performance.now()
    const tick = (ahora: number) => {
      const dt = Math.min(0.05, (ahora - antes) / 1000)
      antes = ahora
      pS += (medir() - pS) * (1 - Math.exp(-dt * 6))
      const p = pS
      puntero.x += (objetivo.x - puntero.x) * (1 - Math.exp(-dt * 3))
      puntero.y += (objetivo.y - puntero.y) * (1 - Math.exp(-dt * 3))
      // al soltar, la mirada vuelve sola al recorrido
      if (!g.arrastrando) {
        const k = 1 - Math.exp(-dt / 2.5)
        g.objX -= g.objX * k
        g.objY -= g.objY * k
      }
      const kg = 1 - Math.exp(-dt * 8)
      g.x += (g.objX - g.x) * kg
      g.y += (g.objY - g.y) * kg
      vista.x = g.x
      vista.y = g.y
      escena?.actualizar({ a: suave(0.03, 0.92, p), puntero, giro: vista, t: ahora / 1000 })
      mostrar(velo.current, 1 - suave(0, 0.05, p))
      mostrar(frase.current, tramo(p, 0.03, 0.09, 0.26, 0.34), 16 * (1 - suave(0.03, 0.09, p)))
      mostrar(texto.current, tramo(p, 0.58, 0.68, 0.93, 0.97), 24 * (1 - suave(0.58, 0.68, p)))
      mostrar(negro.current, suave(0.95, 1, p))
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('pointermove', moverPuntero)
    }
  }, [visible, quieto, escena])

  const fijo = quieto ? undefined : ({ opacity: 0, visibility: 'hidden' } as const)

  return (
    <section ref={raiz} id="shinjuku" aria-labelledby="shinjuku-titulo" className={quieto ? 'relative h-svh' : 'relative h-[360svh]'}>
      <div
        ref={escenario}
        className={`sticky top-0 h-svh overflow-hidden bg-black ${quieto ? '' : 'cursor-grab touch-pan-y select-none'}`}
      >
        <canvas
          ref={lienzo}
          role="img"
          aria-label="Gojo y Sukuna chocan los puños en medio de Shinjuku en ruinas; al alejarse se ve la ciudad destruida al atardecer"
          className="pointer-events-none absolute inset-0 size-full"
        />
        {/* viñeteo y un velo abajo para que el texto se lea */}
        <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_55%,rgb(0_0_0/0.55))]" />
        <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/70 via-black/25 to-transparent" />
        {!escena && !fallo && (
          <p className="etiqueta pointer-events-none absolute inset-0 grid place-items-center text-foreground/50" aria-live="polite">
            Cargando Shinjuku · {Math.round(progreso * 100)}%
          </p>
        )}
        {fallo && <p className="etiqueta absolute inset-0 grid place-items-center text-muted-foreground">No se pudo cargar la escena 3D</p>}

        {/* junto a los puños */}
        <div ref={frase} className="pointer-events-none absolute inset-x-0 top-[12%] px-5 text-center" style={fijo}>
          <p lang="ja" className="etiqueta mb-4 font-kanji tracking-[0.5em] text-foreground/70">
            最強
          </p>
          <p className="font-display text-[clamp(2.4rem,6vw,5.5rem)] leading-[0.95] tracking-[-0.02em] italic [text-shadow:0_2px_30px_rgb(0_0_0/0.7)]">
            El más fuerte de la historia contra el más fuerte de hoy.
          </p>
        </div>

        {/* al ver la ciudad */}
        <div
          ref={texto}
          className="pointer-events-none absolute bottom-0 left-0 max-w-md px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:px-8 sm:pb-12"
          style={fijo}
        >
          <p className="etiqueta mb-6 flex items-center gap-3 text-foreground/70">
            <span className="text-foreground">01</span>
            <span aria-hidden className="h-px w-10 bg-foreground/30" />
            Shinjuku · <span lang="ja" className="font-kanji tracking-[0.3em]">新宿</span>
          </p>
          <h2 id="shinjuku-titulo" className="font-display text-[clamp(2.8rem,6vw,5.5rem)] leading-[0.92] tracking-[-0.02em]">
            Lo que quedó
            <br />
            <em className="italic">de la ciudad</em>
          </h2>
          <p className="mt-5 max-w-sm text-base leading-relaxed text-pretty text-foreground/75">
            Los dos más fuertes, puño contra puño, en medio de un Shinjuku que ya no existe.
          </p>
        </div>

        <div ref={velo} aria-hidden className={`pointer-events-none absolute inset-0 bg-background ${quieto ? 'hidden' : ''}`} />
        <div ref={negro} aria-hidden className="pointer-events-none absolute inset-0 bg-background" style={{ opacity: 0, visibility: 'hidden' }} />
      </div>
    </section>
  )
}
