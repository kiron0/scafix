import { execa } from 'execa';
import { interruptSignal, throwIfInterrupted } from './interrupt.js';
import { logger } from './logger.js';
import { getYarnEnvironment, isPackageManager } from './package-manager.js';

export interface ExecOptions {
  cwd?: string;
  stdio?: 'inherit' | 'pipe' | 'ignore';
  env?: NodeJS.ProcessEnv;
  input?: string;
}

function isMissingCommandError(error: unknown): boolean {
  return error instanceof Error && (error as NodeJS.ErrnoException).code === 'ENOENT';
}

function getMissingCommandMessage(command: string): string {
  return isPackageManager(command) && command !== 'npm'
    ? `"${command}" was not found. Install it, or pick another package manager with --package-manager.`
    : `"${command}" was not found. Install it and make sure it is on your PATH.`;
}

export async function exec(
  command: string,
  args: string[],
  options: ExecOptions = {}
): Promise<void> {
  const { cwd = process.cwd(), stdio = 'inherit', env = {}, input } = options;

  throwIfInterrupted();
  logger.debug(`Executing: ${command} ${args.join(' ')}`);

  try {
    await execa(command, args, {
      cwd,
      stdio,
      input,
      env: { npm_config_yes: 'true', ...getYarnEnvironment(cwd), ...process.env, ...env },
      cancelSignal: interruptSignal,
    });
  } catch (error) {
    throwIfInterrupted();
    if (isMissingCommandError(error)) {
      throw new Error(getMissingCommandMessage(command), { cause: error });
    }
    throw error;
  }
}
