import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  execa: vi.fn(),
  logger: {
    debug: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock('execa', () => ({
  execa: mocks.execa,
}));

vi.mock('../../src/utils/logger.js', () => ({
  logger: mocks.logger,
}));

import { exec } from '../../src/utils/exec.js';

describe('exec', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
  });

  it('lets explicit env values override process env values', async () => {
    vi.stubEnv('SCAFIX_EXEC_TEST', 'from-process');
    mocks.execa.mockResolvedValue(undefined);

    await exec('node', ['--version'], {
      env: {
        ONLY_IN_OPTIONS: 'yes',
        SCAFIX_EXEC_TEST: 'from-options',
      },
    });

    expect(mocks.execa).toHaveBeenCalledWith(
      'node',
      ['--version'],
      expect.objectContaining({
        env: expect.objectContaining({
          ONLY_IN_OPTIONS: 'yes',
          SCAFIX_EXEC_TEST: 'from-options',
        }),
      })
    );
  });

  it('rethrows execution failures and leaves reporting to the command layer', async () => {
    mocks.execa.mockRejectedValue(new Error('command failed'));

    await expect(exec('node', ['broken'])).rejects.toThrow('command failed');
    expect(mocks.logger.error).not.toHaveBeenCalled();
  });

  it('explains how to continue when a package manager is not installed', async () => {
    mocks.execa.mockRejectedValue(Object.assign(new Error('spawn yarn'), { code: 'ENOENT' }));

    await expect(exec('yarn', ['install'])).rejects.toThrow('--package-manager');
  });

  it('accepts npm install confirmations so scaffolds never hang on a hidden prompt', async () => {
    mocks.execa.mockResolvedValue(undefined);

    await exec('npx', ['create-next-app@latest']);

    expect(mocks.execa).toHaveBeenCalledWith(
      'npx',
      ['create-next-app@latest'],
      expect.objectContaining({ env: expect.objectContaining({ npm_config_yes: 'true' }) })
    );
  });
});
