import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { bumpFormula } from '../scripts/bumpHomebrewFormula.ts';

const oldSha = 'a'.repeat(64);
const newSha = 'b'.repeat(64);
const newUrl = 'https://github.com/tonylea/gtd-mcp/releases/download/v0.2.0/gtd-0.2.0.tgz';

const formula = (url: string, sha256: string) => `class GtdMcp < Formula
  desc "MCP server for GTD in OmniFocus"
  homepage "https://github.com/tonylea/gtd-mcp"
  url "${url}"
  sha256 "${sha256}"
  license "MIT"

  depends_on "node"

  def install
    system "npm", "install", *std_npm_args
    bin.install_symlink libexec.glob("bin/*")
  end
end
`;

const released = formula('https://github.com/tonylea/gtd-mcp/releases/download/v0.1.0/gtd-0.1.0.tgz', oldSha);

test('points the formula at the new tarball and leaves every other line as it was', () => {
  assert.equal(bumpFormula(released, { url: newUrl, sha256: newSha }), formula(newUrl, newSha));
});

test('refuses a formula without exactly one url and one sha256 line', () => {
  const withoutUrl = released.replace(/^ {2}url .*\n/m, '');
  const withResource = released.replace('  license', `  resource "extra" do\n    sha256 "${oldSha}"\n  end\n  license`);

  assert.throws(() => bumpFormula(withoutUrl, { url: newUrl, sha256: newSha }), /exactly one url line.*found 0/);
  assert.throws(() => bumpFormula(withResource, { url: newUrl, sha256: newSha }), /exactly one sha256 line.*found 2/);
});

test('refuses a checksum that is not 64 lower-case hex digits, and a url that is not https', () => {
  assert.throws(() => bumpFormula(released, { url: newUrl, sha256: 'B'.repeat(64) }), /sha256/);
  assert.throws(() => bumpFormula(released, { url: newUrl, sha256: 'b'.repeat(63) }), /sha256/);
  assert.throws(() => bumpFormula(released, { url: 'http://example.invalid/gtd-0.2.0.tgz', sha256: newSha }), /https/);
});

const script = join(import.meta.dirname, '..', 'scripts', 'bumpHomebrewFormula.ts');

test('rewrites the formula file named on the command line', () => {
  const formulaPath = join(mkdtempSync(join(tmpdir(), 'formula-')), 'gtd-mcp.rb');
  writeFileSync(formulaPath, released);

  execFileSync(process.execPath, [script, formulaPath, newUrl, newSha]);

  assert.equal(readFileSync(formulaPath, 'utf8'), formula(newUrl, newSha));
});

test('exits non-zero, naming the file, when the formula file does not exist', () => {
  const formulaPath = join(mkdtempSync(join(tmpdir(), 'formula-')), 'gtd-mcp.rb');

  assert.throws(() => execFileSync(process.execPath, [script, formulaPath, newUrl, newSha], { stdio: 'pipe' }), /gtd-mcp\.rb/);
});

test('exits non-zero when an argument is missing', () => {
  assert.throws(() => execFileSync(process.execPath, [script, 'gtd-mcp.rb', newUrl], { stdio: 'pipe' }), /usage/);
});
