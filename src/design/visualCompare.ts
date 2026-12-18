/**
 * Image-to-UI visual comparison (DES-8).
 *
 * Compares source and rendered PNGs at the same viewport. Layout is the
 * dominant metric: edge distribution plus content occupancy across a grid.
 * Colour uses a foreground-weighted palette histogram, type uses edge
 * projection profiles, and spacing uses foreground projection profiles.
 */
import { readFileSync } from 'node:fs'

import { decodePng, type RgbaImage } from './png.js'

export interface MatchScores {
  /** Structural layout similarity, 0..100. Target >= 85. */
  layout: number
  /** Palette / colour similarity, 0..100. */
  colour: number
  /** Typographic rhythm similarity, 0..100. */
  type: number
  /** Spacing / whitespace similarity, 0..100. */
  spacing: number
  /** Weighted summary, 0..100. */
  overall: number
}

function luminance(data: Uint8Array, offset: number): number {
  return 0.2126 * data[offset]! + 0.7152 * data[offset + 1]! + 0.0722 * data[offset + 2]!
}

function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0
  let normA = 0
  let normB = 0
  for (let i = 0; i < a.length; i++) {
    dot += a[i]! * b[i]!
    normA += a[i]! * a[i]!
    normB += b[i]! * b[i]!
  }
  if (normA === 0 && normB === 0) return 100
  if (normA === 0 || normB === 0) return 0
  return (dot / Math.sqrt(normA * normB)) * 100
}

interface Features {
  width: number
  height: number
  edge: Uint8Array
  foreground: Uint8Array
  edgeRows: number[]
  edgeCols: number[]
  fgRows: number[]
  fgCols: number[]
  palette: number[]
  background: [number, number, number]
}

function extractFeatures(image: RgbaImage): Features {
  const { width, height, data } = image
  const gray = new Float32Array(width * height)
  const background: [number, number, number] = [
    data[0] ?? 255,
    data[1] ?? 255,
    data[2] ?? 255,
  ]
  const foreground = new Uint8Array(width * height)
  let bgOffset = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x
      const offset = p * 4
      gray[p] = luminance(data, offset)
      if (p === 0) bgOffset = offset
    }
  }
  const bgR = data[bgOffset]!
  const bgG = data[bgOffset + 1]!
  const bgB = data[bgOffset + 2]!
  for (let p = 0; p < width * height; p++) {
    const offset = p * 4
    const diff =
      Math.abs(data[offset]! - bgR) +
      Math.abs(data[offset + 1]! - bgG) +
      Math.abs(data[offset + 2]! - bgB)
    if (diff > 24) foreground[p] = 1
  }

  const edge = new Uint8Array(width * height)
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const p = y * width + x
      const tl = gray[p - width - 1]!
      const tc = gray[p - width]!
      const tr = gray[p - width + 1]!
      const ml = gray[p - 1]!
      const mr = gray[p + 1]!
      const bl = gray[p + width - 1]!
      const bc = gray[p + width]!
      const br = gray[p + width + 1]!
      const gx = -tl + tr - 2 * ml + 2 * mr - bl + br
      const gy = -tl - 2 * tc - tr + bl + 2 * bc + br
      if (Math.abs(gx) + Math.abs(gy) > 110) edge[p] = 1
    }
  }

  const edgeRows = new Array<number>(height).fill(0)
  const edgeCols = new Array<number>(width).fill(0)
  const fgRows = new Array<number>(height).fill(0)
  const fgCols = new Array<number>(width).fill(0)
  const palette = new Array<number>(16 * 16 * 16).fill(0)

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x
      if (edge[p]) {
        edgeRows[y] += 1
        edgeCols[x] += 1
      }
      if (foreground[p]) {
        fgRows[y] += 1
        fgCols[x] += 1
        const offset = p * 4
        const r = data[offset]! >> 4
        const g = data[offset + 1]! >> 4
        const b = data[offset + 2]! >> 4
        palette[(r << 8) | (g << 4) | b]! += 3
      } else {
        const offset = p * 4
        const r = data[offset]! >> 4
        const g = data[offset + 1]! >> 4
        const b = data[offset + 2]! >> 4
        palette[(r << 8) | (g << 4) | b]! += 1
      }
    }
  }

  return {
    width,
    height,
    edge,
    foreground,
    edgeRows,
    edgeCols,
    fgRows,
    fgCols,
    palette,
    background,
  }
}

function gridFeatures(features: Features, kind: 'edge' | 'foreground', cols = 40, rows = 25) {
  const vector = new Array<number>(cols * rows).fill(0)
  const cellW = features.width / cols
  const cellH = features.height / rows
  const source = kind === 'edge' ? features.edge : features.foreground
  for (let y = 0; y < features.height; y++) {
    const gy = Math.min(rows - 1, Math.floor(y / cellH))
    for (let x = 0; x < features.width; x++) {
      if (!source[y * features.width + x]) continue
      const gx = Math.min(cols - 1, Math.floor(x / cellW))
      vector[gy * cols + gx]! += 1
    }
  }
  const cellArea = cellW * cellH
  return vector.map((value) => value / Math.max(1, cellArea))
}

function profileSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length) return 0
  return cosineSimilarity(a, b)
}

export function compareImages(source: RgbaImage, rendered: RgbaImage): MatchScores {
  if (source.width !== rendered.width || source.height !== rendered.height) {
    throw new Error(
      `Image dimensions differ: source ${source.width}x${source.height}, rendered ${rendered.width}x${rendered.height}`,
    )
  }
  const a = extractFeatures(source)
  const b = extractFeatures(rendered)

  const edgeSim = cosineSimilarity(
    gridFeatures(a, 'edge'),
    gridFeatures(b, 'edge'),
  )
  const occupancySim = cosineSimilarity(
    gridFeatures(a, 'foreground'),
    gridFeatures(b, 'foreground'),
  )
  const layout = 0.55 * edgeSim + 0.45 * occupancySim

  const colour = cosineSimilarity(a.palette, b.palette)
  const type =
    0.6 * profileSimilarity(a.edgeRows, b.edgeRows) +
    0.4 * profileSimilarity(a.edgeCols, b.edgeCols)
  const spacing =
    0.5 * profileSimilarity(a.fgRows, b.fgRows) + 0.5 * profileSimilarity(a.fgCols, b.fgCols)

  const overall = 0.5 * layout + 0.2 * colour + 0.15 * type + 0.15 * spacing
  const round1 = (value: number) => Math.round(Math.max(0, Math.min(100, value)) * 10) / 10
  return {
    layout: round1(layout),
    colour: round1(colour),
    type: round1(type),
    spacing: round1(spacing),
    overall: round1(overall),
  }
}

export function comparePngFiles(sourceFile: string, renderedFile: string): MatchScores {
  const source = decodePng(readFileSync(sourceFile))
  const rendered = decodePng(readFileSync(renderedFile))
  return compareImages(source, rendered)
}
