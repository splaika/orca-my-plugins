// Writes the cover of the web page, out/index.html, from three sections of the README (What this
// is, How it works, Getting started), beside the reference TypeDoc wrote to out/reference/. Then
// checks that nothing in out/ names a folder of the machine that built it.
import MarkdownIt from 'markdown-it'
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = fileURLToPath(new URL('.', import.meta.url))
const ROOT = join(HERE, '..')
const OUT = join(HERE, 'out')
const REPO = 'https://github.com/moilolon/orca-obsidian-notes'
const CATALOG = 'https://github.com/stablyai/orca-community-plugins'
const SECTIONS = ['What this is', 'How it works', 'Getting started']

const readme = readFileSync(join(ROOT, 'README.md'), 'utf8').replace(/\r\n/g, '\n')
const tagline = readme.match(/^\*\*(.+)\*\*$/m)?.[1] ?? ''

/** A section of the README, from its `##` heading to the next rule or heading. */
function section(title) {
  const lines = readme.split('\n')
  const start = lines.findIndex((line) => line.startsWith('## ') && line.endsWith(title))
  if (start < 0) throw new Error(`README has no section "${title}"`)
  const end = lines.findIndex((line, i) => i > start && (line === '---' || line.startsWith('## ')))
  return { title: lines[start].slice(3), body: lines.slice(start + 1, end < 0 ? undefined : end).join('\n').trim() }
}

const md = new MarkdownIt({ html: false, linkify: false })
// A link to a file of the repository points at it on GitHub
md.core.ruler.push('repo_links', (state) => {
  for (const token of state.tokens.flatMap((t) => t.children ?? [])) {
    const href = token.type === 'link_open' && token.attrGet('href')
    if (href && !/^(https?:|mailto:|#)/.test(href)) token.attrSet('href', `${REPO}/blob/main/${href.replace(/^\.\//, '')}`)
  }
})

const escape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const body = SECTIONS.map(section).map((s) => `<section>\n<h2>${escape(s.title)}</h2>\n${md.render(s.body)}</section>`).join('\n')

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Obsidian Notes for Orca</title>
<meta name="description" content="${escape(tagline)}">
<link rel="icon" href="icon.png">
<link rel="stylesheet" href="style.css">
</head>
<body>
<header>
<h1><img src="icon.png" alt="" width="44" height="44"> Obsidian Notes for Orca</h1>
<p class="tagline">${escape(tagline)}</p>
<nav>
<a class="primary" href="reference/">Code reference</a>
<a href="${CATALOG}">Orca community catalog</a>
<a href="${REPO}">GitHub</a>
</nav>
<img class="cover" src="cover.png" alt="The plugin's name next to a side panel showing a note: its tags, sections with color bands, an image and the notes linking to it">
</header>
<main>
${body}
</main>
<footer><a href="https://moilolon.com">moilolon.com</a> · <a href="https://github.com/moilolon">@moilolon</a></footer>
</body>
</html>
`

mkdirSync(OUT, { recursive: true })
writeFileSync(join(OUT, 'index.html'), html)
copyFileSync(join(HERE, 'style.css'), join(OUT, 'style.css'))
for (const image of ['icon.png', 'cover.png']) copyFileSync(join(ROOT, 'assets', image), join(OUT, image))

// Nothing of the machine that built it: no absolute path of a user, a checkout or a worktree
const LEAKS = [/\b[A-Za-z]:[\/]+(Users|Developer|home)\b/i, /\/(home|Users)\/[\w.-]+\//, /\/runner\/work\//, /\.claude[\/]worktrees/, /AppData[\/]/i, /file:\/\//]
const found = []
for (const entry of readdirSync(OUT, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile() || !/\.(html|js|css|json|txt|svg)$/.test(entry.name)) continue
  const file = join(entry.parentPath, entry.name)
  const text = readFileSync(file, 'utf8')
  for (const leak of LEAKS) if (leak.test(text)) found.push(`${file.slice(OUT.length + 1)}: ${leak}`)
}
if (found.length) {
  console.error(`Local paths in the site:\n${found.join('\n')}`)
  process.exit(1)
}
console.log(`Site written to ${OUT.slice(ROOT.length + 1)}`)
