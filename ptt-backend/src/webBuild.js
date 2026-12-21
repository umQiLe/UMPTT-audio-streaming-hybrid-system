const fs = require('node:fs');
const path = require('node:path');

const output = path.resolve(__dirname, '../../ptt-frontend/dist');
const publicFiles = ['index.html', 'logo.png', 'vad-processor.js'];

// Only expose files in the Vite build. An unrelated file in the output
// directory must never become accessible through the classroom server.
function buildFiles(directory = output) {
  try {
    const manifest = JSON.parse(fs.readFileSync(path.join(directory, 'build-manifest.json'), 'utf8'));
    if (!manifest['index.html']?.isEntry) return null;
    const assets = new Set();
    for (const entry of Object.values(manifest)) {
      for (const name of [entry.file, ...(entry.css || []), ...(entry.assets || [])]) {
        if (publicFiles.includes(name)) continue;
        if (typeof name !== 'string' || !/^assets\/[\w. -]+\.(?:js|css|png|gif|svg|jpe?g|webp|woff2?)$/.test(name)) return null;
        assets.add(name);
      }
    }
    const files = new Set([...publicFiles, ...assets]);
    for (const file of files) {
      const stat = fs.statSync(path.join(directory, file));
      if (!stat.isFile() || !stat.size) return null;
    }
    return files;
  } catch {
    return null;
  }
}
module.exports = { buildFiles, output };
