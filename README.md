# GlyphShift Studio

GlyphShift Studio is a web-based glyph similarity lab. It loads TTF/OTF fonts, builds a glyph candidate pool, and replaces characters by visual similarity.

GlyphShift Studio 是一个网页端字形相似实验室：可加载 TTF/OTF 字库、构建候选字池，并根据字形相似度替换文本内容。

## Highlights / 亮点

- Local-only processing; text stays in your browser.
- Built-in HarmonyOS Sans and Noto families for instant demos.
- Three replacement modes with similarity threshold control.
- Detailed report with similarity score and hit count.
- Rare-glyph bias slider for uncommon CJK exploration.

- 全程本地处理，文本不离开浏览器。
- 内置 HarmonyOS Sans 与 Noto 字体，开箱即用。
- 三种替换模式，支持相似度阈值。
- 输出替换报告（相似度评分 + 命中次数）。
- 生僻字偏好滑块，探索不常见字形。

## Features / 功能

- Load built-in fonts or upload custom TTF/OTF files.
- Built-in HarmonyOS Sans and Noto families for quick demos.
- Three modes: sensitive word replacement, full replacement, random replacement.
- Local processing only; text stays in the browser.
- Replacement report with similarity scores and counts.
- Rare-glyph bias slider to favor uncommon CJK characters.

- 内置字体可直接使用，也可上传自定义 TTF/OTF。
- 内置 HarmonyOS Sans 与 Noto 字体，开箱即用。
- 三种模式：敏感词替换、全文替换、随机替换。
- 纯前端本地处理，文本不离开浏览器。
- 输出替换报告（相似度评分 + 命中次数）。
- 生僻字偏好滑块，用于倾向选择不常见字形。

## Modes / 模式

- Sensitive Replace: only characters in matched words are replaced.
- Full Replace: all eligible characters are replaced by similar glyphs.
- Random Replace: replace characters with a controllable ratio.

- 敏感词替换：只处理命中词表的字符。
- 全文替换：对所有可替换字符执行相似替换。
- 随机替换：按比例随机替换字符。

## Glyph Similarity Engine (GSE) / 字形相似引擎

The engine is implemented locally in the browser and focuses on explainable, fast similarity scoring.

- Load and parse TTF with `opentype.js`.
- Rasterize each glyph to a normalized canvas.
- Extract a custom fingerprint: dHash + edge orientation histogram.
- Rank similarity using weighted Hamming + cosine similarity.
- Optional tuning via similarity threshold and candidate pool size.

引擎完全在浏览器本地运行，强调可解释性与速度：

- 使用 `opentype.js` 解析字体字库。
- 将字形渲染到标准化画布。
- 提取自研指纹：dHash + 边缘方向直方图。
- 加权相似度评分（汉明距离 + 余弦相似度）。
- 通过阈值与候选池大小调节精度和性能。

## Intended Use / 应用对象

- Typography exploration and glyph similarity studies.
- Content obfuscation experiments for demo and research.
- Creative text transformations in design or writing.

- 字体排印与字形相似研究。
- 内容规避与替换策略的演示/实验。
- 设计与创作中的文字变形与风格化处理。

## Tech Stack / 技术栈

- React + Vite + TypeScript
- opentype.js
- Canvas 2D
- CSS (custom design system)

## Getting Started / 快速开始

```bash
npm install
npm run dev
```

Open the local URL shown in the terminal.

打开终端中提示的本地地址即可。

Build for production / 构建产物：

```bash
npm run build
```

## Usage / 使用流程

1. Choose a built-in font or upload your own TTF/OTF.
2. Paste text into the input area.
3. Pick a mode (Sensitive / Full / Random).
4. Adjust similarity threshold and candidate pool size.
5. Run replacement and review the report.

1. 选择内置字体或上传自定义 TTF/OTF。
2. 将文本粘贴到输入框。
3. 选择模式（敏感词 / 全文 / 随机）。
4. 调整相似度阈值与候选池大小。
5. 执行替换并查看报告。

## Data & Privacy / 数据与隐私

- All processing is done locally in the browser.
- No text is sent to any server by default.

- 所有处理都在浏览器本地完成。
- 默认不会向任何服务器发送文本。

## Notes / 说明

- HarmonyOS Sans is bundled locally; other built-ins are downloaded from public CDNs.
- For large fonts, consider lowering the candidate pool limit to speed up analysis.

- HarmonyOS Sans 本地内置，其它字体通过 CDN 运行时加载。
- 字库较大时可降低候选池大小以提升速度。
