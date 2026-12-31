/**
 * Journey QA originals stay outside the repo.
 * MOVE_QUOTE_CHECK_FIXTURE_DIR selects the directory that holds the four PDFs and SHA256SUMS.
 * Hash-check the manifest before any extraction. Do not generate stand-ins.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { extractEstimateFromFile } from './extract-upload';
import { resolveAnswersForAnalysis } from './paste-parse';
import { DEFAULT_ANSWERS } from './types';

const FIXTURE_DIR = process.env.MOVE_QUOTE_CHECK_FIXTURE_DIR;

type ManifestEntry = { hash: string; name: string };

function readManifest(dir: string): ManifestEntry[] {
  const manifestPath = join(dir, 'SHA256SUMS');
  const text = readFileSync(manifestPath, 'utf8').replace(/^\uFEFF/, '');
  const entries: ManifestEntry[] = [];
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const match = trimmed.match(/^([a-fA-F0-9]{64})\s+\*?(.+)$/);
    assert.ok(match, `Unreadable SHA256SUMS line: ${line}`);
    entries.push({ hash: match[1].toLowerCase(), name: match[2].trim() });
  }
  return entries;
}

function sha256(filePath: string): string {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex');
}

test(
  'Journey QA original fixtures match their manifest and extract as specified',
  {
    skip: FIXTURE_DIR
      ? false
      : 'Set MOVE_QUOTE_CHECK_FIXTURE_DIR to the directory that holds the four original PDFs and SHA256SUMS',
  },
  async () => {
  if (!FIXTURE_DIR) return;
  const names = readdirSync(FIXTURE_DIR);
  const manifest = readManifest(FIXTURE_DIR);
  const pdfs = names.filter((name) => name.toLowerCase().endsWith('.pdf'));
  assert.equal(manifest.length, 4, 'SHA256SUMS must list the four original fixtures');
  assert.equal(pdfs.length, 4, 'The fixture directory must contain exactly four PDFs');
  const listed = manifest.map((entry) => entry.name).sort();
  assert.deepEqual(listed, [...pdfs].sort());

  const verified: Array<{ name: string; hash: string; bytes: Buffer }> = [];
  for (const entry of manifest) {
    const filePath = join(FIXTURE_DIR, entry.name);
    const info = statSync(filePath);
    assert.equal(info.isFile(), true);
    const hash = sha256(filePath);
    assert.equal(hash, entry.hash, `${entry.name} SHA-256 does not match SHA256SUMS`);
    verified.push({ name: entry.name, hash, bytes: readFileSync(filePath) });
  }

  let readable = 0;
  let unreadable = 0;
  for (const fixture of verified) {
    const copy = new Uint8Array(fixture.bytes.byteLength);
    copy.set(fixture.bytes);
    const result = await extractEstimateFromFile(
      new File([copy], fixture.name, { type: 'application/pdf' })
    );
    const lowerName = fixture.name.toLowerCase();
    const expectsFailure = /sign|image|scan/.test(lowerName);
    const expectsRead = /libre|pymupdf|office|text|estimate/.test(lowerName);
    console.log(
      JSON.stringify({
        file: fixture.name,
        sha256: fixture.hash,
        ok: result.ok,
        quality: result.quality,
        chars: result.text.length,
      })
    );
    if (expectsFailure || (!expectsRead && !/American Van Lines/i.test(result.text))) {
      unreadable += 1;
      assert.equal(result.ok, false, fixture.name);
      assert.equal(result.quality === 'high' || result.quality === 'medium', false);
      assert.doesNotMatch(result.text, /American Van Lines/i);
      assert.doesNotMatch(result.text, /5,200|5200/);
      continue;
    }
    readable += 1;
    assert.equal(result.ok, true, fixture.name);
    assert.match(result.text, /American Van Lines/);
    assert.match(result.text, /614506/);
    assert.match(result.text, /5,200|5200/);
    assert.match(result.text, /520/);
    assert.match(result.text, /1,100|1100/);
    assert.match(result.text, /7,700|7700/);
    assert.match(result.text, /binding/i);
    assert.match(result.text, /card/i);
    const resolved = resolveAnswersForAnalysis(DEFAULT_ANSWERS, result.text);
    assert.equal(resolved.answers.companyName, 'American Van Lines');
    assert.equal(resolved.answers.usdot, '614506');
    assert.equal(resolved.answers.estimatedTotal, '5200');
    assert.equal(resolved.answers.depositAmount, '520');
    assert.equal(resolved.answers.estimateCubicFeet, '1100');
    assert.equal(resolved.answers.estimateWeightLbs, '7700');
    assert.equal(resolved.answers.estimateType, 'binding');
    assert.equal(resolved.answers.paymentMethod, 'card');
  }
  assert.equal(readable, 2);
  assert.equal(unreadable, 2);
});
