import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const srcRendererDir = path.join(rootDir, 'src', 'renderer');
const distRendererDir = path.join(rootDir, 'dist', 'renderer');

function copyRecursive(src, dest) {
  if (!fs.existsSync(src)) return;
  const stat = fs.statSync(src);

  if (stat.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      copyRecursive(path.join(src, entry), path.join(dest, entry));
    }
    return;
  }

  if (src.endsWith('.ts')) {
    return;
  }

  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
}

copyRecursive(srcRendererDir, distRendererDir);
console.log('[build] Renderer static assets copied to dist/renderer');

if (fs.existsSync('assets/icon.png')) {
  fs.mkdirSync('dist/renderer', { recursive: true });
  fs.copyFileSync('assets/icon.png', 'dist/renderer/icon.png');
}