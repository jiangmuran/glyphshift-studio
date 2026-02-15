export type Mode = 'sensitive' | 'full' | 'random'

export const parseWordList = (input: string): string[] => {
  return Array.from(
    new Set(
      input
        .split(/\r?\n|,|;|\s{2,}/g)
        .map((word) => word.trim())
        .filter((word) => word.length > 0),
    ),
  )
}

export const getTargetIndexes = (
  textChars: string[],
  mode: Mode,
  words: string[],
  randomRate: number,
): Set<number> => {
  const indexes = new Set<number>()

  if (mode === 'sensitive') {
    if (words.length === 0) {
      return indexes
    }

    for (const word of words) {
      const wordChars = Array.from(word)
      if (wordChars.length === 0) {
        continue
      }

      for (let i = 0; i <= textChars.length - wordChars.length; i += 1) {
        let match = true
        for (let j = 0; j < wordChars.length; j += 1) {
          if (textChars[i + j] !== wordChars[j]) {
            match = false
            break
          }
        }
        if (match) {
          for (let j = 0; j < wordChars.length; j += 1) {
            indexes.add(i + j)
          }
        }
      }
    }
    return indexes
  }

  if (mode === 'random') {
    for (let i = 0; i < textChars.length; i += 1) {
      if (isReplaceable(textChars[i]) && Math.random() < randomRate) {
        indexes.add(i)
      }
    }
    return indexes
  }

  for (let i = 0; i < textChars.length; i += 1) {
    if (isReplaceable(textChars[i])) {
      indexes.add(i)
    }
  }

  return indexes
}

const isReplaceable = (char: string): boolean => {
  return char.trim().length > 0
}
