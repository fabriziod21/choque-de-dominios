import { useEffect, useRef } from 'react'
import { useEnPantalla, useMovimientoReducido } from '@/hooks/usePreferencias'
import { sonarTajo } from '@/lib/sonidoRueda'

/*
  El final: la rueda de Mahoraga completa la adaptación (適応完了) justo aquí, cae el corte que divide el
  mundo y, por la línea del tajo, se abre la página del manga con Gojo partido en dos. La sección mide
  varias pantallas y el escenario queda fijo. La marca #adaptacion le dice a la rueda dónde completarse.
*/

const limitar = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x))
const suave = (a: number, b: number, x: number) => {
  const t = limitar((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}
const tramo = (p: number, a: number, b: number, c: number, d: number) => suave(a, b, p) * (1 - suave(c, d, p))

/** Progreso de la sección en que la rueda completa su octavo paso (aparece 適応完了)… */
const CORTE = 0.22
/** …y en que cae el tajo, un momento después. */
const TAJO = 0.32
/** La línea del corte sobre la página (en % de su alto, en el borde izquierdo y en el derecho). */
const IZQ = 70
const DER = 57
// la misma recta, extendida más allá de la imagen (de x = −60 % a x = 160 %) para el tajo que cruza la pantalla
const yEn = (x: number) => IZQ + ((DER - IZQ) * x) / 100

function mostrar(el: HTMLElement | null, opacidad: number, y = 0) {
  if (!el) return
  el.style.opacity = opacidad.toFixed(3)
  el.style.transform = `translate3d(0, ${y.toFixed(1)}px, 0)`
  el.style.visibility = opacidad < 0.005 ? 'hidden' : 'visible'
}

export function Final() {
  const raiz = useRef<HTMLElement>(null)
  const escenario = useRef<HTMLDivElement>(null)
  const aviso = useRef<HTMLDivElement>(null)
  const tajo = useRef<HTMLDivElement>(null)
  const destello = useRef<HTMLDivElement>(null)
  const arriba = useRef<HTMLImageElement>(null)
  const abajo = useRef<HTMLImageElement>(null)
  const filo = useRef<HTMLDivElement>(null)
  const texto = useRef<HTMLDivElement>(null)
  const velo = useRef<HTMLDivElement>(null)
  const negro = useRef<HTMLDivElement>(null)

  const visible = useEnPantalla(raiz)
  const quieto = useMovimientoReducido()

  useEffect(() => {
    const seccion = raiz.current
    if (!seccion || quieto || !visible) return
    const medir = () => {
      const r = seccion.getBoundingClientRect()
      return limitar(-r.top / Math.max(1, r.height - window.innerHeight))
    }
    let pS = medir()
    let antesP = pS
    let raf = 0
    let antes = performance.now()
    const GOLPE = TAJO + 0.03

    const tick = (ahora: number) => {
      const dt = Math.min(0.05, (ahora - antes) / 1000)
      antes = ahora
      pS += (medir() - pS) * (1 - Math.exp(-dt * 7))
      const p = pS
      // el sonido del tajo, cada vez que se cruza el momento del corte bajando
      if (antesP < GOLPE && p >= GOLPE) sonarTajo()
      antesP = p

      mostrar(velo.current, 1 - suave(0, 0.06, p))
      // 1. la rueda completa la adaptación (a la vez que la de arriba llega a 8/8); el tajo la atraviesa
      mostrar(aviso.current, tramo(p, CORTE - 0.025, CORTE + 0.015, TAJO + 0.01, TAJO + 0.035), 12 * (1 - suave(CORTE - 0.025, CORTE + 0.015, p)))

      // 2. el tajo cruza la pantalla de izquierda a derecha, destello y temblor
      const barrido = suave(TAJO, TAJO + 0.045, p)
      if (tajo.current) {
        tajo.current.style.clipPath = `inset(0 ${(100 - barrido * 100).toFixed(2)}% 0 0)`
        tajo.current.style.opacity = (barrido > 0 ? 1 - suave(TAJO + 0.1, TAJO + 0.2, p) : 0).toFixed(3)
      }
      mostrar(destello.current, tramo(p, TAJO + 0.035, TAJO + 0.05, TAJO + 0.055, TAJO + 0.13) * 0.75)
      const temblor = 16 * tramo(p, TAJO + 0.035, TAJO + 0.05, TAJO + 0.07, TAJO + 0.16)
      if (escenario.current) {
        escenario.current.style.transform =
          temblor > 0.2 ? `translate3d(${((Math.random() - 0.5) * temblor).toFixed(1)}px, ${((Math.random() - 0.5) * temblor).toFixed(1)}px, 0)` : ''
      }

      // 3. la página se abre desde la línea del corte: dos mitades desplazadas que después se juntan
      const abre = suave(TAJO + 0.05, TAJO + 0.2, p)
      const sep = abre * (1 - suave(TAJO + 0.2, TAJO + 0.4, p))
      if (arriba.current) {
        arriba.current.style.clipPath = `polygon(0 ${(IZQ * (1 - abre)).toFixed(2)}%, 100% ${(DER * (1 - abre)).toFixed(2)}%, 100% ${DER}%, 0 ${IZQ}%)`
        arriba.current.style.transform = `translate3d(${(-sep * 3).toFixed(2)}%, ${(-sep * 3.5).toFixed(2)}%, 0)`
      }
      if (abajo.current) {
        abajo.current.style.clipPath = `polygon(0 ${IZQ}%, 100% ${DER}%, 100% ${(DER + (100 - DER) * abre).toFixed(2)}%, 0 ${(IZQ + (100 - IZQ) * abre).toFixed(2)}%)`
        abajo.current.style.transform = `translate3d(${(sep * 3).toFixed(2)}%, ${(sep * 3.5).toFixed(2)}%, 0)`
      }
      if (filo.current) filo.current.style.opacity = (suave(TAJO + 0.04, TAJO + 0.08, p) * (1 - suave(TAJO + 0.4, TAJO + 0.52, p))).toFixed(3)

      // 4. el título
      mostrar(texto.current, tramo(p, TAJO + 0.34, TAJO + 0.44, 0.93, 0.98), 20 * (1 - suave(TAJO + 0.34, TAJO + 0.44, p)))
      mostrar(negro.current, suave(0.95, 1, p))
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [visible, quieto])

  const oculto = quieto ? undefined : ({ opacity: 0, visibility: 'hidden' } as const)
  const linea = (
    <>
      <svg aria-hidden viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible blur-[8px]">
        <line x1={-60} y1={yEn(-60)} x2={160} y2={yEn(160)} stroke="var(--sukuna)" strokeWidth={16} vectorEffect="non-scaling-stroke" />
      </svg>
      <svg aria-hidden viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible">
        <line x1={-60} y1={yEn(-60)} x2={160} y2={yEn(160)} stroke="oklch(0.7 0.22 24)" strokeWidth={3.5} vectorEffect="non-scaling-stroke" />
        <line x1={-60} y1={yEn(-60)} x2={160} y2={yEn(160)} stroke="#fff1ee" strokeWidth={1.2} vectorEffect="non-scaling-stroke" />
      </svg>
    </>
  )

  return (
    <section ref={raiz} id="fin" aria-labelledby="fin-titulo" className={quieto ? 'relative h-svh' : 'relative h-[340svh]'}>
      {/* donde la rueda completa la adaptación: CORTE del recorrido de la sección */}
      <div id="adaptacion" aria-hidden className="pointer-events-none absolute inset-x-0 h-px" style={{ top: `calc(${CORTE} * (340svh - 100svh))` }} />

      <div className="sticky top-0 h-svh overflow-hidden bg-black">
        <div ref={escenario} className="absolute inset-0 grid place-items-center pt-[9svh]">
          {/* la página: dos copias recortadas por la línea del tajo */}
          <div className="relative aspect-[1000/730] w-[min(94vw,calc(74svh*1000/730))]">
            <img
              ref={arriba}
              src="/img/gojo-corte.webp"
              alt=""
              width={1000}
              height={730}
              loading="lazy"
              decoding="async"
              draggable={false}
              className="absolute inset-0 size-full object-cover select-none"
              style={quieto ? undefined : { clipPath: `polygon(0 ${IZQ}%, 100% ${DER}%, 100% ${DER}%, 0 ${IZQ}%)` }}
            />
            <img
              ref={abajo}
              src="/img/gojo-corte.webp"
              alt="Página del manga: Gojo Satoru, partido en dos, tendido sobre los escombros"
              width={1000}
              height={730}
              loading="lazy"
              decoding="async"
              draggable={false}
              className="absolute inset-0 size-full object-cover select-none"
              style={quieto ? undefined : { clipPath: `polygon(0 ${IZQ}%, 100% ${DER}%, 100% ${DER}%, 0 ${IZQ}%)` }}
            />
            {/* el filo que queda brillando sobre la página */}
            <div ref={filo} aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden" style={{ opacity: 0 }}>
              {linea}
            </div>
            {/* el tajo que cruza toda la pantalla, sobre la misma recta */}
            <div ref={tajo} aria-hidden className="pointer-events-none absolute inset-y-0 -left-[60%] w-[220%]" style={{ opacity: 0 }}>
              <div className="absolute inset-y-0" style={{ left: `${(60 / 220) * 100}%`, width: `${(100 / 220) * 100}%` }}>
                {linea}
              </div>
            </div>
          </div>
        </div>

        <div ref={destello} aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_center,#fff_0%,oklch(0.75_0.2_24)_40%,oklch(0.35_0.2_24)_100%)]" style={{ opacity: 0, visibility: 'hidden' }} />

        {/* 適応完了 */}
        <div ref={aviso} aria-hidden className={`pointer-events-none absolute inset-0 grid place-items-center text-center ${quieto ? 'hidden' : ''}`} style={oculto}>
          <div>
            <p lang="ja" className="font-kanji text-[clamp(3.5rem,11vw,9rem)] leading-none font-extrabold text-sukuna [text-shadow:0_0_50px_oklch(0.6_0.24_24/0.6)]">
              適応完了
            </p>
            <p className="etiqueta mt-5 text-foreground/60">Adaptación completa</p>
          </div>
        </div>

        <div
          ref={texto}
          className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black via-black/80 to-transparent px-5 pt-24 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:px-8 sm:pb-12"
          style={oculto}
        >
          <div className="max-w-xl">
            <p className="etiqueta mb-5 flex items-center gap-3 text-sukuna">
              <span aria-hidden className="h-px w-10 bg-sukuna/60" />
              <span lang="ja" className="font-kanji tracking-[0.3em]">世界を断つ斬撃</span>
            </p>
            <h2 id="fin-titulo" className="font-display text-[clamp(2.6rem,5.5vw,5rem)] leading-[0.92] tracking-[-0.02em]">
              El corte que
              <br />
              <em className="text-sukuna italic">divide el mundo</em>
            </h2>
            <p className="mt-4 max-w-md text-base leading-relaxed text-pretty text-foreground/75">
              Mahoraga se adaptó al Infinito y Sukuna copió la respuesta: un tajo que no apunta a Gojo, sino al espacio donde está.
            </p>
          </div>
        </div>

        <div ref={velo} aria-hidden className={`pointer-events-none absolute inset-0 bg-background ${quieto ? 'hidden' : ''}`} />
        <div ref={negro} aria-hidden className="pointer-events-none absolute inset-0 bg-black" style={{ opacity: 0, visibility: 'hidden' }} />
      </div>
    </section>
  )
}
