// Is the published site exactly what was tested? node scripts/published.mjs <folder> [address]
// GitHub Pages takes a moment to change, so it keeps trying for five minutes.
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const [folder, site = 'https://joaodiniscosta.github.io/akhet/'] = process.argv.slice(2);
const files = readdirSync(folder, { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile())
  .map((f) => relative(folder, join(f.parentPath, f.name)).split(sep).join('/'));
if (!files.includes('index.html')) throw new Error(`There is no page in ${folder}`);

const differs = async (file) => {
  try {
    const url = new URL(file, site);
    url.searchParams.set('fresh', Date.now()); // not an old copy
    const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
    if (!response.ok) return `${file}: ${response.status}`;
    return Buffer.from(await response.arrayBuffer()).equals(readFileSync(join(folder, file)))
      ? null
      : `${file}: differs`;
  } catch (e) {
    return `${file}: ${e.message}`;
  }
};
for (let left = 20; ; left--) {
  const wrong = [];
  for (let i = 0; i < files.length; i += 20)
    wrong.push(...(await Promise.all(files.slice(i, i + 20).map(differs))).filter(Boolean));
  if (!wrong.length) break;
  if (!left) {
    console.error(`${wrong.length} of ${files.length} files aren't what was tested:\n${wrong.join('\n')}`);
    process.exit(1);
  }
  await new Promise((r) => setTimeout(r, 15000));
}
console.log(`All ${files.length} files at ${site} are the ones that were tested`);
