import { useEffect, useRef, useState } from 'react'
import { useEnPantalla, useMovimientoReducido } from '@/hooks/usePreferencias'
import type { EscenaShinjuku } from '@/lib/shinjukuEscena'

/*
  Epílogo I: el choque en Shinjuku en ruinas. La sección mide varias pantallas y el escenario queda fijo: con el scroll
  la cámara se acerca desde el plano abierto (al ras del piso, mirando hacia arriba) hasta los puños.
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

export function Shinjuku() {
  const raiz = useRef<HTMLElement>(null)
  const lienzo = useRef<HTMLCanvasElement>(null)
  const texto = useRef<HTMLDivElement>(null)
  const frase = useRef<HTMLDivElement>(null)
  const velo = useRef<HTMLDivElement>(null)
  const negro = useRef<HTMLDivElement>(null)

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

  // el splat del choque (9 MB) se descarga cuando la sección está a ~3 pantallas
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
      { rootMargin: '300% 0px' },
    )
    io.observe(seccion)
    return () => io.disconnect()
  }, [])

  useEffect(() => () => escena?.destruir(), [escena])

  // el lienzo sigue el tamaño de la pantalla; con movimiento reducido, un solo plano fijo
  useEffect(() => {
    const canvas = lienzo.current
    if (!escena || !canvas) return
    const fijo = { a: 0.55, puntero: { x: 0, y: 0 } }
    const ro = new ResizeObserver(() => {
      escena.ajustar()
      if (quieto) escena.actualizar(fijo)
    })
    ro.observe(canvas)
    if (quieto) escena.actualizar(fijo)
    return () => ro.disconnect()
  }, [escena, quieto])

  // el scroll acerca la cámara
  useEffect(() => {
    const seccion = raiz.current
    if (!seccion || quieto || !visible) return
    const puntero = { x: 0, y: 0 }, objetivo = { x: 0, y: 0 }
    const mover = (e: PointerEvent) => {
      objetivo.x = (e.clientX / window.innerWidth) * 2 - 1
      objetivo.y = -((e.clientY / window.innerHeight) * 2 - 1)
    }
    window.addEventListener('pointermove', mover, { passive: true })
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
      escena?.actualizar({ a: suave(0.04, 0.9, p), puntero })
      mostrar(velo.current, 1 - suave(0, 0.06, p))
      mostrar(texto.current, tramo(p, 0.04, 0.12, 0.5, 0.6), 24 * (1 - suave(0.04, 0.12, p)))
      mostrar(frase.current, tramo(p, 0.66, 0.74, 0.9, 0.95), 16 * (1 - suave(0.66, 0.74, p)))
      mostrar(negro.current, suave(0.94, 1, p))
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('pointermove', mover)
    }
  }, [visible, quieto, escena])

  const fijo = quieto ? undefined : ({ opacity: 0, visibility: 'hidden' } as const)

  return (
    <section ref={raiz} id="shinjuku" aria-labelledby="shinjuku-titulo" className={quieto ? 'relative h-svh' : 'relative h-[360svh]'}>
      <div className="sticky top-0 h-svh overflow-hidden bg-black">
        <canvas
          ref={lienzo}
          role="img"
          aria-label="Gojo y Sukuna chocan los puños en medio de Shinjuku en ruinas"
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

        <div ref={texto} className="absolute bottom-0 left-0 max-w-md px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:px-8 sm:pb-12" style={fijo}>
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

        {/* al llegar a los puños */}
        <div ref={frase} className="pointer-events-none absolute inset-x-0 top-[12%] px-5 text-center" style={fijo}>
          <p lang="ja" className="etiqueta mb-4 font-kanji tracking-[0.5em] text-foreground/70">
            最強
          </p>
          <p className="font-display text-[clamp(2.4rem,6vw,5.5rem)] leading-[0.95] tracking-[-0.02em] italic [text-shadow:0_2px_30px_rgb(0_0_0/0.7)]">
            El más fuerte de la historia contra el más fuerte de hoy.
          </p>
        </div>

        <div ref={velo} aria-hidden className={`pointer-events-none absolute inset-0 bg-background ${quieto ? 'hidden' : ''}`} />
        <div ref={negro} aria-hidden className="pointer-events-none absolute inset-0 bg-background" style={{ opacity: 0, visibility: 'hidden' }} />
      </div>
    </section>
  )
}
