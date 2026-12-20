import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  bumpSemver,
  computeNextVersionCode,
  detectBumpFromCommits,
  formatSemver,
  isReleaseCommit,
  parseArgs,
  parseSemver,
} from '../scripts/version-apk.mjs';

describe('SemVer e versionamento automático do APK', () => {
  it('faz parse e formatação de versões SemVer válidas', () => {
    assert.deepEqual(parseSemver('1.2.3'), { major: 1, minor: 2, patch: 3 });
    assert.equal(formatSemver({ major: 2, minor: 0, patch: 5 }), '2.0.5');
    assert.throws(() => parseSemver('1.2'));
    assert.throws(() => parseSemver('v1.2.3'));
    assert.throws(() => parseSemver('invalid'));
  });

  it('incrementa major, minor, patch e none corretamente', () => {
    assert.equal(bumpSemver('1.4.2', 'patch'), '1.4.3');
    assert.equal(bumpSemver('1.4.2', 'minor'), '1.5.0');
    assert.equal(bumpSemver('1.4.2', 'major'), '2.0.0');
    assert.equal(bumpSemver('1.4.2', 'none'), '1.4.2');
    assert.throws(() => bumpSemver('1.4.2', 'alpha'));
  });

  it('identifica commits de release para ignorar no cálculo', () => {
    assert.equal(isReleaseCommit('chore(release): v1.2.0 [skip ci]'), true);
    assert.equal(isReleaseCommit('ci(release): bump apk version'), true);
    assert.equal(isReleaseCommit('chore: release 1.2.0'), true);
    assert.equal(isReleaseCommit('feat(charts): add chart colors'), false);
    assert.equal(isReleaseCommit('fix(ui): adjust spacing'), false);
  });

  it('detecta o tipo de bump via Conventional Commits', () => {
    assert.equal(detectBumpFromCommits([]), 'none');
    assert.equal(detectBumpFromCommits(['chore(release): v1.1.0 [skip ci]']), 'none');

    assert.equal(
      detectBumpFromCommits(['fix(ui): improve mobile layout', 'chore: tidy scripts']),
      'patch',
    );
    assert.equal(
      detectBumpFromCommits(['Adjust mobile KPI cards row']),
      'patch',
    );
    assert.equal(
      detectBumpFromCommits(['fix(ui): adjust padding', 'feat(charts): add category colors']),
      'minor',
    );
    assert.equal(
      detectBumpFromCommits(['feat!: redesign storage format', 'fix: minor bug']),
      'major',
    );
    assert.equal(
      detectBumpFromCommits([
        {
          subject: 'feat(sync): update pluggy payload',
          body: 'BREAKING CHANGE: old config format is no longer supported',
        },
      ]),
      'major',
    );
  });

  it('mantém versionCode Android sempre crescente', () => {
    assert.equal(
      computeNextVersionCode({ currentVersionCode: 1, buildNumber: 1, changed: true }),
      2,
    );
    assert.equal(
      computeNextVersionCode({ currentVersionCode: 2, buildNumber: 10, changed: true }),
      10,
    );
    assert.equal(
      computeNextVersionCode({ currentVersionCode: 5, buildNumber: 3, changed: true }),
      6,
    );
    assert.equal(
      computeNextVersionCode({ currentVersionCode: 5, buildNumber: 3, changed: false }),
      5,
    );
    assert.equal(
      computeNextVersionCode({ currentVersionCode: 5, buildNumber: 8, changed: false }),
      8,
    );
  });

  it('faz parse dos argumentos CLI', () => {
    const parsed = parseArgs(['--bump', 'minor', '--dry-run', '--build-number=12']);
    assert.equal(parsed.bump, 'minor');
    assert.equal(parsed.dryRun, true);
    assert.equal(parsed.buildNumber, '12');
    assert.throws(() => parseArgs(['--bump', 'beta']));
  });
});
