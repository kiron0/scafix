import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { toPlatformCommand } from './command.js';

export default function buildCli(): void {
  execFileSync(...toPlatformCommand('npm', ['run', 'build']), {
    cwd: join(dirname(fileURLToPath(import.meta.url)), '..', '..'),
    stdio: 'pipe',
  });
}
