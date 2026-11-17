import { useEffect, useRef, useState } from 'react'
import { useEnPantalla, useMovimientoReducido } from '@/hooks/usePreferencias'
import type { EscenaVacio, EstadoVacio } from '@/lib/vacioEscena'

/*
  Interludio: 無量空処, el dominio de Gojo en 3D en vivo (ver lib/vacioEscena.ts).
  Con el scroll: Gojo en el negro → la energía se junta en su pecho → la barrera del dominio se expande y te
  alcanza → la cámara retrocede y aparece el agujero negro detrás de él → la información infinita cae en espiral
  → la cámara pasa junto a Gojo y cae al centro. El negro final da paso a la sección siguiente.
*/

const limitar = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x))
const suave = (a: number, b: number, x: number) => {
  const t = limitar((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}
const tramo = (p: number, a: number, b: number, c: number, d: number) => suave(a, b, p) * (1 - suave(c, d, p))

function linea(p: number): Omit<EstadoVacio, 't' | 'puntero'> {
  return {
    aparece: suave(0.0, 0.08, p),
    semilla: suave(0.05, 0.13, p) * (1 - suave(0.19, 0.24, p)),
    dominio: suave(0.11, 0.31, p),
    camara: limitar(p / 0.8),
    info: suave(0.5, 0.6, p) * (1 - suave(0.93, 0.99, p)),
    caida: suave(0.8, 0.985, p),
  }
}

const SUPER = '⁰¹²³⁴⁵⁶⁷⁸⁹'
const potencia = (e: number) => `10${String(e).split('').map((c) => SUPER[Number(c)]).join('')}`

function mostrar(el: HTMLElement | null, opacidad: number, y = 0, escala = 1) {
  if (!el) return
  el.style.opacity = opacidad.toFixed(3)
  el.style.transform = `translate3d(0, ${y.toFixed(1)}px, 0) scale(${escala.toFixed(4)})`
  el.style.visibility = opacidad < 0.005 ? 'hidden' : 'visible'
}

export function Infinito() {
  const raiz = useRef<HTMLElement>(null)
  const lienzo = useRef<HTMLCanvasElement>(null)
  const intro = useRef<HTMLDivElement>(null)
  const tDominio = useRef<HTMLDivElement>(null)
  const tVacio = useRef<HTMLDivElement>(null)
  const tInfo = useRef<HTMLDivElement>(null)
  const final = useRef<HTMLDivElement>(null)
  const kanji = useRef<HTMLParagraphElement>(null)
  const cifra = useRef<HTMLSpanElement>(null)
  const destello = useRef<HTMLDivElement>(null)
  const velo = useRef<HTMLDivElement>(null)
  const salida = useRef<HTMLDivElement>(null)
  const degradado = useRef<HTMLDivElement>(null)

  const cerca = useEnPantalla(raiz, '120% 0px')
  const visible = useEnPantalla(raiz)
  const quieto = useMovimientoReducido()
  const [escena, setEscena] = useState<EscenaVacio | null>(null)
  const [fallo, setFallo] = useState(false)
  const cargando = useRef(false)
  const montado = useRef(true)

  useEffect(
    () => () => {
      montado.current = false
    },
    [],
  )

  // carga perezosa: three.js + Gojo, cuando la sección se acerca
  useEffect(() => {
    const canvas = lienzo.current
    if (!cerca || cargando.current || !canvas) return
    cargando.current = true
    import('@/lib/vacioEscena')
      .then((m) => m.crearEscenaVacio(canvas))
      .then((e) => (montado.current ? setEscena(e) : e.destruir()))
      .catch((err) => {
        console.error('Vacío:', err)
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

    if (quieto) {
      escena.actualizar({ ...linea(0.55), t: 1, puntero: { x: 0, y: 0 } })
      return () => ro.disconnect()
    }
    if (!visible) return () => ro.disconnect()

    let exponente = -1
    const textos = (p: number, flash: number) => {
      mostrar(velo.current, 1 - suave(0.0, 0.05, p))
      mostrar(intro.current, tramo(p, 0.01, 0.06, 0.1, 0.14), -30 * suave(0.08, 0.14, p))
      mostrar(tDominio.current, tramo(p, 0.14, 0.18, 0.27, 0.31), 0, 0.96 + 0.08 * suave(0.14, 0.31, p))
      mostrar(tVacio.current, tramo(p, 0.36, 0.42, 0.5, 0.55), 20 * (1 - suave(0.36, 0.42, p)))
      mostrar(tInfo.current, tramo(p, 0.57, 0.62, 0.76, 0.8), 20 * (1 - suave(0.57, 0.62, p)))
      mostrar(final.current, tramo(p, 0.9, 0.94, 0.975, 0.995), 0, 0.94 + 0.1 * suave(0.9, 0.995, p))
      mostrar(kanji.current, tramo(p, 0.32, 0.4, 0.74, 0.8) * 0.8)
      mostrar(degradado.current, 1 - suave(0.8, 0.86, p))
      mostrar(destello.current, Math.min(1, flash * 1.1))
      mostrar(salida.current, suave(0.975, 1, p))
      // información recibida: crece sin límite mientras dura la corriente
      const e = Math.round(6 + 34 * suave(0.57, 0.8, p))
      if (e !== exponente && cifra.current) {
        exponente = e
        cifra.current.textContent = potencia(e)
      }
    }

    const puntero = { x: 0, y: 0 }, objetivo = { x: 0, y: 0 }
    const mover = (ev: PointerEvent) => {
      objetivo.x = (ev.clientX / window.innerWidth) * 2 - 1
      objetivo.y = -((ev.clientY / window.innerHeight) * 2 - 1)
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
      pS += (medir() - pS) * (1 - Math.exp(-dt * 5))
      puntero.x += (objetivo.x - puntero.x) * (1 - Math.exp(-dt * 3))
      puntero.y += (objetivo.y - puntero.y) * (1 - Math.exp(-dt * 3))
      const flash = escena.actualizar({ ...linea(pS), t: ahora / 1000, puntero })
      textos(pS, flash)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('pointermove', mover)
      ro.disconnect()
    }
  }, [escena, visible, quieto])

  const oculto = quieto ? undefined : ({ opacity: 0, visibility: 'hidden' } as const)
  const capa = quieto ? '' : '[grid-area:1/1] self-end'

  return (
    <section ref={raiz} id="infinito" aria-labelledby="infinito-titulo" className={quieto ? 'relative h-svh' : 'relative h-[480svh]'}>
      <div className="sticky top-0 h-svh overflow-hidden bg-black">
        <canvas ref={lienzo} aria-hidden className="absolute inset-0 size-full" />
        {fallo && <p className="etiqueta absolute inset-0 grid place-items-center text-muted-foreground">No se pudo cargar la escena 3D</p>}
        <div ref={degradado} aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-black/75 to-transparent" />

        <p
          ref={kanji}
          aria-hidden
          lang="ja"
          className="kanji-vertical pointer-events-none absolute top-1/2 right-8 hidden -translate-y-1/2 text-7xl leading-none font-extrabold tracking-[0.3em] text-gojo/30 select-none lg:block"
          style={oculto}
        >
          無量空処
        </p>

        {/* 領域展開: cuando la barrera se expande */}
        <div ref={tDominio} aria-hidden className={`pointer-events-none absolute inset-0 grid place-items-center text-center ${quieto ? 'hidden' : ''}`} style={oculto}>
          <div>
            <p lang="ja" className="font-kanji text-[clamp(3rem,10vw,8rem)] leading-none font-extrabold tracking-[0.12em] text-foreground [text-shadow:0_0_40px_oklch(0.75_0.14_243/0.7)]">
              領域展開
            </p>
            <p className="etiqueta mt-5 text-gojo">Expansión de dominio</p>
          </div>
        </div>

        {/* al final, dentro del negro */}
        <div ref={final} className={`pointer-events-none absolute inset-0 grid place-items-center px-6 text-center ${quieto ? 'hidden' : ''}`} style={oculto}>
          <div>
            <p lang="ja" className="font-kanji text-5xl font-extrabold tracking-[0.3em] text-foreground sm:text-7xl">
              無量空処
            </p>
            <p className="etiqueta mt-6 text-gojo">Vacío ilimitado</p>
            <p className="mt-3 font-display text-xl text-foreground/75 italic sm:text-2xl">Todo llega a la vez. Nada se mueve.</p>
          </div>
        </div>

        <div className={`absolute inset-x-0 bottom-0 px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:px-8 sm:pb-12 ${quieto ? '' : 'grid'}`}>
          <div ref={intro} className={`max-w-xl ${quieto ? 'hidden' : capa}`} style={oculto}>
            <p className="etiqueta mb-6 flex items-center gap-3 text-gojo">
              <span aria-hidden className="h-px w-10 bg-gojo/50" />
              Interludio · <span className="font-kanji tracking-[0.3em]">無限</span>
            </p>
            <p className="font-display text-[clamp(3rem,7vw,6.5rem)] leading-[0.9] tracking-[-0.02em]">
              Gojo <em className="italic">abre</em>
              <br />
              su dominio
            </p>
          </div>

          <div ref={tVacio} className={`max-w-xl ${capa}`} style={oculto}>
            <p className="etiqueta mb-6 flex items-center gap-3 text-gojo">
              <span aria-hidden className="h-px w-10 bg-gojo/50" />
              <span lang="ja" className="font-kanji tracking-[0.3em]">無量空処</span>
            </p>
            <h2 id="infinito-titulo" className="font-display text-[clamp(3.2rem,7.5vw,7rem)] leading-[0.9] tracking-[-0.02em]">
              El Vacío <em className="text-gojo italic">Infinito</em>
            </h2>
            <p className="mt-5 max-w-md text-base leading-relaxed text-pretty text-foreground/75">
              Un espacio sin fondo. Adentro, el Infinito ya no se interpone entre Gojo y los demás: te alcanza a ti.
            </p>
          </div>

          <div ref={tInfo} className={`max-w-xl ${quieto ? 'hidden' : capa}`} style={oculto}>
            <p className="etiqueta mb-4 flex items-center gap-3 text-foreground/70">
              <span aria-hidden className="h-px w-10 bg-foreground/30" />
              Información recibida
            </p>
            <p className="font-display text-[clamp(3.4rem,8vw,7.5rem)] leading-none tracking-[-0.02em]">
              <span ref={cifra}>10⁶</span>
            </p>
            <p className="mt-4 max-w-md text-base leading-relaxed text-pretty text-foreground/75">
              Ver, oír, sentir, saber: todo, sin fin, en el mismo instante. El cuerpo no alcanza a responder.
            </p>
          </div>
        </div>

        <div
          ref={destello}
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_center,#fff_0%,oklch(0.85_0.09_243)_40%,oklch(0.45_0.15_255/0.6)_100%)]"
          style={{ opacity: 0, visibility: 'hidden' }}
        />
        {/* entra desde el color de la página y sale hacia él */}
        <div ref={velo} aria-hidden className={`pointer-events-none absolute inset-0 bg-background ${quieto ? 'hidden' : ''}`} />
        <div ref={salida} aria-hidden className="pointer-events-none absolute inset-0 bg-background" style={{ opacity: 0, visibility: 'hidden' }} />
      </div>
    </section>
  )
}
