// node generar_trazos.mjs <carpeta_svg> <salida.ts>
// Extrae, en orden de escritura, los trazos (atributo d) de los SVG de KanjiVG y escribe un módulo TS.
import fs from 'node:fs'
import path from 'node:path'

const [dir, salida] = process.argv.slice(2)
const KANJI = ['伏', '魔', '御', '廚', '子', '領', '域', '展', '開']
const hex = (k) => k.codePointAt(0).toString(16).padStart(5, '0')

const datos = {}
for (const k of KANJI) {
  const svg = fs.readFileSync(path.join(dir, `${hex(k)}.svg`), 'utf8')
  const trazos = []
  const re = /<path[^>]*id="kvg:[0-9a-f]+-s(\d+)"[^>]*\sd="([^"]+)"/g
  let m
  while ((m = re.exec(svg))) trazos.push([Number(m[1]), m[2]])
  trazos.sort((a, b) => a[0] - b[0])
  for (const [, d] of trazos) if (!/^[MmCcSsLlHhVvZz0-9.,\-\s]+$/.test(d)) throw new Error(`trazo raro en ${k}: ${d}`)
  datos[k] = trazos.map(([, d]) => d)
  console.log(k, trazos.length, 'trazos')
}

const cuerpo = `/*
  Trazos de kanji en orden de escritura, de KanjiVG (https://kanjivg.tagaini.net),
  © Ulrich Apel, licencia Creative Commons Attribution-Share Alike 3.0.
  Cada trazo es un camino SVG en una caja de 109 × 109. Generado por scripts_kanji/generar_trazos.mjs.
*/

export const TRAZOS: Record<string, string[]> = ${JSON.stringify(datos, null, 2)}
`
fs.writeFileSync(salida, cuerpo)
console.log('escrito', salida)
