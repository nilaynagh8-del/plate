import sharp from 'sharp'
import { readFileSync } from 'fs'
const svg = readFileSync(new URL('./icon.svg', import.meta.url))
const out = (n) => new URL(`../public/${n}`, import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1')
const sizes = [['apple-touch-icon-180x180.png', 180], ['pwa-192x192.png', 192], ['pwa-512x512.png', 512], ['maskable-icon-512x512.png', 512], ['pwa-64x64.png', 64]]
for (const [n, s] of sizes) await sharp(svg, { density: 300 }).resize(s, s).png().toFile(out(n))
console.log('icons done')
