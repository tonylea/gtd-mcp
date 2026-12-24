import { readFileSync, writeFileSync } from 'node:fs';

export interface FormulaRelease {
  url: string;
  sha256: string;
}

const quotedSetting = (name: string) => new RegExp(`^(\\s*${name}\\s+)"[^"]*"`, 'gm');

function replaceOnlySetting(formula: string, name: string, value: string): string {
  const pattern = quotedSetting(name);
  const found = formula.match(pattern)?.length ?? 0;
  if (found !== 1) {
    throw new Error(`expected exactly one ${name} line in the formula, found ${found}`);
  }
  return formula.replace(pattern, (_line, prefix: string) => `${prefix}"${value}"`);
}

export function bumpFormula(formula: string, release: FormulaRelease): string {
  if (!/^https:\/\/\S+$/.test(release.url)) {
    throw new Error(`the tarball url must be https, got ${release.url}`);
  }
  if (!/^[0-9a-f]{64}$/.test(release.sha256)) {
    throw new Error(`the sha256 must be 64 lower-case hex digits, got ${release.sha256}`);
  }
  return replaceOnlySetting(replaceOnlySetting(formula, 'url', release.url), 'sha256', release.sha256);
}

if (import.meta.main) {
  const [formulaPath, url, sha256] = process.argv.slice(2);
  if (!formulaPath || !url || !sha256) {
    console.error('usage: node scripts/bumpHomebrewFormula.ts <formula.rb> <tarball url> <sha256>');
    process.exit(1);
  }
  writeFileSync(formulaPath, bumpFormula(readFileSync(formulaPath, 'utf8'), { url, sha256 }));
}
