// Zips extension/ for the Chrome Web Store and Firefox Add-ons: npm run build:extension
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync } from 'node:fs'

const { version } = JSON.parse(readFileSync('extension/manifest.json', 'utf8'))
const out = `dist-extension/eloholic-extension-${version}.zip`
mkdirSync('dist-extension', { recursive: true })
rmSync(out, { force: true })
execFileSync('zip', ['-r', '-X', `../${out}`, '.', '-x', '.*'], { cwd: 'extension', stdio: 'inherit' })
console.log(`wrote ${out}`)
