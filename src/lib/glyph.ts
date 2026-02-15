export type GlyphFingerprint = {
  hash: Uint8Array
  edge: Float32Array
  ink: number
}

export type RasterizeResult = {
  gray: Float32Array
  width: number
  height: number
  ink: number
}

export type Rasterizer = (char: string) => RasterizeResult | null

const DEFAULT_SIZE = 64

export const createRasterizer = (fontFamily: string, size = DEFAULT_SIZE): Rasterizer => {
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d', { willReadFrequently: true })

  if (!ctx) {
    throw new Error('Canvas 2D context is unavailable.')
  }

  return (char: string) => {
    ctx.clearRect(0, 0, size, size)
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, size, size)

    const fontSize = size * 0.82
    ctx.fillStyle = '#000000'
    ctx.textAlign = 'left'
    ctx.textBaseline = 'alphabetic'
    ctx.font = `${fontSize}px "${fontFamily}"`

    const metrics = ctx.measureText(char)
    const textWidth = metrics.actualBoundingBoxLeft + metrics.actualBoundingBoxRight
    const textHeight = metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent
    const x = (size - textWidth) / 2 - metrics.actualBoundingBoxLeft
    const y = (size + textHeight) / 2 - metrics.actualBoundingBoxDescent

    ctx.fillText(char, x, y)

    const image = ctx.getImageData(0, 0, size, size)
    const gray = new Float32Array(size * size)
    let ink = 0

    for (let i = 0; i < image.data.length; i += 4) {
      const r = image.data[i]
      const g = image.data[i + 1]
      const b = image.data[i + 2]
      const value = 0.2126 * r + 0.7152 * g + 0.0722 * b
      gray[i / 4] = value
      ink += 255 - value
    }

    if (ink < size * size * 3) {
      return null
    }

    return { gray, width: size, height: size, ink }
  }
}

export const getFingerprint = (char: string, rasterizer: Rasterizer): GlyphFingerprint | null => {
  const raster = rasterizer(char)
  if (!raster) {
    return null
  }

  const hash = computeDHash(raster.gray, raster.width, raster.height)
  const edge = computeEdgeHistogram(raster.gray, raster.width, raster.height, 8)

  return { hash, edge, ink: raster.ink }
}

export const similarityScore = (a: GlyphFingerprint, b: GlyphFingerprint): number => {
  const hashSimilarity = 1 - hammingDistance(a.hash, b.hash) / a.hash.length
  const edgeSimilarity = cosineSimilarity(a.edge, b.edge)
  return 0.6 * hashSimilarity + 0.4 * edgeSimilarity
}

const computeDHash = (gray: Float32Array, width: number, height: number): Uint8Array => {
  const targetWidth = 9
  const targetHeight = 8
  const samples = new Float32Array(targetWidth * targetHeight)

  for (let y = 0; y < targetHeight; y += 1) {
    for (let x = 0; x < targetWidth; x += 1) {
      const srcX = Math.min(width - 1, Math.floor((x + 0.5) * (width / targetWidth)))
      const srcY = Math.min(height - 1, Math.floor((y + 0.5) * (height / targetHeight)))
      samples[y * targetWidth + x] = gray[srcY * width + srcX]
    }
  }

  const hash = new Uint8Array(64)
  let index = 0

  for (let y = 0; y < targetHeight; y += 1) {
    for (let x = 0; x < targetWidth - 1; x += 1) {
      const left = samples[y * targetWidth + x]
      const right = samples[y * targetWidth + x + 1]
      hash[index] = left > right ? 1 : 0
      index += 1
    }
  }

  return hash
}

const computeEdgeHistogram = (
  gray: Float32Array,
  width: number,
  height: number,
  bins: number,
): Float32Array => {
  const histogram = new Float32Array(bins)

  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const idx = y * width + x
      const gx =
        -gray[idx - width - 1] +
        gray[idx - width + 1] +
        -2 * gray[idx - 1] +
        2 * gray[idx + 1] +
        -gray[idx + width - 1] +
        gray[idx + width + 1]

      const gy =
        -gray[idx - width - 1] +
        -2 * gray[idx - width] +
        -gray[idx - width + 1] +
        gray[idx + width - 1] +
        2 * gray[idx + width] +
        gray[idx + width + 1]

      const magnitude = Math.sqrt(gx * gx + gy * gy)
      if (magnitude === 0) {
        continue
      }

      let angle = Math.atan2(gy, gx)
      if (angle < 0) {
        angle += Math.PI * 2
      }

      const bin = Math.min(bins - 1, Math.floor((angle / (Math.PI * 2)) * bins))
      histogram[bin] += magnitude
    }
  }

  let sum = 0
  for (let i = 0; i < histogram.length; i += 1) {
    sum += histogram[i]
  }

  if (sum > 0) {
    for (let i = 0; i < histogram.length; i += 1) {
      histogram[i] /= sum
    }
  }

  return histogram
}

const hammingDistance = (a: Uint8Array, b: Uint8Array): number => {
  let diff = 0
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) {
      diff += 1
    }
  }
  return diff
}

const cosineSimilarity = (a: Float32Array, b: Float32Array): number => {
  let dot = 0
  let magA = 0
  let magB = 0

  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i]
    magA += a[i] * a[i]
    magB += b[i] * b[i]
  }

  if (magA === 0 || magB === 0) {
    return 0
  }

  return dot / (Math.sqrt(magA) * Math.sqrt(magB))
}
