import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ execa: vi.fn() }));

vi.mock('execa', () => ({ execa: mocks.execa }));

import { resolveInstallSpecs } from '../../src/utils/versions.js';

type Releases = Record<string, object[]>;

function mockRegistry(releases: Releases): void {
  mocks.execa.mockImplementation(async (_command: string, args: string[]) => {
    const spec = args[1];
    const at = spec.lastIndexOf('@');
    const versions = releases[spec.slice(0, at)];
    return {
      stdout: JSON.stringify(spec.slice(at + 1) === 'latest' ? versions.at(-1) : versions),
    };
  });
}

describe('resolveInstallSpecs', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('holds TypeScript back until typescript-eslint supports the newest one', async () => {
    mockRegistry({
      typescript: [{ version: '6.0.3' }, { version: '7.0.0-beta' }, { version: '7.1.2' }],
      'typescript-eslint': [
        { version: '8.77.0', peerDependencies: { typescript: '>=4.8.4 <6.1.0' } },
      ],
      tsx: [{ version: '4.0.0' }],
    });

    expect(await resolveInstallSpecs(['typescript', 'tsx'])).toEqual([
      'typescript@~6.0.3',
      'tsx@^4.0.0',
    ]);
  });

  it('moves to the newest TypeScript by itself once it is supported', async () => {
    mockRegistry({
      typescript: [{ version: '6.0.3' }, { version: '7.1.2' }],
      'typescript-eslint': [{ version: '9.0.0', peerDependencies: { typescript: '>=5' } }],
    });

    expect(await resolveInstallSpecs(['typescript'])).toEqual(['typescript@~7.1.2']);
  });

  it('keeps ESLint and its rule package on the same major', async () => {
    mockRegistry({
      eslint: [{ version: '9.39.5' }, { version: '11.0.0' }],
      '@eslint/js': [{ version: '9.39.5' }, { version: '11.0.0' }],
      'typescript-eslint': [{ version: '8.77.0', peerDependencies: { eslint: '^9.0.0' } }],
    });

    expect(await resolveInstallSpecs(['eslint', '@eslint/js', 'typescript-eslint'])).toEqual([
      'eslint@^9.39.5',
      '@eslint/js@^9.39.5',
      'typescript-eslint@^8.77.0',
    ]);
  });

  it('picks a release that runs on the current Node.js and is not deprecated', async () => {
    mockRegistry({
      vitest: [
        { version: '4.1.12', engines: { node: '>=18' } },
        { version: '4.2.0', engines: { node: '>=18' }, deprecated: 'broken build' },
        { version: '5.1.2', engines: { node: '>=999' } },
      ],
    });

    expect(await resolveInstallSpecs(['vitest'])).toEqual(['vitest@^4.1.12']);
  });

  it('waits a week before it picks a brand new release', async () => {
    const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
    mockRegistry({
      express: [
        { version: '5.3.0' },
        { version: '6.0.0', time: { '5.3.0': daysAgo(30), '6.0.0': daysAgo(1) } },
      ],
    });

    expect(await resolveInstallSpecs(['express'])).toEqual(['express@^5.3.0']);
  });

  it('still installs known good versions when the registry cannot be read', async () => {
    mocks.execa.mockRejectedValue(new Error('offline'));

    expect(await resolveInstallSpecs(['typescript', 'express'])).toEqual([
      'typescript@~6.0.3',
      'express',
    ]);
  });
});
