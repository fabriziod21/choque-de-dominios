import { motion } from 'motion/react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

const SALIDA = [0.16, 1, 0.3, 1] as const

/** Aparece suave al entrar en pantalla (respeta prefers-reduced-motion vía MotionConfig). */
export function Revelar({ children, retraso = 0, className }: { children: ReactNode; retraso?: number; className?: string }) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 24 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-10% 0px' }}
      transition={{ duration: 0.9, delay: retraso, ease: SALIDA }}
    >
      {children}
    </motion.div>
  )
}

/** Una palabra (o línea) que sube desde detrás de una máscara. `alCargar` la anima al montar en vez de al verse. */
export function Mascara({ children, retraso = 0, alCargar = false, className }: { children: ReactNode; retraso?: number; alCargar?: boolean; className?: string }) {
  const disparo = alCargar ? { animate: { y: '0%' } } : { whileInView: { y: '0%' }, viewport: { once: true, margin: '-8% 0px' } }
  return (
    <span className={cn('-mb-[0.14em] inline-block overflow-hidden pb-[0.14em] align-bottom', className)}>
      <motion.span className="inline-block" initial={{ y: '108%' }} {...disparo} transition={{ duration: 1.1, delay: retraso, ease: SALIDA }}>
        {children}
      </motion.span>
    </span>
  )
}

/**
  Titular revelado palabra por palabra. `*así*` marca palabras en cursiva.
  Ej.: "Una cámara que da *dos vueltas* en espiral"
*/
export function Titular({
  texto,
  as: Tag = 'h2',
  id,
  className,
  retraso = 0,
  alCargar = false,
}: {
  texto: string
  as?: 'h1' | 'h2' | 'h3' | 'p'
  id?: string
  className?: string
  retraso?: number
  alCargar?: boolean
}) {
  const palabras: { t: string; cursiva: boolean }[] = []
  for (const trozo of texto.split(/(\*[^*]+\*)/).filter(Boolean)) {
    const cursiva = trozo.startsWith('*')
    for (const t of trozo.replaceAll('*', '').split(/\s+/).filter(Boolean)) palabras.push({ t, cursiva })
  }
  return (
    <Tag id={id} className={className}>
      {palabras.map((p, i) => (
        <span key={i}>
          <Mascara retraso={retraso + i * 0.045} alCargar={alCargar}>
            {p.cursiva ? <em className="italic">{p.t}</em> : p.t}
          </Mascara>{' '}
        </span>
      ))}
    </Tag>
  )
}

/** Encabezado de sección: índice + etiqueta en mono, titular serif grande, bajada en Geist. `marca` = "01 · La captura". */
export function Encabezado({ marca, titulo, children, className }: { marca: string; titulo: string; children?: ReactNode; className?: string }) {
  const [indice, etiqueta] = marca.includes('·') ? marca.split('·').map((s) => s.trim()) : ['', marca]
  return (
    <div className={cn('max-w-3xl', className)}>
      <Revelar>
        <p className="etiqueta mb-7 flex items-center gap-3 text-muted-foreground">
          {indice && <span className="text-foreground">{indice}</span>}
          <span aria-hidden className="h-px w-10 bg-foreground/25" />
          {etiqueta}
        </p>
      </Revelar>
      <Titular texto={titulo} className="font-display text-[clamp(2.6rem,5.4vw,4.75rem)] leading-[0.98] tracking-[-0.015em] text-balance" />
      {children && (
        <Revelar retraso={0.15}>
          <div className="mt-7 max-w-xl text-[1.05rem] leading-relaxed text-pretty text-muted-foreground">{children}</div>
        </Revelar>
      )}
    </div>
  )
}
