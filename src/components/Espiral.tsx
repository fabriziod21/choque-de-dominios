import { useEffect, useMemo, useRef, useState } from 'react'
import { useEnPantalla, useMovimientoReducido } from '@/hooks/usePreferencias'
import { CUADROS_WEB, ESPIRAL, camaraBlender, cuadroDeDataset, numero, poseDeCuadro, type V3 } from '@/lib/escena'

/*
  Epílogo I: dos vueltas alrededor del choque. La sección mide varias pantallas y el escenario queda fijo:
  el scroll hace girar la cámara alrededor de Sukuna y Gojo (los 60 cuadros de la espiral), con un dial de
  grados que rota debajo de la marca de la cámara, un contador gigante de 0° a 720° y la luz roja/azul
  que cambia según quién queda de frente.
*/

const srcCuadro = (i: number) => `/espiral/f_${String(i).padStart(3, '0')}.webp`
const GIRO_TOTAL = (720 * (ESPIRAL.vistas - 1)) / ESPIRAL.vistas
const ARCO = 2 * Math.PI * 97 // largo del arco de progreso (r = 97 en el dial)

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

export function Espiral() {
  const raiz = useRef<HTMLElement>(null)
  const anillo = useRef<SVGGElement>(null)
  const arco = useRef<SVGCircleElement>(null)
  const grados = useRef<HTMLParagraphElement>(null)
  const rojo = useRef<HTMLDivElement>(null)
  const azul = useRef<HTMLDivElement>(null)
  const texto = useRef<HTMLDivElement>(null)
  const datos = useRef<HTMLDivElement>(null)
  const velo = useRef<HTMLDivElement>(null)
  const negro = useRef<HTMLDivElement>(null)

  const visible = useEnPantalla(raiz)
  const quieto = useMovimientoReducido()
  const [indice, setIndice] = useState(0)
  const [cargados, setCargados] = useState(0)

  // precarga de los 60 cuadros cuando la sección está a ~2 pantallas
  useEffect(() => {
    const seccion = raiz.current
    if (!seccion) return
    let vivo = true
    let imgs: HTMLImageElement[] = []
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return
        io.disconnect()
        imgs = Array.from({ length: CUADROS_WEB }, (_, i) => {
          const im = new Image()
          im.decoding = 'async'
          im.onload = im.onerror = () => vivo && setCargados((c) => c + 1)
          im.src = srcCuadro(i)
          return im
        })
      },
      { rootMargin: '200% 0px' },
    )
    io.observe(seccion)
    return () => {
      vivo = false
      io.disconnect()
      imgs.forEach((im) => (im.onload = im.onerror = null))
    }
  }, [])

  // el scroll hace girar la cámara
  useEffect(() => {
    const seccion = raiz.current
    if (!seccion || quieto || !visible) return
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
      pS += (medir() - pS) * (1 - Math.exp(-dt * 7))
      const p = pS
      // el giro ocupa el centro de la sección: al entrar y al salir la cámara se queda quieta un momento
      const a = suave(0.06, 0.9, p)
      setIndice(Math.min(CUADROS_WEB - 1, Math.round(a * (CUADROS_WEB - 1))))
      const giro = a * GIRO_TOTAL
      anillo.current?.setAttribute('transform', `rotate(${(-giro).toFixed(2)})`)
      if (arco.current) arco.current.style.strokeDashoffset = (ARCO * (1 - a)).toFixed(2)
      if (grados.current) grados.current.textContent = `${String(Math.round(giro)).padStart(3, '0')}°`
      // de frente a Sukuna arde el rojo; media vuelta después, el azul de Gojo
      const k = 0.5 + 0.5 * Math.cos((giro * Math.PI) / 180)
      if (rojo.current) rojo.current.style.opacity = (0.25 + 0.75 * k).toFixed(3)
      if (azul.current) azul.current.style.opacity = (0.25 + 0.75 * (1 - k)).toFixed(3)
      mostrar(velo.current, 1 - suave(0, 0.06, p))
      mostrar(texto.current, tramo(p, 0.03, 0.1, 0.9, 0.96), 24 * (1 - suave(0.03, 0.1, p)))
      mostrar(datos.current, tramo(p, 0.06, 0.12, 0.9, 0.96))
      mostrar(negro.current, suave(0.94, 1, p))
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [visible, quieto])

  const cuadro = cuadroDeDataset(indice)
  const pose = poseDeCuadro(cuadro)
  const fijo = quieto ? undefined : ({ opacity: 0, visibility: 'hidden' } as const)

  return (
    <section ref={raiz} id="espiral" aria-labelledby="espiral-titulo" className={quieto ? 'relative h-svh' : 'relative h-[360svh]'}>
      <div className="sticky top-0 h-svh overflow-hidden bg-black">
        {/* la luz de cada uno, que crece cuando queda de frente */}
        <div ref={rojo} aria-hidden className="pointer-events-none absolute top-[5%] -left-[25%] size-[85vmax] rounded-full bg-[radial-gradient(closest-side,oklch(0.5_0.22_24/0.38),transparent)]" />
        <div ref={azul} aria-hidden className="pointer-events-none absolute top-[5%] -right-[25%] size-[85vmax] rounded-full bg-[radial-gradient(closest-side,oklch(0.55_0.16_243/0.34),transparent)]" style={{ opacity: 0.25 }} />

        {/* contador gigante detrás de todo */}
        <p
          ref={grados}
          aria-hidden
          className="pointer-events-none absolute inset-0 grid place-items-center font-display text-[min(40vw,52svh)] leading-none tracking-[-0.05em] text-foreground/[0.045] tabular-nums select-none"
        >
          000°
        </p>

        {/* dial de grados: gira debajo de la marca de la cámara */}
        <div aria-hidden className="pointer-events-none absolute inset-0 grid place-items-center">
          <Dial anilloRef={anillo} arcoRef={arco} className="size-[min(94svh,98vw)]" />
        </div>

        {/* la escena */}
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          {cargados > 0 && (
            <img
              src={srcCuadro(indice)}
              alt={`Sukuna y Gojo vistos desde ${Math.round(pose.giro)}° de giro y ${numero(pose.elevacion, 1)}° de altura`}
              width={640}
              height={640}
              draggable={false}
              className="size-[min(80svh,86vw)] object-cover [mask-image:radial-gradient(closest-side,#000_60%,transparent_100%)]"
            />
          )}
        </div>

        {/* el recorrido, visto desde fuera */}
        <div ref={datos} className="pointer-events-none absolute top-6 right-6 hidden w-64 lg:block" style={fijo}>
          <p className="etiqueta mb-2 text-foreground/50">Recorrido</p>
          <Helice cuadro={cuadro} className="w-full" />
          <dl className="mt-4 grid grid-cols-3 gap-3">
            <Dato etiqueta="Vuelta" valor={`${pose.vuelta} / ${ESPIRAL.vueltas}`} />
            <Dato etiqueta="Giro" valor={`${Math.round(pose.giro % 360)}°`} />
            <Dato etiqueta="Altura" valor={`${numero(pose.elevacion, 1)}°`} />
          </dl>
        </div>

        <div ref={texto} className="absolute bottom-0 left-0 max-w-md px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:px-8 sm:pb-12" style={fijo}>
          <p className="etiqueta mb-6 flex items-center gap-3 text-foreground/70">
            <span className="text-foreground">01</span>
            <span aria-hidden className="h-px w-10 bg-foreground/30" />
            Espiral · <span lang="ja" className="font-kanji tracking-[0.3em]">螺旋</span>
          </p>
          <h2 id="espiral-titulo" className="font-display text-[clamp(2.8rem,6vw,5.5rem)] leading-[0.92] tracking-[-0.02em]">
            Dos vueltas
            <br />
            <em className="italic">alrededor del choque</em>
          </h2>
          <p className="mt-5 max-w-sm text-base leading-relaxed text-pretty text-foreground/70">
            El instante en que sus puños se cruzan, congelado. Baja y rodéalos: desde el ras del suelo hasta verlos desde arriba.
          </p>
        </div>

        <div ref={velo} aria-hidden className={`pointer-events-none absolute inset-0 bg-background ${quieto ? 'hidden' : ''}`} />
        <div ref={negro} aria-hidden className="pointer-events-none absolute inset-0 bg-background" style={{ opacity: 0, visibility: 'hidden' }} />
      </div>
    </section>
  )
}

function Dato({ etiqueta, valor }: { etiqueta: string; valor: string }) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="etiqueta text-[0.6rem] text-foreground/45">{etiqueta}</dt>
      <dd className="font-mono text-sm text-foreground tabular-nums">{valor}</dd>
    </div>
  )
}

/* -------- dial: marcas cada 5°, números cada 45°, arco de progreso de las dos vueltas -------- */

function Dial({ anilloRef, arcoRef, className }: { anilloRef: React.RefObject<SVGGElement | null>; arcoRef: React.RefObject<SVGCircleElement | null>; className?: string }) {
  const marcas = useMemo(() => Array.from({ length: 72 }, (_, i) => i * 5), [])
  return (
    <svg viewBox="-102 -102 204 204" className={className}>
      <defs>
        <linearGradient id="dial-arco" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="var(--sukuna)" />
          <stop offset="1" stopColor="var(--gojo)" />
        </linearGradient>
      </defs>
      <circle r={97} fill="none" stroke="white" strokeOpacity={0.1} strokeWidth={0.3} />
      <circle
        ref={arcoRef}
        r={97}
        fill="none"
        stroke="url(#dial-arco)"
        strokeWidth={0.9}
        strokeLinecap="round"
        strokeDasharray={ARCO}
        strokeDashoffset={ARCO}
        transform="rotate(-90)"
      />
      <g ref={anilloRef}>
        {marcas.map((d) => {
          const larga = d % 45 === 0
          const a = ((d - 90) * Math.PI) / 180
          const r1 = 93, r2 = larga ? 87.5 : 91
          return (
            <g key={d}>
              <line
                x1={r1 * Math.cos(a)}
                y1={r1 * Math.sin(a)}
                x2={r2 * Math.cos(a)}
                y2={r2 * Math.sin(a)}
                stroke="white"
                strokeOpacity={larga ? 0.55 : 0.2}
                strokeWidth={larga ? 0.45 : 0.3}
              />
              {larga && (
                <text
                  x={83 * Math.cos(a)}
                  y={83 * Math.sin(a)}
                  fill="white"
                  fillOpacity={0.45}
                  fontSize={3}
                  fontFamily="var(--font-mono)"
                  textAnchor="middle"
                  dominantBaseline="middle"
                  letterSpacing={0.4}
                  transform={`rotate(${d} ${83 * Math.cos(a)} ${83 * Math.sin(a)})`}
                >
                  {String(d).padStart(3, '0')}
                </text>
              )}
            </g>
          )
        })}
      </g>
      {/* la cámara: una marca fija arriba */}
      <path d="M 0 -98.5 L -2.2 -102 L 2.2 -102 Z" fill="var(--sukuna)" />
    </svg>
  )
}

/* -------- el recorrido: la espiral vista en perspectiva axonométrica -------- */

const VA = (-62 * Math.PI) / 180
const VE = (24 * Math.PI) / 180
const R: V3 = [-Math.sin(VA), Math.cos(VA), 0]
const U: V3 = [-Math.sin(VE) * Math.cos(VA), -Math.sin(VE) * Math.sin(VA), Math.cos(VE)]
const C: V3 = [Math.cos(VE) * Math.cos(VA), Math.cos(VE) * Math.sin(VA), Math.sin(VE)]
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const proyectar = (p: V3) => ({ x: dot(p, R), y: -dot(p, U), z: dot(p, C) })
const ALTURA = 0.437 // mitad de la altura de los personajes

function Helice({ cuadro, className }: { cuadro: number; className?: string }) {
  const { puntos, piso, caja } = useMemo(() => {
    const puntos = Array.from({ length: ESPIRAL.vistas }, (_, i) => proyectar(camaraBlender(i + 1)))
    const piso = Array.from({ length: 73 }, (_, i) => {
      const a = (i / 72) * Math.PI * 2
      return proyectar([ESPIRAL.distancia * Math.cos(a), ESPIRAL.distancia * Math.sin(a), -ALTURA])
    })
    const xs = [...puntos, ...piso].map((p) => p.x)
    const ys = [...puntos, ...piso].map((p) => p.y)
    const pad = 0.25
    const caja = [Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) - Math.min(...xs) + 2 * pad, Math.max(...ys) - Math.min(...ys) + 2 * pad]
    return { puntos, piso, caja }
  }, [])

  const actual = puntos[cuadro - 1]
  const centro = proyectar([0, 0, 0])
  const sukuna = [proyectar([-0.17, 0.05, -ALTURA]), proyectar([-0.17, 0.05, ALTURA])]
  const gojo = [proyectar([0.16, 0.0, -ALTURA + 0.03]), proyectar([0.16, 0.0, ALTURA - 0.08])]

  return (
    <svg viewBox={caja.join(' ')} className={className} role="img" aria-label={`Recorrido de la cámara alrededor del choque; ahora en la posición ${cuadro} de ${ESPIRAL.vistas}`}>
      <polyline
        points={piso.map((p) => `${p.x},${p.y}`).join(' ')}
        fill="none"
        stroke="currentColor"
        strokeWidth={0.012}
        strokeDasharray="0.04 0.05"
        className="text-muted-foreground/40"
      />
      {puntos.slice(1).map((p, i) => {
        const a = puntos[i]
        const recorrido = i + 2 <= cuadro
        const delante = (a.z + p.z) / 2 >= 0
        const t = i / (puntos.length - 2)
        return (
          <line
            key={i}
            x1={a.x}
            y1={a.y}
            x2={p.x}
            y2={p.y}
            strokeLinecap="round"
            strokeWidth={recorrido ? 0.035 : 0.022}
            style={{
              stroke: `color-mix(in oklch, var(--sukuna) ${Math.round((1 - t) * 100)}%, var(--gojo))`,
              opacity: (recorrido ? 1 : 0.38) * (delante ? 1 : 0.55),
            }}
          />
        )
      })}
      <line x1={sukuna[0].x} y1={sukuna[0].y} x2={sukuna[1].x} y2={sukuna[1].y} strokeWidth={0.09} strokeLinecap="round" style={{ stroke: 'var(--sukuna)' }} />
      <line x1={gojo[0].x} y1={gojo[0].y} x2={gojo[1].x} y2={gojo[1].y} strokeWidth={0.09} strokeLinecap="round" style={{ stroke: 'var(--gojo)' }} />
      <line x1={actual.x} y1={actual.y} x2={centro.x} y2={centro.y} stroke="currentColor" strokeWidth={0.012} strokeDasharray="0.05 0.04" className="text-foreground/50" />
      <circle cx={actual.x} cy={actual.y} r={0.11} className="fill-foreground/15" />
      <circle cx={actual.x} cy={actual.y} r={0.055} className="fill-foreground" />
    </svg>
  )
}
