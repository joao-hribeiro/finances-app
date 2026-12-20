#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)$/;
const VALID_BUMPS = new Set(['auto', 'major', 'minor', 'patch', 'none']);
const RELEASE_COMMIT_RE = /^(?:chore|ci)\(release\):|^chore:\s*release\b/i;
const BREAKING_HEADER_RE = /^[a-z]+(?:\([^)]+\))?!:/i;
const BREAKING_BODY_RE = /^BREAKING[ -]CHANGE:/m;
const FEAT_HEADER_RE = /^feat(?:\([^)]+\))?:/i;

export function parseSemver(version) {
  const match = String(version ?? '').trim().match(SEMVER_RE);
  if (!match) {
    throw new Error(`Invalid SemVer version: "${version}". Expected format MAJOR.MINOR.PATCH.`);
  }
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
  };
}

export function formatSemver({ major, minor, patch }) {
  return `${major}.${minor}.${patch}`;
}

export function bumpSemver(version, bumpType) {
  const parsed = parseSemver(version);
  switch (bumpType) {
    case 'major':
      return formatSemver({ major: parsed.major + 1, minor: 0, patch: 0 });
    case 'minor':
      return formatSemver({ major: parsed.major, minor: parsed.minor + 1, patch: 0 });
    case 'patch':
      return formatSemver({ major: parsed.major, minor: parsed.minor, patch: parsed.patch + 1 });
    case 'none':
      return formatSemver(parsed);
    default:
      throw new Error(`Unsupported bump type: "${bumpType}".`);
  }
}

export function isReleaseCommit(subject) {
  return RELEASE_COMMIT_RE.test(String(subject ?? '').trim());
}

function normalizeCommit(entry) {
  if (typeof entry === 'string') {
    const [subject, ...rest] = entry.split(/\r?\n/);
    return {
      subject: (subject ?? '').trim(),
      body: rest.join('\n').trim(),
    };
  }
  return {
    subject: String(entry?.subject ?? '').trim(),
    body: String(entry?.body ?? '').trim(),
  };
}

export function detectBumpFromCommits(commits) {
  const relevant = commits
    .map(normalizeCommit)
    .filter((c) => c.subject.length > 0 && !isReleaseCommit(c.subject));

  if (relevant.length === 0) {
    return 'none';
  }

  let hasMinor = false;

  for (const commit of relevant) {
    if (
      BREAKING_HEADER_RE.test(commit.subject) ||
      BREAKING_BODY_RE.test(commit.subject) ||
      BREAKING_BODY_RE.test(commit.body)
    ) {
      return 'major';
    }
    if (FEAT_HEADER_RE.test(commit.subject)) {
      hasMinor = true;
    }
  }

  return hasMinor ? 'minor' : 'patch';
}

export function computeNextVersionCode({ currentVersionCode = 1, buildNumber = null, changed = false }) {
  const current = Number.isInteger(Number(currentVersionCode)) && Number(currentVersionCode) >= 1
    ? Number(currentVersionCode)
    : 1;
  const parsedBuild = buildNumber !== null && buildNumber !== undefined && buildNumber !== ''
    ? Number(buildNumber)
    : NaN;
  const hasValidBuild = Number.isInteger(parsedBuild) && parsedBuild >= 1;

  if (changed) {
    return hasValidBuild ? Math.max(current + 1, parsedBuild) : current + 1;
  }
  return hasValidBuild ? Math.max(current, parsedBuild) : current;
}

export function parseArgs(argv) {
  const options = {
    bump: 'auto',
    dryRun: false,
    buildNumber: null,
    githubOutput: process.env.GITHUB_OUTPUT || null,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') {
      options.dryRun = true;
    } else if (arg === '--help' || arg === '-h') {
      options.help = true;
    } else if (arg === '--bump') {
      options.bump = String(argv[++i] ?? '').trim().toLowerCase();
    } else if (arg.startsWith('--bump=')) {
      options.bump = arg.slice('--bump='.length).trim().toLowerCase();
    } else if (arg === '--build-number') {
      options.buildNumber = argv[++i] ?? null;
    } else if (arg.startsWith('--build-number=')) {
      options.buildNumber = arg.slice('--build-number='.length);
    } else if (arg === '--github-output') {
      options.githubOutput = argv[++i] ?? null;
    } else if (arg.startsWith('--github-output=')) {
      options.githubOutput = arg.slice('--github-output='.length);
    } else {
      throw new Error(`Unknown argument: "${arg}". Use --help for usage.`);
    }
  }

  if (!VALID_BUMPS.has(options.bump)) {
    throw new Error(
      `Invalid --bump value: "${options.bump}". Expected one of: ${[...VALID_BUMPS].join(', ')}.`,
    );
  }

  return options;
}

function runGit(args, cwd) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

export function getLatestSemverTag(cwd = process.cwd()) {
  const output = runGit(['tag', '-l', 'v*', '--sort=-v:refname'], cwd);
  if (!output) return null;
  const tags = output.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  for (const tag of tags) {
    if (SEMVER_RE.test(tag.slice(1))) {
      return tag;
    }
  }
  return null;
}

export function getCommitsSinceTag(tag, cwd = process.cwd()) {
  const args = ['log'];
  if (tag) {
    args.push(`${tag}..HEAD`);
  }
  args.push('--pretty=format:%s%x1f%b%x1e');

  const raw = runGit(args, cwd);
  if (!raw) return [];

  return raw
    .split('\x1e')
    .map((chunk) => chunk.trim())
    .filter(Boolean)
    .map((chunk) => {
      const [subject, body = ''] = chunk.split('\x1f');
      return {
        subject: subject.trim(),
        body: body.trim(),
      };
    });
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function writeJson(filePath, data) {
  fs.writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
}

function appendGithubOutput(filePath, outputs) {
  if (!filePath) return;
  const lines = Object.entries(outputs).map(([key, value]) => `${key}=${value}`);
  fs.appendFileSync(filePath, `${lines.join('\n')}\n`, 'utf8');
}

function printUsage() {
  console.log(`Usage: node scripts/version-apk.mjs [options]

Options:
  --bump <mode>           auto | major | minor | patch | none (default: auto)
  --build-number <n>      Optional CI build number for monotonic Android versionCode
  --dry-run               Compute and print the next version without modifying files
  --github-output <path>  File path to append GitHub Actions outputs (default: $GITHUB_OUTPUT)
  -h, --help              Show this help message
`);
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    printUsage();
    return;
  }

  const rootDir = process.cwd();
  const packageJsonPath = path.join(rootDir, 'package.json');
  const packageLockPath = path.join(rootDir, 'package-lock.json');
  const appJsonPath = path.join(rootDir, 'app.json');

  const pkg = readJson(packageJsonPath);
  const app = readJson(appJsonPath);

  const currentVersion = pkg.version || app.expo?.version || '1.0.0';
  parseSemver(currentVersion);

  const currentVersionCode = Number(app.expo?.android?.versionCode ?? 1);
  const latestTag = getLatestSemverTag(rootDir);
  const commits = getCommitsSinceTag(latestTag, rootDir);

  const resolvedBump = options.bump === 'auto'
    ? detectBumpFromCommits(commits)
    : options.bump;

  const nextVersion = bumpSemver(currentVersion, resolvedBump);
  const versionChanged = nextVersion !== currentVersion;
  const nextVersionCode = computeNextVersionCode({
    currentVersionCode,
    buildNumber: options.buildNumber,
    changed: versionChanged,
  });
  const versionCodeChanged = nextVersionCode !== currentVersionCode;
  const changed = versionChanged || versionCodeChanged;
  const tag = `v${nextVersion}`;

  if (!options.dryRun && changed) {
    pkg.version = nextVersion;
    writeJson(packageJsonPath, pkg);

    if (fs.existsSync(packageLockPath)) {
      const lock = readJson(packageLockPath);
      lock.version = nextVersion;
      if (lock.packages && lock.packages['']) {
        lock.packages[''].version = nextVersion;
      }
      writeJson(packageLockPath, lock);
    }

    app.expo = app.expo || {};
    app.expo.version = nextVersion;
    app.expo.android = app.expo.android || {};
    app.expo.android.versionCode = nextVersionCode;
    writeJson(appJsonPath, app);
  }

  const result = {
    previous_version: currentVersion,
    app_version: nextVersion,
    tag,
    bump: resolvedBump,
    previous_version_code: currentVersionCode,
    version_code: nextVersionCode,
    latest_tag: latestTag || 'none',
    commit_count: commits.filter((c) => !isReleaseCommit(c.subject)).length,
    changed: String(changed),
    dry_run: String(options.dryRun),
  };

  appendGithubOutput(options.githubOutput, {
    previous_version: result.previous_version,
    app_version: result.app_version,
    tag: result.tag,
    bump: result.bump,
    version_code: result.version_code,
    latest_tag: result.latest_tag,
    changed: result.changed,
  });

  const action = options.dryRun ? '[dry-run]' : changed ? '[updated]' : '[unchanged]';
  console.log(
    `${action} ${currentVersion} -> ${nextVersion} (${resolvedBump}) | versionCode ${currentVersionCode} -> ${nextVersionCode} | base tag: ${result.latest_tag} | commits: ${result.commit_count}`,
  );
}

const isEntrypoint = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isEntrypoint) {
  try {
    main();
  } catch (error) {
    console.error(`version-apk error: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}
