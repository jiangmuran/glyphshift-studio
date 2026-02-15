import type { Font } from 'opentype.js'

export const extractCandidateChars = (font: Font, limit: number): string[] => {
  const candidates = new Set<string>()

  for (let i = 0; i < font.glyphs.length; i += 1) {
    const glyph = font.glyphs.get(i)
    const codes = glyph.unicodes?.length
      ? glyph.unicodes
      : glyph.unicode
        ? [glyph.unicode]
        : []

    for (const code of codes) {
      if (!isCandidateCodePoint(code)) {
        continue
      }

      candidates.add(String.fromCodePoint(code))
      if (candidates.size >= limit) {
        return Array.from(candidates)
      }
    }
  }

  return Array.from(candidates)
}

export const getFontDisplayName = (font: Font): string => {
  const nameRecord = font.names.fullName || font.names.fontFamily || font.names.preferredFamily
  if (!nameRecord) {
    return 'Custom Font'
  }

  return nameRecord.en || nameRecord['en-US'] || Object.values(nameRecord)[0] || 'Custom Font'
}

const isCandidateCodePoint = (code: number): boolean => {
  if (code >= 0x4e00 && code <= 0x9fff) {
    return true
  }
  if (code >= 0x3400 && code <= 0x4dbf) {
    return true
  }
  if (code >= 0x20000 && code <= 0x2a6df) {
    return true
  }
  if (code >= 0x2a700 && code <= 0x2b73f) {
    return true
  }
  if (code >= 0x2b740 && code <= 0x2b81f) {
    return true
  }
  if (code >= 0x2b820 && code <= 0x2ceaf) {
    return true
  }
  if (code >= 0x2ceb0 && code <= 0x2ebef) {
    return true
  }
  return code >= 0x0021 && code <= 0x007e
}
