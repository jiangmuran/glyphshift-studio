import { useEffect, useMemo, useRef, useState } from 'react'
import opentype from 'opentype.js'
import type { Font } from 'opentype.js'
import './App.css'
import { createRasterizer, getFingerprint, similarityScore, type GlyphFingerprint } from './lib/glyph'
import { extractCandidateChars, getFontDisplayName } from './lib/font'
import { getTargetIndexes, parseWordList, type Mode } from './lib/text'

type FontOption = {
  id: string
  label: string
  url: string
}

type ReportRow = {
  original: string
  replacement: string
  score: number
  count: number
}

const BUILTIN_FONTS: FontOption[] = [
  {
    id: 'harmonyos-sans-medium',
    label: 'HarmonyOS Sans (Medium)',
    url: '/fonts/HarmonyOS_Sans_Medium.ttf',
  },
  {
    id: 'noto-sans-sc',
    label: 'Noto Sans SC (Regular)',
    url: 'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/notosanssc/NotoSansSC-Regular.ttf',
  },
  {
    id: 'noto-serif-sc',
    label: 'Noto Serif SC (Regular)',
    url: 'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/notoserifsc/NotoSerifSC-Regular.ttf',
  },
]

const DEFAULT_TEXT = 'Paste Chinese content here to test glyph similarity replacement.'

const App = () => {
  const [mode, setMode] = useState<Mode>('sensitive')
  const [inputText, setInputText] = useState(DEFAULT_TEXT)
  const [wordList, setWordList] = useState('')
  const [outputText, setOutputText] = useState('')
  const [reportRows, setReportRows] = useState<ReportRow[]>([])
  const [isProcessing, setIsProcessing] = useState(false)

  const [fontChoice, setFontChoice] = useState(BUILTIN_FONTS[0].id)
  const [uploadFile, setUploadFile] = useState<File | null>(null)
  const [fontFamily, setFontFamily] = useState('')
  const [fontLabel, setFontLabel] = useState('')
  const [fontStatus, setFontStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const [fontError, setFontError] = useState('')
  const [parsedFont, setParsedFont] = useState<Font | null>(null)

  const [candidateLimit, setCandidateLimit] = useState(1200)
  const [candidateChars, setCandidateChars] = useState<string[]>([])
  const [similarityThreshold, setSimilarityThreshold] = useState(0.78)
  const [randomRate, setRandomRate] = useState(0.12)

  const [stats, setStats] = useState({
    replaced: 0,
    unique: 0,
    candidates: 0,
    duration: 0,
    targets: 0,
  })

  const fingerprintCache = useRef<Map<string, GlyphFingerprint | null>>(new Map())

  const rasterizer = useMemo(() => {
    if (!fontFamily) {
      return null
    }
    return createRasterizer(fontFamily)
  }, [fontFamily])

  useEffect(() => {
    fingerprintCache.current.clear()
  }, [fontFamily])

  useEffect(() => {
    if (!parsedFont) {
      return
    }
    const candidates = extractCandidateChars(parsedFont, candidateLimit)
    setCandidateChars(candidates)
  }, [parsedFont, candidateLimit])

  useEffect(() => {
    const loadFont = async () => {
      setFontStatus('loading')
      setFontError('')

      try {
        let buffer: ArrayBuffer
        let label = ''

        if (fontChoice === 'upload') {
          if (!uploadFile) {
            setFontStatus('idle')
            return
          }
          buffer = await uploadFile.arrayBuffer()
          label = uploadFile.name
        } else {
          const option = BUILTIN_FONTS.find((item) => item.id === fontChoice)
          if (!option) {
            throw new Error('Font selection is invalid.')
          }
          const response = await fetch(option.url)
          if (!response.ok) {
            throw new Error('Font download failed.')
          }
          buffer = await response.arrayBuffer()
          label = option.label
        }

        const parsed = opentype.parse(buffer)
        setParsedFont(parsed)

        const faceName = `GlyphShift-${Date.now()}`
        const fontFace = new FontFace(faceName, buffer)
        await fontFace.load()
        document.fonts.add(fontFace)

        setFontFamily(faceName)
        setFontLabel(getFontDisplayName(parsed) || label)
        setFontStatus('ready')
      } catch (error) {
        setFontStatus('error')
        setFontError(error instanceof Error ? error.message : 'Font loading failed.')
      }
    }

    loadFont()
  }, [fontChoice, uploadFile])

  const handleReplace = () => {
    if (!rasterizer) {
      return
    }

    if (inputText.length === 0) {
      setOutputText('')
      setReportRows([])
      setStats({ replaced: 0, unique: 0, candidates: 0, duration: 0, targets: 0 })
      return
    }

    setIsProcessing(true)
    const start = performance.now()

    const textChars = Array.from(inputText)
    const words = parseWordList(wordList)
    const targetIndexes = getTargetIndexes(textChars, mode, words, randomRate)
    const targets = new Set<string>()

    targetIndexes.forEach((index) => {
      targets.add(textChars[index])
    })

    const allCandidates = Array.from(new Set([...candidateChars, ...targets]))
    const candidatePool = allCandidates
      .map((char) => ({ char, fp: getFingerprintCached(char) }))
      .filter((item): item is { char: string; fp: GlyphFingerprint } => Boolean(item.fp))
    const candidateByGroup = groupCandidates(candidatePool)

    const replaceMap = new Map<string, { char: string; score: number }>()

    targets.forEach((char) => {
      const baseFingerprint = getFingerprintCached(char)
      if (!baseFingerprint) {
        replaceMap.set(char, { char, score: 0 })
        return
      }

      let bestChar = char
      let bestScore = 0
      const group = getCharGroup(char)
      const pool = candidateByGroup.get(group) ?? candidatePool

      for (const candidate of pool) {
        if (candidate.char === char) {
          continue
        }

        const score = similarityScore(baseFingerprint, candidate.fp)
        if (score > bestScore) {
          bestScore = score
          bestChar = candidate.char
        }
      }

      if (bestScore < similarityThreshold) {
        replaceMap.set(char, { char, score: bestScore })
      } else {
        replaceMap.set(char, { char: bestChar, score: bestScore })
      }
    })

    const reportMap = new Map<string, ReportRow>()
    const resultChars = [...textChars]
    let replaced = 0

    targetIndexes.forEach((index) => {
      const original = textChars[index]
      const replacement = replaceMap.get(original)?.char ?? original
      const score = replaceMap.get(original)?.score ?? 0

      if (replacement !== original) {
        resultChars[index] = replacement
        replaced += 1

        const key = `${original}-${replacement}`
        const existing = reportMap.get(key)
        if (existing) {
          existing.count += 1
        } else {
          reportMap.set(key, { original, replacement, score, count: 1 })
        }
      }
    })

    const duration = performance.now() - start

    setOutputText(resultChars.join(''))
    setReportRows(Array.from(reportMap.values()).sort((a, b) => b.count - a.count).slice(0, 80))
    setStats({
      replaced,
      unique: reportMap.size,
      candidates: candidatePool.length,
      duration,
      targets: targets.size,
    })

    setIsProcessing(false)
  }

  const getFingerprintCached = (char: string): GlyphFingerprint | null => {
    const cached = fingerprintCache.current.get(char)
    if (cached !== undefined) {
      return cached
    }

    if (!rasterizer) {
      return null
    }

    const fingerprint = getFingerprint(char, rasterizer)
    fingerprintCache.current.set(char, fingerprint)
    return fingerprint
  }

  const handleCopy = async () => {
    if (!outputText) {
      return
    }
    try {
      await navigator.clipboard.writeText(outputText)
    } catch (error) {
      console.error(error)
    }
  }

  const handleExportReport = () => {
    if (reportRows.length === 0) {
      return
    }
    const payload = {
      generatedAt: new Date().toISOString(),
      font: activeFontLabel,
      mode,
      stats,
      report: reportRows,
    }
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'glyphshift-report.json'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const hasSensitiveMode = mode === 'sensitive'
  const activeFontLabel = fontLabel || (fontChoice === 'upload' ? 'Custom Upload' : 'Built-in')
  const canAnalyze = fontStatus === 'ready' && !isProcessing

  return (
    <div className="page">
      <header className="hero">
        <div className="hero-text">
          <p className="eyebrow">GlyphShift Studio</p>
          <h1>GlyphShift Studio</h1>
          <p className="lead">
            A glyph similarity lab for controlled character substitution. Load a TTF, choose a mode, and
            let the GSE engine find look-alike glyphs that preserve rhythm and spacing.
          </p>
          <div className="pill-row">
            <span className="pill">GSE Glyph Engine</span>
            <span className="pill">Local Processing</span>
            <span className="pill">CJK Ready</span>
          </div>
        </div>
        <div className="hero-panel">
          <div className="hero-panel-inner">
            <h2>Session Overview</h2>
            <div className="stat-grid">
              <div>
                <p className="stat-label">Replaced</p>
                <p className="stat-value">{stats.replaced}</p>
              </div>
              <div>
                <p className="stat-label">Unique Mappings</p>
                <p className="stat-value">{stats.unique}</p>
              </div>
              <div>
                <p className="stat-label">Candidates</p>
                <p className="stat-value">{stats.candidates}</p>
              </div>
              <div>
                <p className="stat-label">Targets</p>
                <p className="stat-value">{stats.targets}</p>
              </div>
              <div>
                <p className="stat-label">Runtime</p>
                <p className="stat-value">{stats.duration ? `${stats.duration.toFixed(0)}ms` : '--'}</p>
              </div>
              <div>
                <p className="stat-label">Font</p>
                <p className="stat-value">{activeFontLabel}</p>
              </div>
            </div>
          </div>
        </div>
      </header>

      <main className="main-grid">
        <section className="panel controls">
          <div className="panel-header">
            <h2>Control Deck</h2>
            <p>Configure the font source, matching engine, and substitution mode.</p>
          </div>

          <div className="control-group">
            <label htmlFor="font-select">Font Source</label>
            <select
              id="font-select"
              value={fontChoice}
              onChange={(event) => setFontChoice(event.target.value)}
            >
              {BUILTIN_FONTS.map((font) => (
                <option key={font.id} value={font.id}>
                  {font.label}
                </option>
              ))}
              <option value="upload">Upload TTF</option>
            </select>
            {fontChoice === 'upload' && (
              <input
                type="file"
                accept=".ttf,.otf"
                onChange={(event) => setUploadFile(event.target.files?.[0] ?? null)}
              />
            )}
            <div className="helper">
              Status: {fontStatus}
              {fontError ? ` - ${fontError}` : ''}
            </div>
          </div>

          <div className="control-group">
            <label>Font Preview</label>
            <div
              className="font-preview"
              style={{ fontFamily: fontFamily ? `"${fontFamily}", serif` : undefined }}
            >
              字形实验室 · HarmonyOS Sans 123 ABC
            </div>
          </div>

          <div className="control-group">
            <label>Mode</label>
            <div className="mode-toggle">
              <button
                type="button"
                className={mode === 'sensitive' ? 'active' : ''}
                onClick={() => setMode('sensitive')}
              >
                Sensitive Replace
              </button>
              <button
                type="button"
                className={mode === 'full' ? 'active' : ''}
                onClick={() => setMode('full')}
              >
                Full Replace
              </button>
              <button
                type="button"
                className={mode === 'random' ? 'active' : ''}
                onClick={() => setMode('random')}
              >
                Random Replace
              </button>
            </div>
          </div>

          {hasSensitiveMode && (
            <div className="control-group">
              <label htmlFor="word-list">Sensitive Word List</label>
              <textarea
                id="word-list"
                value={wordList}
                onChange={(event) => setWordList(event.target.value)}
                placeholder="One word per line"
                rows={5}
              />
              <div className="helper">Supports line breaks and commas.</div>
            </div>
          )}

          {mode === 'random' && (
            <div className="control-group">
              <label htmlFor="random-rate">Random Replacement Rate</label>
              <input
                id="random-rate"
                type="range"
                min={0.05}
                max={0.6}
                step={0.01}
                value={randomRate}
                onChange={(event) => setRandomRate(Number(event.target.value))}
              />
              <div className="helper">{Math.round(randomRate * 100)}% of eligible glyphs.</div>
            </div>
          )}

          <div className="control-group">
            <label htmlFor="threshold">Similarity Threshold</label>
            <input
              id="threshold"
              type="range"
              min={0.6}
              max={0.95}
              step={0.01}
              value={similarityThreshold}
              onChange={(event) => setSimilarityThreshold(Number(event.target.value))}
            />
            <div className="helper">Score ≥ {similarityThreshold.toFixed(2)} keeps replacements.</div>
          </div>

          <div className="control-group">
            <label htmlFor="candidate-limit">Candidate Pool Limit</label>
            <input
              id="candidate-limit"
              type="range"
              min={300}
              max={2000}
              step={50}
              value={candidateLimit}
              onChange={(event) => setCandidateLimit(Number(event.target.value))}
            />
            <div className="helper">{candidateChars.length} glyphs indexed from the font.</div>
          </div>

          <button type="button" className="primary" onClick={handleReplace} disabled={!canAnalyze}>
            {isProcessing ? 'Analyzing...' : 'Analyze & Replace'}
          </button>
        </section>

        <section className="panel workspace">
          <div className="panel-header row">
            <div>
              <h2>Workspace</h2>
              <p>Review the original text, apply replacements, and export the results.</p>
            </div>
            <div className="workspace-actions">
              <button type="button" className="ghost" onClick={() => setOutputText('')}>
                Clear Output
              </button>
              <button type="button" className="ghost" onClick={handleCopy}>
                Copy Output
              </button>
              <button type="button" className="ghost" onClick={handleExportReport}>
                Export Report
              </button>
            </div>
          </div>

          <div className="text-grid">
            <div className="text-card">
              <h3>Input</h3>
              <textarea
                value={inputText}
                onChange={(event) => setInputText(event.target.value)}
                placeholder="Paste or type content to analyze"
                rows={12}
                style={{ fontFamily: fontFamily ? `"${fontFamily}", serif` : undefined }}
              />
            </div>
            <div className="text-card">
              <h3>Output</h3>
              <textarea
                value={outputText}
                readOnly
                placeholder="Replacement results appear here"
                rows={12}
                style={{ fontFamily: fontFamily ? `"${fontFamily}", serif` : undefined }}
              />
            </div>
          </div>

          <div className="report">
            <div className="report-header">
              <h3>Replacement Report</h3>
              <span>{reportRows.length ? `${reportRows.length} mappings` : 'No replacements yet'}</span>
            </div>
            <div className="report-table">
              <div className="report-row report-head">
                <span>Original</span>
                <span>Replacement</span>
                <span>Similarity</span>
                <span>Count</span>
              </div>
              {reportRows.map((row) => (
                <div className="report-row" key={`${row.original}-${row.replacement}`}>
                  <span>{row.original}</span>
                  <span>{row.replacement}</span>
                  <span>{row.score.toFixed(2)}</span>
                  <span>{row.count}</span>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>

      <section className="showcase">
        <div className="info-card">
          <h3>Mode Guide</h3>
          <ul>
            <li>Sensitive: replace only matched words from your list.</li>
            <li>Full: scan every eligible glyph and swap by similarity.</li>
            <li>Random: apply a controllable distortion ratio.</li>
          </ul>
        </div>
        <div className="info-card">
          <h3>GSE Pipeline</h3>
          <ul>
            <li>Rasterize glyphs to a normalized canvas.</li>
            <li>Extract dHash + edge orientation fingerprint.</li>
            <li>Rank similarity with weighted scoring.</li>
          </ul>
        </div>
        <div className="info-card">
          <h3>Workflow Notes</h3>
          <ul>
            <li>Use higher thresholds for safer substitution.</li>
            <li>Limit candidate pools for faster runs.</li>
            <li>All processing stays in the browser.</li>
          </ul>
        </div>
      </section>

      <footer className="footer">
        <div>
          GlyphShift Studio runs locally in the browser. No text leaves your machine.
        </div>
        <div className="footer-meta">GSE v1.0 · Font source: {activeFontLabel}</div>
      </footer>
    </div>
  )
}

export default App

const getCharGroup = (char: string): 'cjk' | 'latin' | 'other' => {
  const code = char.codePointAt(0)
  if (!code) {
    return 'other'
  }
  if (
    (code >= 0x4e00 && code <= 0x9fff) ||
    (code >= 0x3400 && code <= 0x4dbf) ||
    (code >= 0x20000 && code <= 0x2a6df) ||
    (code >= 0x2a700 && code <= 0x2b73f) ||
    (code >= 0x2b740 && code <= 0x2b81f)
  ) {
    return 'cjk'
  }
  if ((code >= 0x0041 && code <= 0x005a) || (code >= 0x0061 && code <= 0x007a)) {
    return 'latin'
  }
  return 'other'
}

const groupCandidates = (
  candidates: { char: string; fp: GlyphFingerprint }[],
): Map<'cjk' | 'latin' | 'other', { char: string; fp: GlyphFingerprint }[]> => {
  const grouped = new Map<'cjk' | 'latin' | 'other', { char: string; fp: GlyphFingerprint }[]>()
  candidates.forEach((candidate) => {
    const group = getCharGroup(candidate.char)
    const existing = grouped.get(group) ?? []
    existing.push(candidate)
    grouped.set(group, existing)
  })
  return grouped
}
