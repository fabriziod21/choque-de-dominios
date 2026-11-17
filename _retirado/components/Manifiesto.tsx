import { useRef } from 'react'
import { motion, useScroll, useTransform, type MotionValue } from 'motion/react'
import { useMovimientoReducido } from '@/hooks/usePreferencias'
import { RELICARIO, numero } from '@/lib/escena'
import { cn } from '@/lib/utils'

/*
  Lo primero que aparece al salir del vacío: una frase que se enciende palabra por palabra
  a medida que bajas, sobre el mismo negro en el que terminó el Infinito.
*/

type Estilo = 'cursiva' | 'sukuna' | 'gojo'
const FRASE: [string, Estilo?][] = [
  ['Lo que viste arriba no es un video. Es una escena de Blender que tu navegador dibuja'],
  ['en vivo:', 'cursiva'],
  [`${numero(RELICARIO.gaussianas)} manchas de luz que, juntas, son`],
  ['Sukuna', 'sukuna'],
  ['y'],
  ['Gojo', 'gojo'],
  ['a un instante de chocar.'],
]
const PALABRAS = FRASE.flatMap(([t, e]) => t.split(' ').map((w) => ({ w, e })))

export function Manifiesto() {
  const frase = useRef<HTMLParagraphElement>(null)
  const quieto = useMovimientoReducido()
  const { scrollYProgress } = useScroll({ target: frase, offset: ['start 0.85', 'end 0.45'] })

  return (
    <section aria-label="Qué estás viendo" className="relative mx-auto max-w-6xl px-5 pt-[24svh] pb-[16svh] sm:px-8">
      <p className="etiqueta mb-10 flex items-center gap-3 text-muted-foreground">
        <span aria-hidden className="h-px w-10 bg-foreground/25" />
        Qué estás viendo
      </p>
      <p ref={frase} className="font-display text-[clamp(2.1rem,5.4vw,4.9rem)] leading-[1.03] tracking-[-0.012em] text-pretty">
        {PALABRAS.map((p, i) => (
          <Palabra key={i} texto={p.w} estilo={p.e} progreso={scrollYProgress} desde={i / PALABRAS.length} hasta={(i + 1.5) / PALABRAS.length} quieto={quieto} />
        ))}
      </p>
    </section>
  )
}

function Palabra({ texto, estilo, progreso, desde, hasta, quieto }: { texto: string; estilo?: Estilo; progreso: MotionValue<number>; desde: number; hasta: number; quieto: boolean }) {
  const opacidad = useTransform(progreso, [desde, Math.min(1, hasta)], [0.12, 1])
  return (
    <>
      <motion.span
        style={quieto ? undefined : { opacity: opacidad }}
        className={cn(estilo && 'italic', estilo === 'sukuna' && 'text-sukuna', estilo === 'gojo' && 'text-gojo')}
      >
        {texto}
      </motion.span>{' '}
    </>
  )
}
