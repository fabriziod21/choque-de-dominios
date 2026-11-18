import { useEffect, useRef, useState, type RefObject } from 'react'

/*
  Las viñetas del manga dentro de la portada. En dos momentos del scroll la escena 3D se vuelve tinta (blanco y negro,
  con trama) y la viñeta original la reemplaza; al seguir bajando la viñeta se va y vuelve el 3D:
    1. 伏魔御廚子 — Gojo de espaldas frente al santuario, el mismo encuadre que el plano de la portada. Entra y sale con
       un tajo de Sukuna.
    2. 無量空処 — el ojo de Gojo y Sukuna paralizado, ya dentro del vacío. Las dos viñetas entran por los costados y se
       juntan en la canaleta inclinada; al salir se separan.
  Los tramos van en svh recorridos de la portada (`s`, como en Hero).
*/

const PAPEL = 'oklch(0.925 0.012 85)'
const CREDITO = '© 芥見下々／集英社「呪術廻戦」'

const limitar = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x))
const suave = (a: number, b: number, x: number) => {
  const t = limitar((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}
const tramo = (x: number, a: number, b: number, c: number, d: number) => suave(a, b, x) * (1 - suave(c, d, x))
const frenada = (t: number) => 1 - (1 - t) ** 3

/** 1. El santuario: la escena se entinta, entra el tajo, se queda, sale otro tajo y vuelve el color. */
const A = { tinta: [22, 28, 53, 59], entra: [28.5, 32.5], sale: [49, 53] } as const
/** 2. 無量空処 (el vacío se abre desde s ≈ 99): entra el ojo, después Sukuna; se separan al salir. */
const B = { tinta: [121, 127, 153, 160], papel: [127, 129.5, 149.5, 152.5], ojo: [127, 131.5], sukuna: [129, 133.5], sale: [148, 153] } as const
/** La canaleta inclinada entre las dos viñetas de 無量空処 (en % del ancho de la página, arriba y abajo). */
const CANALETA = [34.3, 49.3] as const

/** El borde del tajo (x arriba y abajo, en % de la pantalla) cuando recorrió k de su camino, de izquierda a derecha. */
const borde = (k: number) => {
  const arriba = -20 + 140 * k
  return [arriba, arriba - 20] as const
}

function tembloroso(el: HTMLElement | null, fuerza: number, base = '') {
  if (!el) return
  el.style.transform =
    (fuerza > 0.2 ? `translate3d(${((Math.random() - 0.5) * fuerza).toFixed(1)}px, ${((Math.random() - 0.5) * fuerza).toFixed(1)}px, 0) ` : '') + base
}

function ver(el: HTMLElement | null, si: boolean) {
  if (el) el.style.visibility = si ? 'visible' : 'hidden'
}

/** La escena 3D en tinta: blanco y negro con contraste (0 = color normal). */
const filtroTinta = (k: number) =>
  k > 0.002 ? `grayscale(${k.toFixed(3)}) contrast(${(1 + 1.25 * k).toFixed(3)}) brightness(${(1 + 0.12 * k).toFixed(3)})` : ''

/** La trama de manga (puntos) sobre la escena entintada. */
function Trama({ refEl }: { refEl: RefObject<HTMLDivElement | null> }) {
  return (
    <div
      ref={refEl}
      aria-hidden
      className="pointer-events-none absolute inset-0 mix-blend-multiply"
      style={{ visibility: 'hidden', opacity: 0, backgroundImage: 'radial-gradient(circle, rgb(0 0 0 / 0.7) 0 1px, transparent 1.6px)', backgroundSize: '5px 5px' }}
    />
  )
}

function Credito() {
  return <p className="absolute right-4 bottom-3 font-kanji text-[0.62rem] tracking-[0.12em] text-black/45 sm:right-6 sm:bottom-4">{CREDITO}</p>
}

/** Las páginas bajan recién cuando la portada está lista (no compiten con el splat). */
function useCargarPaginas() {
  const [cargar, setCargar] = useState(() => document.documentElement.dataset.portada === 'lista')
  useEffect(() => {
    if (cargar) return
    const listo = () => setCargar(true)
    window.addEventListener('portada-lista', listo)
    return () => window.removeEventListener('portada-lista', listo)
  }, [cargar])
  return cargar
}

/**
 * Una viñeta que cae sobre la escena como un golpe de página: la escena se entinta, la viñeta cae enmarcada sobre el
 * papel (con temblor), se queda acercándose despacio y después se levanta y vuelve el color.
 * Los tramos van en el progreso de la sección que la contiene.
 */
export function VinetaGolpe({
  src,
  ancho,
  alto,
  alt,
  leerP,
  activo,
  lienzo,
  tinta,
  entra,
  sale,
}: {
  src: string
  ancho: number
  alto: number
  alt: string
  leerP: () => number
  activo: boolean
  lienzo: RefObject<HTMLElement | null>
  tinta: readonly [number, number, number, number]
  entra: readonly [number, number]
  sale: readonly [number, number]
}) {
  const trama = useRef<HTMLDivElement>(null)
  const capa = useRef<HTMLDivElement>(null)
  const papel = useRef<HTMLDivElement>(null)
  const pagina = useRef<HTMLDivElement>(null)
  const cargar = useCargarPaginas()

  useEffect(() => {
    if (!activo) return
    let raf = 0
    let tintaAntes = -1
    const tick = () => {
      const p = leerP()
      const k = tramo(p, ...tinta)
      if (Math.abs(k - tintaAntes) > 1e-3) {
        tintaAntes = k
        if (lienzo.current) lienzo.current.style.filter = filtroTinta(k)
        if (trama.current) {
          trama.current.style.opacity = (k * 0.45).toFixed(3)
          ver(trama.current, k > 0.002)
        }
      }
      const e = suave(entra[0], entra[1], p)
      const x = suave(sale[0], sale[1], p)
      const verla = e > 0 && x < 1
      ver(capa.current, verla)
      if (verla) {
        if (papel.current) papel.current.style.opacity = (suave(0, 0.35, e) * (1 - x)).toFixed(3)
        if (pagina.current) {
          // cae desde más grande y se clava; al final se levanta hacia la cámara
          const caida = frenada(suave(0.25, 1, e))
          const escala = 1.22 - 0.22 * caida + 0.03 * suave(entra[1] + 0.005, sale[0], p) + 0.2 * x
          const golpe = 16 * tramo(p, entra[1] - 0.004, entra[1], entra[1] + 0.004, entra[1] + 0.02)
          tembloroso(pagina.current, golpe, `scale(${escala.toFixed(4)})`)
          pagina.current.style.opacity = (suave(0.2, 0.45, e) * (1 - x)).toFixed(3)
        }
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [activo, leerP, lienzo, tinta, entra, sale])

  return (
    <>
      <Trama refEl={trama} />
      <div ref={capa} className="pointer-events-none absolute inset-0 grid place-items-center overflow-hidden" style={{ visibility: 'hidden' }}>
        <div ref={papel} aria-hidden className="absolute inset-0" style={{ background: PAPEL, opacity: 0 }}>
          <Credito />
        </div>
        <div
          ref={pagina}
          className="relative overflow-hidden border-[3px] border-black shadow-[0_18px_60px_rgb(0_0_0/0.35)]"
          style={{ aspectRatio: `${ancho} / ${alto}`, width: `min(94vw, calc(84svh * ${ancho} / ${alto}))`, background: PAPEL, isolation: 'isolate', opacity: 0 }}
        >
          {cargar && (
            <img
              src={src}
              alt={alt}
              width={ancho}
              height={alto}
              decoding="async"
              draggable={false}
              className="absolute inset-0 size-full object-cover mix-blend-multiply select-none"
            />
          )}
        </div>
      </div>
    </>
  )
}

export function VinetasManga({
  leerS,
  activo,
  lienzo,
  cabecera,
}: {
  leerS: () => number
  activo: boolean
  /** La escena 3D (se entinta con un filtro CSS). */
  lienzo: RefObject<HTMLDivElement | null>
  /** La barra superior: sobre el papel se invierte para seguir leyéndose. */
  cabecera: RefObject<HTMLElement | null>
}) {
  const trama = useRef<HTMLDivElement>(null)
  const capaA = useRef<HTMLDivElement>(null)
  const paginaA = useRef<HTMLDivElement>(null)
  const imagenA = useRef<HTMLImageElement>(null)
  const tajos = useRef<SVGSVGElement>(null)
  const capaB = useRef<HTMLDivElement>(null)
  const papelB = useRef<HTMLDivElement>(null)
  const paginaB = useRef<HTMLDivElement>(null)
  const ojo = useRef<HTMLDivElement>(null)
  const sukuna = useRef<HTMLDivElement>(null)

  const cargar = useCargarPaginas()

  useEffect(() => {
    if (!activo) return
    let raf = 0
    let tintaAntes = -1
    let invertida = false
    const tick = () => {
      const s = leerS()

      // ---- la tinta sobre el 3D
      const tinta = Math.max(tramo(s, ...A.tinta), tramo(s, ...B.tinta))
      if (Math.abs(tinta - tintaAntes) > 1e-3) {
        tintaAntes = tinta
        if (lienzo.current) lienzo.current.style.filter = filtroTinta(tinta)
        if (trama.current) {
          trama.current.style.opacity = (tinta * 0.45).toFixed(3)
          ver(trama.current, tinta > 0.002)
        }
      }

      // ---- 1. 伏魔御廚子: un tajo la abre, otro la cierra
      const entra = suave(A.entra[0], A.entra[1], s)
      const sale = suave(A.sale[0], A.sale[1], s)
      const verA = entra > 0 && sale < 1
      ver(capaA.current, verA)
      if (verA && capaA.current) {
        const [lt, lb] = borde(sale)
        const [rt, rb] = borde(entra)
        capaA.current.style.clipPath = `polygon(${lt.toFixed(2)}% 0, ${rt.toFixed(2)}% 0, ${rb.toFixed(2)}% 100%, ${lb.toFixed(2)}% 100%)`
        // el golpe al terminar de entrar, y después la cámara se acerca despacio
        tembloroso(paginaA.current, 14 * tramo(s, 32, 32.6, 33.2, 35.5))
        if (imagenA.current) {
          const zoom = 1.07 - 0.07 * frenada(suave(A.entra[0], A.entra[1] + 1.5, s)) + 0.035 * suave(A.entra[1] + 1.5, A.sale[0], s)
          imagenA.current.style.transform = `scale(${zoom.toFixed(4)})`
        }
      }
      // los filos de los dos tajos (solo mientras cruzan)
      if (tajos.current) {
        const lineas = tajos.current.querySelectorAll('line')
        const enCurso = [entra > 0 && entra < 1 ? entra : -1, sale > 0 && sale < 1 ? sale : -1]
        ver(tajos.current as unknown as HTMLElement, enCurso.some((k) => k >= 0))
        enCurso.forEach((k, i) => {
          const [t, b] = borde(Math.max(0, k))
          for (const l of [lineas[i * 2], lineas[i * 2 + 1]]) {
            if (!l) continue
            l.setAttribute('x1', (t + 0.05 * (t - b)).toFixed(2))
            l.setAttribute('x2', (b - 0.05 * (t - b)).toFixed(2))
            l.style.opacity = k >= 0 ? '1' : '0'
          }
        })
      }

      // ---- 2. 無量空処: las dos viñetas entran por los costados y se juntan
      const papel = tramo(s, ...B.papel)
      const eOjo = frenada(suave(B.ojo[0], B.ojo[1], s))
      const eSukuna = frenada(suave(B.sukuna[0], B.sukuna[1], s))
      const separa = suave(B.sale[0], B.sale[1], s)
      const verB = (eOjo > 0 || papel > 0) && separa < 1
      ver(capaB.current, verB)
      if (verB) {
        if (papelB.current) papelB.current.style.opacity = papel.toFixed(3)
        if (ojo.current) ojo.current.style.transform = `translate3d(${(-75 * (1 - eOjo) - 75 * separa).toFixed(2)}vw, 0, 0)`
        if (sukuna.current) {
          const golpe = 1 + 0.08 * (1 - eSukuna)
          sukuna.current.style.transform = `translate3d(${(75 * (1 - eSukuna) + 75 * separa).toFixed(2)}vw, 0, 0) scale(${golpe.toFixed(4)})`
        }
        tembloroso(paginaB.current, 14 * tramo(s, 133, 133.6, 134.2, 136.5), `scale(${(1 + 0.035 * suave(134, B.sale[0], s)).toFixed(4)})`)
      }

      // ---- la barra superior sobre el papel
      const cubre = (verA && entra > 0.6 && sale < 0.4) || papel > 0.5
      if (cubre !== invertida && cabecera.current) {
        invertida = cubre
        cabecera.current.style.mixBlendMode = cubre ? 'difference' : ''
      }

      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [activo, leerS, lienzo, cabecera])

  const oculto = { visibility: 'hidden' } as const

  return (
    <>
      {/* trama de manga sobre la escena entintada */}
      <Trama refEl={trama} />

      {/* 1. 伏魔御廚子 */}
      <div ref={capaA} aria-hidden className="pointer-events-none absolute inset-0 grid place-items-center" style={{ ...oculto, background: PAPEL }}>
        <div
          ref={paginaA}
          className="relative aspect-[1000/539] w-[min(94vw,calc(86svh*1000/539))] overflow-hidden border-[3px] border-black"
          style={{ background: PAPEL, isolation: 'isolate' }}
        >
          {cargar && (
            <img
              ref={imagenA}
              src="/manga/santuario.webp"
              alt=""
              width={1000}
              height={539}
              decoding="async"
              draggable={false}
              className="absolute inset-0 size-full object-cover mix-blend-multiply select-none"
            />
          )}
        </div>
        <Credito />
      </div>
      {/* los filos de los tajos: núcleo negro con borde blanco, como los cortes de la portada */}
      <svg ref={tajos} aria-hidden viewBox="0 0 100 100" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 size-full overflow-visible" style={oculto}>
        {[0, 1].map((i) => (
          <g key={i}>
            <line y1={-5} y2={105} stroke="#fff" strokeWidth={9} vectorEffect="non-scaling-stroke" opacity={0} />
            <line y1={-5} y2={105} stroke="#000" strokeWidth={4} vectorEffect="non-scaling-stroke" opacity={0} />
          </g>
        ))}
      </svg>

      {/* 2. 無量空処 */}
      <div ref={capaB} aria-hidden className="pointer-events-none absolute inset-0 grid place-items-center overflow-hidden" style={oculto}>
        <div ref={papelB} className="absolute inset-0" style={{ background: PAPEL, opacity: 0 }}>
          <Credito />
        </div>
        <div ref={paginaB} className="relative aspect-[1000/1064] h-[min(90svh,calc(94vw*1064/1000))]">
          {(
            [
              [ojo, `polygon(0 0, ${CANALETA[0]}% 0, ${CANALETA[1]}% 100%, 0 100%)`],
              [sukuna, `polygon(${CANALETA[0]}% 0, 100% 0, 100% 100%, ${CANALETA[1]}% 100%)`],
            ] as const
          ).map(([ref, recorte], i) => (
            <div
              key={i}
              ref={ref}
              className="absolute inset-0"
              style={{ clipPath: recorte, background: PAPEL, isolation: 'isolate', transform: `translate3d(${i ? 75 : -75}vw, 0, 0)` }}
            >
              {cargar && (
                <img
                  src="/manga/muryokusho.webp"
                  alt=""
                  width={1000}
                  height={1064}
                  decoding="async"
                  draggable={false}
                  className="absolute inset-0 size-full mix-blend-multiply select-none"
                />
              )}
            </div>
          ))}
        </div>
      </div>
    </>
  )
}
