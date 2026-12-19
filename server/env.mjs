import fs from 'node:fs';
import path from 'node:path';

/**
 * Loads KEY=VALUE entries from <rootDir>/.env into process.env
 * without overriding variables that are already defined in the environment.
 */
export function loadDotEnv(rootDir) {
  const envPath = path.join(rootDir, '.env');
  if (!fs.existsSync(envPath)) return false;

  let content = '';
  try {
    content = fs.readFileSync(envPath, 'utf8');
  } catch {
    return false;
  }

  const lines = content.split(/\r?\n/);
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    const eqIdx = trimmed.indexOf('=');
    if (eqIdx <= 0) continue;

    let key = trimmed.slice(0, eqIdx).trim();
    if (key.startsWith('export ')) {
      key = key.slice(7).trim();
    }
    if (!key || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;

    let value = trimmed.slice(eqIdx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1);
    } else {
      const hashIdx = value.indexOf(' #');
      if (hashIdx >= 0) {
        value = value.slice(0, hashIdx).trim();
      }
    }

    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }

  return true;
}
