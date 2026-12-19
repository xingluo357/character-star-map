import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const template = readFileSync(join(here, 'index.template.html'), 'utf8');
const css = readFileSync(join(here, 'src', 'style.css'), 'utf8');
const js = readFileSync(join(here, 'src', 'app.js'), 'utf8');
const pdfLib = readFileSync(join(here, 'src', 'vendor', 'html-to-image.js'), 'utf8');

if (js.includes('</script>')) {
  throw new Error('app.js must not contain a literal closing script tag');
}
if (pdfLib.includes('</script>')) {
  throw new Error('PDF library must not contain a literal closing script tag');
}

const html = template
  .replace('/*__STYLE__*/', () => css)
  .replace('/*__PDF_LIB__*/', () => pdfLib)
  .replace('/*__SCRIPT__*/', () => js);

writeFileSync(join(here, 'index.html'), html, 'utf8');
console.log(`Built index.html (${(Buffer.byteLength(html, 'utf8') / 1024).toFixed(1)} KB)`);
