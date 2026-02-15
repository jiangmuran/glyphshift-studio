declare module 'opentype.js' {
  export type Glyph = {
    unicode?: number
    unicodes?: number[]
  }

  export type FontNames = Record<string, Record<string, string> | undefined>

  export type Font = {
    glyphs: {
      length: number
      get: (index: number) => Glyph
    }
    names: FontNames
  }

  export function parse(buffer: ArrayBuffer): Font

  const opentype: {
    parse: typeof parse
  }

  export default opentype
}
