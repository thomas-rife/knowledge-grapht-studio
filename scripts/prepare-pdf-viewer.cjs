// Serve the installed PDF.js worker and font assets from this app, never a CDN.
const fs = require('node:fs');
const path = require('node:path');
const root = path.dirname(require.resolve('pdfjs-dist/package.json'));
const { version } = require('pdfjs-dist/package.json');
const output = path.join(__dirname, '../public/pdfjs', version);
fs.mkdirSync(output, { recursive: true });
fs.copyFileSync(path.join(root, 'build/pdf.worker.min.mjs'), path.join(output, 'pdf.worker.min.mjs'));
fs.copyFileSync(path.join(root, 'build/pdf.min.mjs'), path.join(output, 'pdf.min.mjs'));
for (const directory of ['cmaps', 'standard_fonts', 'wasm']) {
  fs.cpSync(path.join(root, directory), path.join(output, directory), { recursive: true });
}
