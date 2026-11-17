import { ArrowUp } from 'lucide-react'
import { Revelar } from '@/components/Revelar'

/*
  El cierre después del corte: nada de fiesta. Sigue el mismo negro en que termina el final y deja,
  en voz baja, la frase de Gojo. Debajo, el crédito y el aviso. "Volver a empezar" sube a la portada
  (y la rueda gira hacia atrás).
*/

export function Pie() {
  return (
    <footer className="relative flex min-h-[85svh] flex-col bg-black">
      <div className="flex flex-1 flex-col items-center justify-center px-5 py-24 text-center">
        <Revelar>
          <p lang="ja" className="font-kanji text-[clamp(1rem,1.6vw,1.35rem)] tracking-[0.35em] text-foreground/45">
            大丈夫、僕最強だから
          </p>
        </Revelar>
        <Revelar retraso={0.25}>
          <p className="mt-6 font-display text-[clamp(2rem,4.2vw,3.6rem)] leading-tight text-foreground/90 italic">
            «Tranquilos. Soy el más fuerte.»
          </p>
        </Revelar>
        <Revelar retraso={0.5}>
          <p className="etiqueta mt-7 text-foreground/40">
            Gojo Satoru · <span lang="ja" className="font-kanji tracking-[0.25em]">五条悟</span>
          </p>
        </Revelar>
      </div>

      <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-5 pb-[max(2rem,env(safe-area-inset-bottom))] text-xs text-foreground/40 sm:flex-row sm:items-center sm:justify-between sm:px-8">
        <p>
          Fan art de Jujutsu Kaisen por Fabrizio Díaz. Sin fines comerciales. Jujutsu Kaisen y sus personajes © Gege Akutami / Shueisha.
          Trazos de los kanji:{' '}
          <a href="https://kanjivg.tagaini.net" target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-foreground/70">
            KanjiVG
          </a>{' '}
          (CC BY-SA 3.0).
        </p>
        <a href="#inicio" className="etiqueta flex shrink-0 items-center gap-2 rounded-sm text-foreground/55 transition-colors hover:text-foreground">
          <ArrowUp className="size-3.5" aria-hidden />
          Volver a empezar
        </a>
      </div>
    </footer>
  )
}
