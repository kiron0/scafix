import { readFile, writeFile } from 'fs/promises';
import { pathExists } from './validate.js';

function stripJsonComments(content: string): string {
  let result = '';
  let inString = false;
  let escaped = false;

  for (let i = 0; i < content.length; i += 1) {
    const char = content[i];
    const next = content[i + 1];

    if (inString) {
      result += char;

      if (escaped) {
        escaped = false;
      } else if (char === '\\') {
        escaped = true;
      } else if (char === '"') {
        inString = false;
      }

      continue;
    }

    if (char === '"') {
      inString = true;
      result += char;
      continue;
    }

    if (char === '/' && next === '/') {
      while (i < content.length && content[i] !== '\n') {
        i += 1;
      }

      if (i < content.length) {
        result += '\n';
      }

      continue;
    }

    if (char === '/' && next === '*') {
      i += 2;
      while (i < content.length && !(content[i] === '*' && content[i + 1] === '/')) {
        i += 1;
      }
      i += 1;
      continue;
    }

    result += char;
  }

  return result;
}

function stripTrailingCommas(content: string): string {
  let result = '';
  let inString = false;
  let escaped = false;

  for (let i = 0; i < content.length; i += 1) {
    const char = content[i];

    if (inString) {
      result += char;

      if (escaped) {
        escaped = false;
      } else if (char === '\\') {
        escaped = true;
      } else if (char === '"') {
        inString = false;
      }

      continue;
    }

    if (char === '"') {
      inString = true;
      result += char;
      continue;
    }

    if (char === ',') {
      let lookahead = i + 1;
      while (lookahead < content.length && /\s/.test(content[lookahead] ?? '')) {
        lookahead += 1;
      }

      const next = content[lookahead];
      if (next === '}' || next === ']') {
        continue;
      }
    }

    result += char;
  }

  return result;
}

export function parseJsonLike(content: string): Record<string, unknown> {
  return JSON.parse(stripTrailingCommas(stripJsonComments(content))) as Record<string, unknown>;
}

export async function patchJsonFile(
  filePath: string,
  options: {
    createIfMissing?: boolean;
  },
  updater: (json: Record<string, unknown>) => Record<string, unknown>
): Promise<void> {
  if (!pathExists(filePath)) {
    if (!options.createIfMissing) {
      return;
    }

    const created = updater({});
    await writeFile(filePath, `${JSON.stringify(created, null, 2)}\n`);
    return;
  }

  const content = await readFile(filePath, 'utf8');
  const parsed = parseJsonLike(content);
  const updated = updater(parsed);
  if (updated !== parsed) {
    await writeFile(filePath, `${JSON.stringify(updated, null, 2)}\n`);
  }
}
