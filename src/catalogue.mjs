import { readdir, readFile, stat } from 'node:fs/promises';
import { join, basename } from 'node:path';

import { parseModel } from './model.mjs';
import { analyzeJs } from './js-analysis.mjs';
import { analyzeCss } from './css-analysis.mjs';

async function exists(p) {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

async function readIfExists(p) {
  try {
    return await readFile(p, 'utf8');
  } catch {
    return null;
  }
}

/**
 * Loads one block folder into an analysed record.
 */
export async function loadBlock(dir) {
  const name = basename(dir);
  const jsPath = join(dir, `${name}.js`);
  const cssPath = join(dir, `${name}.css`);
  const modelPath = join(dir, `_${name}.json`);

  const [jsSource, cssSource, modelSource] = await Promise.all([
    readIfExists(jsPath),
    readIfExists(cssPath),
    readIfExists(modelPath),
  ]);

  const entries = await readdir(dir).catch(() => []);

  const block = {
    name,
    dir,
    files: {
      js: jsSource != null ? jsPath : null,
      css: cssSource != null ? cssPath : null,
      model: modelSource != null ? modelPath : null,
      all: entries,
    },
    sizes: {
      js: jsSource ? Buffer.byteLength(jsSource, 'utf8') : 0,
      css: cssSource ? Buffer.byteLength(cssSource, 'utf8') : 0,
    },
    js: jsSource ? analyzeJs(jsSource) : null,
    css: cssSource ? analyzeCss(cssSource, name) : null,
    model: null,
    modelParseError: null,
    sources: { js: jsSource, css: cssSource },
  };

  if (modelSource != null) {
    try {
      block.model = parseModel(JSON.parse(modelSource), name);
    } catch (err) {
      block.modelParseError = err.message;
    }
  }

  return block;
}

/**
 * Discovers every block folder under a blocks/ directory.
 * Accepts either the project root or the blocks directory itself.
 */
export async function loadCatalogue(rootPath) {
  let blocksDir = rootPath;
  if (basename(rootPath) !== 'blocks' && (await exists(join(rootPath, 'blocks')))) {
    blocksDir = join(rootPath, 'blocks');
  }

  const entries = await readdir(blocksDir, { withFileTypes: true });
  const dirs = entries
    .filter((e) => e.isDirectory() && !e.name.startsWith('.'))
    .map((e) => join(blocksDir, e.name))
    .sort();

  const blocks = await Promise.all(dirs.map(loadBlock));
  return { blocksDir, blocks };
}
