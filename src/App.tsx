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

const DEFAULT_TEXT = '在这里粘贴中文内容，体验字形相似替换。'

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
  const [useFullCandidates, setUseFullCandidates] = useState(true)
  const [candidateChars, setCandidateChars] = useState<string[]>([])
  const [similarityThreshold, setSimilarityThreshold] = useState(0.78)
  const [randomRate, setRandomRate] = useState(0.12)
  const [rareBias, setRareBias] = useState(0.18)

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
    const limit = useFullCandidates ? parsedFont.glyphs.length : candidateLimit
    const candidates = extractCandidateChars(parsedFont, limit)
    setCandidateChars(candidates)
  }, [parsedFont, candidateLimit, useFullCandidates])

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
      let bestBaseScore = 0
      const group = getCharGroup(char)
      const pool = candidateByGroup.get(group) ?? candidatePool

      for (const candidate of pool) {
        if (candidate.char === char) {
          continue
        }

        const baseScore = similarityScore(baseFingerprint, candidate.fp)
        const weightedScore = Math.min(1, baseScore + rareBias * getRareBonus(candidate.char))
        if (weightedScore > bestScore) {
          bestScore = weightedScore
          bestBaseScore = baseScore
          bestChar = candidate.char
        }
      }

      if (bestBaseScore < similarityThreshold) {
        replaceMap.set(char, { char, score: bestBaseScore })
      } else {
        replaceMap.set(char, { char: bestChar, score: bestBaseScore })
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
          <p className="eyebrow">字形实验室</p>
          <h1>GlyphShift Studio 字形实验室</h1>
          <p className="lead">
            专注字形相似替换的本地实验室：加载 TTF 字库、选择替换模式，让 GSE 引擎找到视觉上接近的字形，
            在不打乱节奏的前提下完成替换。
          </p>
          <div className="pill-row">
            <span className="pill">GSE 字形引擎</span>
            <span className="pill">本地处理</span>
            <span className="pill">中文优先</span>
          </div>
        </div>
        <div className="hero-panel">
          <div className="hero-panel-inner">
            <h2>会话概览</h2>
            <div className="stat-grid">
              <div>
                <p className="stat-label">替换数量</p>
                <p className="stat-value">{stats.replaced}</p>
              </div>
              <div>
                <p className="stat-label">映射组合</p>
                <p className="stat-value">{stats.unique}</p>
              </div>
              <div>
                <p className="stat-label">候选字数</p>
                <p className="stat-value">{stats.candidates}</p>
              </div>
              <div>
                <p className="stat-label">目标字数</p>
                <p className="stat-value">{stats.targets}</p>
              </div>
              <div>
                <p className="stat-label">运行耗时</p>
                <p className="stat-value">{stats.duration ? `${stats.duration.toFixed(0)}ms` : '--'}</p>
              </div>
              <div>
                <p className="stat-label">字体</p>
                <p className="stat-value">{activeFontLabel}</p>
              </div>
            </div>
          </div>
        </div>
      </header>

      <main className="main-grid">
        <section className="panel controls">
          <div className="panel-header">
            <h2>控制面板</h2>
            <p>设置字体来源、匹配引擎与替换模式。</p>
          </div>

          <div className="control-group">
            <label htmlFor="font-select">字体来源</label>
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
              <option value="upload">上传 TTF</option>
            </select>
            {fontChoice === 'upload' && (
              <input
                type="file"
                accept=".ttf,.otf"
                onChange={(event) => setUploadFile(event.target.files?.[0] ?? null)}
              />
            )}
            <div className="helper">
              状态: {fontStatus}
              {fontError ? ` - ${fontError}` : ''}
            </div>
          </div>

          <div className="control-group">
            <label>字体预览</label>
            <div
              className="font-preview"
              style={{ fontFamily: fontFamily ? `"${fontFamily}", serif` : undefined }}
            >
              字形实验室 · HarmonyOS Sans 123 ABC
            </div>
          </div>

          <div className="control-group">
            <label>模式</label>
            <div className="mode-toggle">
              <button
                type="button"
                className={mode === 'sensitive' ? 'active' : ''}
                onClick={() => setMode('sensitive')}
              >
                敏感词替换
              </button>
              <button
                type="button"
                className={mode === 'full' ? 'active' : ''}
                onClick={() => setMode('full')}
              >
                全文替换
              </button>
              <button
                type="button"
                className={mode === 'random' ? 'active' : ''}
                onClick={() => setMode('random')}
              >
                随机替换
              </button>
            </div>
          </div>

          {hasSensitiveMode && (
            <div className="control-group">
              <label htmlFor="word-list">敏感词列表</label>
              <textarea
                id="word-list"
                value={wordList}
                onChange={(event) => setWordList(event.target.value)}
                placeholder="每行一个词"
                rows={5}
              />
              <div className="helper">支持换行与逗号分隔。</div>
            </div>
          )}

          {mode === 'random' && (
            <div className="control-group">
              <label htmlFor="random-rate">随机替换比例</label>
              <input
                id="random-rate"
                type="range"
                min={0.05}
                max={0.6}
                step={0.01}
                value={randomRate}
                onChange={(event) => setRandomRate(Number(event.target.value))}
              />
              <div className="helper">替换约 {Math.round(randomRate * 100)}% 的可替换字符。</div>
            </div>
          )}

          <div className="control-group">
            <label htmlFor="threshold">相似度阈值</label>
            <input
              id="threshold"
              type="range"
              min={0.6}
              max={0.95}
              step={0.01}
              value={similarityThreshold}
              onChange={(event) => setSimilarityThreshold(Number(event.target.value))}
            />
            <div className="helper">分数 ≥ {similarityThreshold.toFixed(2)} 才会替换。</div>
          </div>

          <div className="control-group">
            <label htmlFor="rare-bias">生僻字偏好</label>
            <input
              id="rare-bias"
              type="range"
              min={0}
              max={0.35}
              step={0.01}
              value={rareBias}
              onChange={(event) => setRareBias(Number(event.target.value))}
            />
            <div className="helper">当前偏好 {rareBias.toFixed(2)}，越高越倾向选择生僻字。</div>
          </div>

          <div className="control-group">
            <label htmlFor="candidate-limit">候选池上限</label>
            <input
              id="candidate-limit"
              type="range"
              min={300}
              max={6000}
              step={50}
              value={candidateLimit}
              onChange={(event) => setCandidateLimit(Number(event.target.value))}
              disabled={useFullCandidates}
            />
            <div className="helper">当前索引 {candidateChars.length} 个字形。</div>
            <label className="inline-check">
              <input
                type="checkbox"
                checked={useFullCandidates}
                onChange={(event) => setUseFullCandidates(event.target.checked)}
              />
              使用完整字库作为候选池
            </label>
          </div>

          <button type="button" className="primary" onClick={handleReplace} disabled={!canAnalyze}>
            {isProcessing ? '分析中...' : '开始替换'}
          </button>
        </section>

        <section className="panel workspace">
          <div className="panel-header row">
            <div>
              <h2>工作区</h2>
              <p>查看原文、输出结果，并导出替换报告。</p>
            </div>
            <div className="workspace-actions">
              <button type="button" className="ghost" onClick={() => setOutputText('')}>
                清空结果
              </button>
              <button type="button" className="ghost" onClick={handleCopy}>
                复制结果
              </button>
              <button type="button" className="ghost" onClick={handleExportReport}>
                导出报告
              </button>
            </div>
          </div>

          <div className="text-grid">
            <div className="text-card">
              <h3>输入</h3>
              <textarea
                value={inputText}
                onChange={(event) => setInputText(event.target.value)}
                placeholder="输入或粘贴内容进行分析"
                rows={12}
                style={{ fontFamily: fontFamily ? `"${fontFamily}", serif` : undefined }}
              />
            </div>
            <div className="text-card">
              <h3>输出</h3>
              <textarea
                value={outputText}
                readOnly
                placeholder="替换结果会显示在这里"
                rows={12}
                style={{ fontFamily: fontFamily ? `"${fontFamily}", serif` : undefined }}
              />
            </div>
          </div>

          <div className="report">
            <div className="report-header">
              <h3>替换报告</h3>
              <span>{reportRows.length ? `${reportRows.length} 条映射` : '暂无替换'}</span>
            </div>
            <div className="report-table">
              <div className="report-row report-head">
                <span>原字</span>
                <span>替换字</span>
                <span>相似度</span>
                <span>次数</span>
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
          <h3>模式说明</h3>
          <ul>
            <li>敏感词：只替换命中词表的字符。</li>
            <li>全文：扫描所有可替换字符并匹配相似字。</li>
            <li>随机：按比例随机替换，适合展示效果。</li>
          </ul>
        </div>
        <div className="info-card">
          <h3>GSE 流程</h3>
          <ul>
            <li>将字形渲染到标准化画布。</li>
            <li>提取 dHash 与边缘方向指纹。</li>
            <li>加权评分排序最相似字形。</li>
          </ul>
        </div>
        <div className="info-card">
          <h3>使用建议</h3>
          <ul>
            <li>阈值越高，替换越谨慎。</li>
            <li>候选池越小，速度越快。</li>
            <li>所有处理仅在本地完成。</li>
          </ul>
        </div>
      </section>

      <footer className="footer">
        <div>
          GlyphShift Studio 在浏览器本地运行，文本不会离开你的设备。
        </div>
        <div className="footer-meta">GSE v1.0 · 字体来源: {activeFontLabel}</div>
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
    (code >= 0x2b740 && code <= 0x2b81f) ||
    (code >= 0x2b820 && code <= 0x2ceaf) ||
    (code >= 0x2ceb0 && code <= 0x2ebef)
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

const getRareBonus = (char: string): number => {
  const code = char.codePointAt(0)
  if (!code) {
    return 0
  }
  if (code >= 0x20000) {
    return 1
  }
  if (code >= 0x3400 && code <= 0x4dbf) {
    return 0.4
  }
  return 0
}
