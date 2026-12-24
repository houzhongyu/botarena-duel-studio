// BotArena Duel Studio — Make.fun submission entrypoint (Node 22, standard library only).
// Copies static game/ and screenshots/ into MAKEFUN_OUTPUT_DIR (or /output) and builds
// the canonical deterministic dossier.json via vendor/makefun-game.ts.

import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const REPO_ROOT = fileURLToPath(new URL('.', import.meta.url));
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const GATE_CAPS: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

function resetAndCopy(src: string, dest: string): void {
  if (existsSync(dest)) rmSync(dest, { recursive: true, force: true });
  mkdirSync(dest, { recursive: true });
  if (existsSync(src)) cpSync(src, dest, { recursive: true });
}

function buildSubmissionOutput(): void {
  const gameDir = join(REPO_ROOT, 'game');
  const shotsDir = join(REPO_ROOT, 'screenshots');
  if (!existsSync(join(gameDir, 'index.html'))) {
    throw new DossierError('game/index.html is missing');
  }
  if (!existsSync(shotsDir)) {
    throw new DossierError('screenshots/ directory is missing');
  }
  mkdirSync(OUTPUT_DIR, { recursive: true });
  resetAndCopy(gameDir, join(OUTPUT_DIR, 'game'));
  resetAndCopy(shotsDir, join(OUTPUT_DIR, 'screenshots'));
  const dossierJson = buildDossier(OUTPUT_DIR, GATE_CAPS);
  writeFileSync(join(OUTPUT_DIR, 'dossier.json'), dossierJson);
}

try {
  buildSubmissionOutput();
} catch (err) {
  if (err instanceof DossierError) {
    console.error(`BotArena dossier rejected (${err.limit ?? 'rule'}): ${err.message}`);
    process.exitCode = 1;
  } else {
    throw err;
  }
}
