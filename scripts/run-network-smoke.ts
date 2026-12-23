import { spawn } from 'node:child_process';

function readOption(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

const packageManagers = readOption('--package-managers');
const profile = readOption('--profile');

const child = spawn(
  process.execPath,
  ['./node_modules/vitest/vitest.mjs', 'run', '--config', 'vitest.smoke.config.ts'],
  {
    env: {
      ...process.env,
      ...(packageManagers ? { SCAFIX_SMOKE_PACKAGE_MANAGERS: packageManagers } : {}),
      ...(profile ? { SCAFIX_SMOKE_PROFILE: profile } : {}),
      SCAFIX_RUN_NETWORK_SMOKE: '1',
    },
    stdio: 'inherit',
  }
);

child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }

  process.exit(code ?? 1);
});
