import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { VinetaGolpe } from '@/components/VinetasManga'
import { useEnPantalla, useMovimientoReducido } from '@/hooks/usePreferencias'
import type { EscenaDos } from '@/lib/dosContraUnoEscena'

/*
  Interludio III: Sukuna entre Agito y Mahoraga contra Gojo (tres contra uno), la viñeta del manga en 3D en vivo.
  Con el scroll, la cámara (Gojo) baja desde lo alto; cada personaje se enciende con su contraluz y,
  al llegar al encuadre de la viñeta, la escena se entinta y cae la viñeta original («Somos 3 contra 1»); cuando se
  levanta, caen los cortes. La escena es un splat (~24 MB, antes eran los GLB de Tripo, ~126 MB); igual se empieza
  a descargar con varias pantallas de anticipación.
*/

/** La viñeta del manga, en el progreso de la sección (la cámara se queda en el encuadre mientras está). */
const MANGA = { tinta: [0.655, 0.685, 0.79, 0.825], entra: [0.685, 0.715], sale: [0.775, 0.8] } as const

const limitar = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x))
const suave = (a: number, b: number, x: number) => {
  const t = limitar((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}
const tramo = (p: number, a: number, b: number, c: number, d: number) => suave(a, b, p) * (1 - suave(c, d, p))

function linea(p: number) {
  return {
    aparece: suave(0.03, 0.16, p),
    sukuna: suave(0.12, 0.22, p),
    agito: suave(0.3, 0.4, p),
    mahoraga: suave(0.47, 0.57, p),
    // 0..2/3 hasta el encuadre de la viñeta (p 0.64), se queda mientras está la viñeta del manga y después se acerca
    camara: suave(0.0, 0.64, p) * (2 / 3) + suave(MANGA.sale[1], 0.98, p) * (1 / 3),
    cortes: p > MANGA.sale[1] && p < 0.97,
    // los resplandores se apagan mientras la escena está entintada (el filtro de tinta no los alcanza)
    brillo: 1 - tramo(p, ...MANGA.tinta),
  }
}

/** Resplandor (como el bloom): degradado radial que se suma a la escena con mix-blend screen. */
const BRILLO = 'pointer-events-none absolute top-0 left-0 size-[100px] rounded-full opacity-0 mix-blend-screen will-change-transform'

function mostrar(el: HTMLElement | null, opacidad: number, y = 0) {
  if (!el) return
  el.style.opacity = opacidad.toFixed(3)
  el.style.transform = `translate3d(0, ${y.toFixed(1)}px, 0)`
  el.style.visibility = opacidad < 0.005 ? 'hidden' : 'visible'
}

export function DosContraUno() {
  const raiz = useRef<HTMLElement>(null)
  const lienzo = useRef<HTMLCanvasElement>(null)
  const intro = useRef<HTMLDivElement>(null)
  const tSukuna = useRef<HTMLDivElement>(null)
  const tAgito = useRef<HTMLDivElement>(null)
  const tMahoraga = useRef<HTMLDivElement>(null)
  const frase = useRef<HTMLDivElement>(null)
  const velo = useRef<HTMLDivElement>(null)
  const negro = useRef<HTMLDivElement>(null)
  const degradado = useRef<HTMLDivElement>(null)
  const bSukuna = useRef<HTMLDivElement>(null)
  const bAgito = useRef<HTMLDivElement>(null)
  const bMahoraga = useRef<HTMLDivElement>(null)

  const visible = useEnPantalla(raiz)
  const quieto = useMovimientoReducido()
  // el progreso suavizado, para la viñeta del manga
  const pActual = useRef(0)
  const leerP = useCallback(() => pActual.current, [])
  const [escena, setEscena] = useState<EscenaDos | null>(null)
  const [progreso, setProgreso] = useState(0)
  const [fallo, setFallo] = useState(false)
  const montado = useRef(true)

  useEffect(
    () => () => {
      montado.current = false
    },
    [],
  )

  // descarga: empieza cuando la sección está a ~4 pantallas (mientras se recorre el Púrpura)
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
        import('@/lib/dosContraUnoEscena')
          .then((m) =>
            m.crearEscenaDos(canvas, (f) => montado.current && setProgreso(f), {
              sukuna: bSukuna.current,
              agito: bAgito.current,
              mahoraga: bMahoraga.current,
            }),
          )
          .then((es) => (montado.current ? setEscena(es) : es.destruir()))
          .catch((err) => {
            console.error('Dos contra uno:', err)
            setFallo(true)
          })
      },
      { rootMargin: '400% 0px' },
    )
    io.observe(seccion)
    return () => io.disconnect()
  }, [])

  useEffect(() => () => escena?.destruir(), [escena])

  useEffect(() => {
    const seccion = raiz.current
    const canvas = lienzo.current
    if (!escena || !seccion || !canvas) return
    const ro = new ResizeObserver(() => escena.ajustar())
    ro.observe(canvas)

    if (quieto) {
      escena.actualizar({ ...linea(0.66), cortes: false, t: 1, puntero: { x: 0, y: 0 } })
      return () => ro.disconnect()
    }
    if (!visible) return () => ro.disconnect()

    const textos = (p: number) => {
      mostrar(velo.current, 1 - suave(0.0, 0.07, p))
      mostrar(intro.current, tramo(p, 0.02, 0.08, 0.12, 0.17), -30 * suave(0.1, 0.17, p))
      mostrar(tSukuna.current, tramo(p, 0.17, 0.23, 0.3, 0.34), 20 * (1 - suave(0.17, 0.23, p)))
      mostrar(tAgito.current, tramo(p, 0.35, 0.41, 0.47, 0.51), 20 * (1 - suave(0.35, 0.41, p)))
      mostrar(tMahoraga.current, tramo(p, 0.52, 0.58, 0.64, 0.68), 20 * (1 - suave(0.52, 0.58, p)))
      mostrar(frase.current, tramo(p, 0.81, 0.86, 0.92, 0.95), 16 * (1 - suave(0.81, 0.86, p)))
      mostrar(degradado.current, 1 - suave(0.66, 0.72, p) * 0.6)
      mostrar(negro.current, suave(0.95, 1, p))
    }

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
      pActual.current = pS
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
  const capa = quieto ? 'hidden' : '[grid-area:1/1] self-end'

  return (
    <section ref={raiz} id="dos-contra-uno" aria-labelledby="dos-titulo" className={quieto ? 'relative h-svh' : 'relative h-[400svh]'}>
      <div className="sticky top-0 h-svh overflow-hidden bg-black">
        <canvas ref={lienzo} aria-hidden className="absolute inset-0 size-full" />
        <div ref={bSukuna} aria-hidden className={BRILLO} style={{ background: 'radial-gradient(closest-side, rgb(255 46 24 / 0.5), rgb(255 22 10 / 0.22) 42%, transparent)' }} />
        <div ref={bAgito} aria-hidden className={BRILLO} style={{ background: 'radial-gradient(closest-side, rgb(130 170 255 / 0.32), rgb(90 130 255 / 0.12) 45%, transparent)' }} />
        <div ref={bMahoraga} aria-hidden className={BRILLO} style={{ background: 'radial-gradient(closest-side, rgb(255 214 160 / 0.5), rgb(255 180 110 / 0.18) 45%, transparent)' }} />
        {!escena && !fallo && (
          <p className="etiqueta absolute inset-0 grid place-items-center text-foreground/50" aria-live="polite">
            Invocando · {Math.round(progreso * 100)}%
          </p>
        )}
        {fallo && <p className="etiqueta absolute inset-0 grid place-items-center text-muted-foreground">No se pudo cargar la escena 3D</p>}
        <div ref={degradado} aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/85 via-black/40 to-transparent" />
        {/* entra igual a como terminó el Púrpura (color de la página) y sale igual hacia el manifiesto */}
        <div ref={velo} aria-hidden className={`pointer-events-none absolute inset-0 bg-background ${quieto ? 'hidden' : ''}`} />

        <div className={`absolute inset-x-0 bottom-0 px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:px-8 sm:pb-12 ${quieto ? '' : 'grid'}`}>
          <div ref={intro} className={`max-w-xl ${capa}`} style={fijo}>
            <p className="etiqueta mb-6 flex items-center gap-3 text-foreground/70">
              <span aria-hidden className="h-px w-10 bg-foreground/30" />
              Interludio III · <span className="font-kanji tracking-[0.3em]">十種影法術</span>
            </p>
            <h2 id="dos-titulo" className="font-display text-[clamp(3.2rem,7.5vw,7rem)] leading-[0.9] tracking-[-0.02em]">
              Las diez
              <br />
              <em className="italic">sombras</em>
            </h2>
          </div>

          <Personaje refEl={tSukuna} estilo={fijo} clase={capa} kanji="両面宿儺" nombre="Sukuna" color="text-sukuna" acento="bg-sukuna/60">
            En el cuerpo de Megumi, el Rey de las Maldiciones usa la técnica que le robó: invocar a las sombras.
          </Personaje>
          <Personaje refEl={tAgito} estilo={fijo} clase={capa} kanji="嵌合獣 顎吐" nombre="Agito" color="text-[oklch(0.78_0.09_250)]" acento="bg-[oklch(0.78_0.09_250/0.6)]">
            Una quimera: varios shikigami fundidos en una sola bestia.
          </Personaje>
          <Personaje refEl={tMahoraga} estilo={fijo} clase={capa} kanji="魔虚羅" nombre="Mahoraga" color="text-[oklch(0.85_0.08_70)]" acento="bg-[oklch(0.85_0.08_70/0.6)]">
            El general divino. Cada giro de su rueda lo adapta a lo que lo hirió.
          </Personaje>
        </div>

        {/* la frase de la viñeta */}
        <div ref={frase} className="pointer-events-none absolute inset-x-0 top-[12%] px-5 text-center" style={fijo}>
          <p lang="ja" className="etiqueta mb-4 font-kanji tracking-[0.5em] text-sukuna">
            三対一
          </p>
          <p className="font-display text-[clamp(2.6rem,6.5vw,6rem)] leading-[0.95] tracking-[-0.02em] italic [text-shadow:0_2px_30px_rgb(0_0_0/0.7)]">
            Son tres contra uno.
          </p>
        </div>

        {/* la viñeta original cae sobre la escena */}
        {!quieto && (
          <VinetaGolpe
            src="/manga/tres-contra-uno.webp"
            ancho={1080}
            alto={548}
            alt="Viñeta del manga: Sukuna entre Agito y Mahoraga, «Somos 3 contra 1»"
            leerP={leerP}
            activo={visible && !!escena}
            lienzo={lienzo}
            {...MANGA}
          />
        )}

        <div ref={negro} aria-hidden className="pointer-events-none absolute inset-0 bg-background" style={{ opacity: 0, visibility: 'hidden' }} />
      </div>
    </section>
  )
}

function Personaje({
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
  children: ReactNode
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
