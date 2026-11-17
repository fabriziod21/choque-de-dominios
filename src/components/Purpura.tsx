import { useEffect, useRef, useState, type RefObject } from 'react'
import { useEnPantalla, useMovimientoReducido } from '@/hooks/usePreferencias'
import type { EscenaPurpura } from '@/lib/purpuraEscena'

/*
  Interludio II: Gojo en 3D en vivo. Con el scroll se enciende el Azul en su mano, luego el Rojo,
  giran hasta chocar y nace el Púrpura, que crece y sale disparado hacia la cámara.
  La escena (three.js + los GLB) se carga aparte cuando la sección se acerca.
*/

const limitar = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x))
const suave = (a: number, b: number, x: number) => {
  const t = limitar((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}

/** Línea de tiempo de la sección según el progreso del scroll (0..1). */
function linea(p: number) {
  return {
    aparece: suave(0.0, 0.1, p),
    azul: suave(0.1, 0.19, p),
    rojo: suave(0.28, 0.37, p),
    fusion: suave(0.48, 0.64, p),
    purpura: suave(0.58, 0.68, p),
    crecer: suave(0.7, 0.88, p),
    disparo: suave(0.88, 0.97, p),
    camara: limitar(p / 0.88),
    flash: suave(0.93, 0.962, p) * (1 - suave(0.962, 0.995, p)),
    negro: suave(0.955, 1, p),
  }
}

function mostrar(el: HTMLElement | null, opacidad: number, y = 0) {
  if (!el) return
  el.style.opacity = opacidad.toFixed(3)
  el.style.transform = `translate3d(0, ${y.toFixed(1)}px, 0)`
  el.style.visibility = opacidad < 0.005 ? 'hidden' : 'visible'
}

/** opacidad de un texto que entra en [a, b] y sale en [c, d] */
const tramo = (p: number, a: number, b: number, c: number, d: number) => suave(a, b, p) * (1 - suave(c, d, p))

export function Purpura() {
  const raiz = useRef<HTMLElement>(null)
  const lienzo = useRef<HTMLCanvasElement>(null)
  const intro = useRef<HTMLDivElement>(null)
  const tAzul = useRef<HTMLDivElement>(null)
  const tRojo = useRef<HTMLDivElement>(null)
  const tPurpura = useRef<HTMLDivElement>(null)
  const kAzul = useRef<HTMLParagraphElement>(null)
  const kRojo = useRef<HTMLParagraphElement>(null)
  const kPurpura = useRef<HTMLParagraphElement>(null)
  const flash = useRef<HTMLDivElement>(null)
  const negro = useRef<HTMLDivElement>(null)
  const degradado = useRef<HTMLDivElement>(null)
  const velo = useRef<HTMLDivElement>(null)

  const cerca = useEnPantalla(raiz, '120% 0px')
  const visible = useEnPantalla(raiz)
  const quieto = useMovimientoReducido()
  const [escena, setEscena] = useState<EscenaPurpura | null>(null)
  const [fallo, setFallo] = useState(false)
  const cargando = useRef(false)
  const montado = useRef(true)

  useEffect(
    () => () => {
      montado.current = false
    },
    [],
  )

  // carga perezosa de three.js + modelos
  useEffect(() => {
    const canvas = lienzo.current
    if (!cerca || cargando.current || !canvas) return
    cargando.current = true
    import('@/lib/purpuraEscena')
      .then((m) => m.crearEscenaPurpura(canvas))
      .then((e) => (montado.current ? setEscena(e) : e.destruir()))
      .catch((err) => {
        console.error('Púrpura:', err)
        setFallo(true)
      })
  }, [cerca])

  useEffect(() => () => escena?.destruir(), [escena])

  useEffect(() => {
    const seccion = raiz.current
    const canvas = lienzo.current
    if (!escena || !seccion || !canvas) return
    const ro = new ResizeObserver(() => escena.ajustar())
    ro.observe(canvas)

    const textos = (p: number) => {
      mostrar(velo.current, 1 - suave(0.0, 0.06, p))
      mostrar(intro.current, tramo(p, 0.0, 0.06, 0.1, 0.15), -30 * suave(0.08, 0.15, p))
      mostrar(tAzul.current, tramo(p, 0.15, 0.21, 0.3, 0.35), 20 * (1 - suave(0.15, 0.21, p)))
      mostrar(tRojo.current, tramo(p, 0.34, 0.4, 0.5, 0.55), 20 * (1 - suave(0.34, 0.4, p)))
      mostrar(tPurpura.current, tramo(p, 0.64, 0.7, 0.86, 0.9), 20 * (1 - suave(0.64, 0.7, p)))
      mostrar(kAzul.current, tramo(p, 0.12, 0.2, 0.33, 0.4) * 0.9)
      mostrar(kRojo.current, tramo(p, 0.32, 0.4, 0.52, 0.58) * 0.9)
      mostrar(kPurpura.current, tramo(p, 0.6, 0.7, 0.88, 0.93) * 0.95)
      const l = linea(p)
      // el degradado que ayuda a leer los textos se retira cuando el púrpura llena la pantalla
      mostrar(degradado.current, 1 - suave(0.86, 0.92, p))
      mostrar(flash.current, l.flash)
      mostrar(negro.current, l.negro)
    }

    if (quieto) {
      escena.actualizar({ ...linea(0.8), t: 1, puntero: { x: 0, y: 0 } })
      return () => ro.disconnect()
    }
    if (!visible) return () => ro.disconnect()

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
      puntero.x += (objetivo.x - puntero.x) * (1 - Math.exp(-dt * 3))
      puntero.y += (objetivo.y - puntero.y) * (1 - Math.exp(-dt * 3))
      escena.actualizar({ ...linea(pS), t: ahora / 1000, puntero })
      textos(pS)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('pointermove', mover)
      ro.disconnect()
    }
  }, [escena, visible, quieto])

  const fijo = quieto ? undefined : ({ opacity: 0, visibility: 'hidden' } as const)
  const capa = quieto ? '' : '[grid-area:1/1] self-end'

  return (
    <section ref={raiz} id="purpura" aria-labelledby="purpura-titulo" className={quieto ? 'relative h-svh' : 'relative h-[420svh]'}>
      <div className="sticky top-0 h-svh overflow-hidden bg-black">
        <canvas ref={lienzo} aria-hidden className="absolute inset-0 size-full" />
        {fallo && <p className="etiqueta absolute inset-0 grid place-items-center text-muted-foreground">No se pudo cargar la escena 3D</p>}
        <div ref={degradado} aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-black/80 to-transparent" />
        {/* velo del color de la página: la sección entra igual a como terminó el Infinito y se disuelve al negro de la escena */}
        <div ref={velo} aria-hidden className={`pointer-events-none absolute inset-0 bg-background ${quieto ? 'hidden' : ''}`} />

        {/* kanji gigante de cada técnica */}
        <Kanji refEl={kAzul} estilo={fijo} color="var(--gojo)" brillo="oklch(0.6 0.2 250 / 0.55)" oculto={quieto}>
          蒼
        </Kanji>
        <Kanji refEl={kRojo} estilo={fijo} color="var(--sukuna)" brillo="oklch(0.6 0.24 25 / 0.55)" oculto={quieto}>
          赫
        </Kanji>
        <Kanji refEl={kPurpura} estilo={quieto ? undefined : fijo} color="oklch(0.72 0.2 305)" brillo="oklch(0.6 0.26 305 / 0.6)">
          茈
        </Kanji>

        <div className={`absolute inset-x-0 bottom-0 px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:px-8 sm:pb-12 ${quieto ? '' : 'grid'}`}>
          <div ref={intro} className={`max-w-xl ${quieto ? 'hidden' : capa}`} style={fijo}>
            <p className="etiqueta mb-6 flex items-center gap-3 text-foreground/70">
              <span aria-hidden className="h-px w-10 bg-foreground/30" />
              Interludio II · <span className="font-kanji tracking-[0.3em]">虚式</span>
            </p>
            <h2 id="purpura-titulo" className="font-display text-[clamp(3.2rem,7.5vw,7rem)] leading-[0.9] tracking-[-0.02em]">
              Azul, rojo
              <br />y <em className="italic">púrpura</em>
            </h2>
          </div>

          <Tecnica refEl={tAzul} estilo={fijo} clase={quieto ? 'hidden' : capa} kanji="術式順転" nombre="Azul" color="text-gojo" acento="bg-gojo/60">
            Atrae. Una fuerza que arrastra todo lo que está cerca hacia un solo punto.
          </Tecnica>
          <Tecnica refEl={tRojo} estilo={fijo} clase={quieto ? 'hidden' : capa} kanji="術式反転" nombre="Rojo" color="text-sukuna" acento="bg-sukuna/60">
            Repele. La misma energía invertida, que empuja todo lejos.
          </Tecnica>
          <Tecnica refEl={tPurpura} estilo={fijo} clase={capa} kanji="虚式" nombre="Púrpura" color="text-[oklch(0.75_0.2_305)]" acento="bg-[oklch(0.72_0.2_305/0.6)]">
            Cuando el azul y el rojo chocan nace una masa imaginaria. Lo que toca, deja de existir.
          </Tecnica>
        </div>

        <div
          ref={flash}
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_center,#fff_0%,oklch(0.85_0.12_305)_35%,oklch(0.45_0.25_300)_100%)]"
          style={{ opacity: 0, visibility: 'hidden' }}
        />
        <div ref={negro} aria-hidden className="pointer-events-none absolute inset-0 bg-background" style={{ opacity: 0, visibility: 'hidden' }} />
      </div>
    </section>
  )
}

function Kanji({
  refEl,
  estilo,
  color,
  brillo,
  oculto,
  children,
}: {
  refEl: RefObject<HTMLParagraphElement | null>
  estilo?: { opacity: number; visibility: 'hidden' }
  color: string
  brillo: string
  oculto?: boolean
  children: string
}) {
  return (
    <p
      ref={refEl}
      aria-hidden
      lang="ja"
      className={`pointer-events-none absolute top-[10%] right-4 font-kanji text-[26vw] leading-none font-extrabold select-none sm:top-1/2 sm:right-[5vw] sm:-translate-y-1/2 sm:text-[min(34vh,22vw)] ${oculto ? 'hidden' : ''}`}
      style={{ ...estilo, color, textShadow: `0 0 60px ${brillo}, 0 0 18px ${brillo}` }}
    >
      {children}
    </p>
  )
}

function Tecnica({
  refEl,
  estilo,
  clase,
  kanji,
  nombre,
  color,
  acento,
  children,
}: {
  refEl: RefObject<HTMLDivElement | null>
  estilo?: { opacity: number; visibility: 'hidden' }
  clase: string
  kanji: string
  nombre: string
  color: string
  acento: string
  children: string
}) {
  return (
    <div ref={refEl} className={`max-w-xl ${clase}`} style={estilo}>
      <p className={`etiqueta mb-5 flex items-center gap-3 ${color}`}>
        <span aria-hidden className={`h-px w-10 ${acento}`} />
        <span lang="ja" className="font-kanji tracking-[0.3em]">
          {kanji}
        </span>
      </p>
      <h3 className={`font-display text-[clamp(3rem,6.5vw,6rem)] leading-[0.9] tracking-[-0.02em] italic ${color}`}>{nombre}</h3>
      <p className="mt-5 max-w-md text-base leading-relaxed text-pretty text-foreground/75">{children}</p>
    </div>
  )
}
