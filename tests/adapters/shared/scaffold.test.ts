import { access, mkdtemp, mkdir, readFile, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ensureProjectDependencies,
  reconcileGeneratedPackageJsonName,
  runScaffold,
} from '../../../src/adapters/shared/scaffold.js';

const mocks = vi.hoisted(() => ({ exec: vi.fn() }));

vi.mock('../../../src/utils/exec.js', () => ({ exec: mocks.exec }));

describe('shared scaffold helpers', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    await Promise.all(tempDirs.map((directory) => rm(directory, { force: true, recursive: true })));
    tempDirs.length = 0;
  });

  it('reconciles package metadata and removes scaffold-created git state', async () => {
    const tempDir = await mkdtemp(join(tmpdir(), 'scafix-shared-scaffold-'));
    tempDirs.push(tempDir);
    const projectPath = join(tempDir, 'apps', 'web');

    await mkdir(join(projectPath, '.git'), { recursive: true });
    await writeFile(
      join(projectPath, 'package.json'),
      `${JSON.stringify({ name: 'web' }, null, 2)}\n`
    );

    await reconcileGeneratedPackageJsonName(projectPath, 'Marketing Site', 'apps/web');

    const packageJson = JSON.parse(await readFile(join(projectPath, 'package.json'), 'utf8')) as {
      name: string;
    };

    expect(packageJson.name).toBe('marketing-site');
    await expect(access(join(projectPath, '.git'))).rejects.toThrow();
  });

  it('never touches a directory that appeared before the scaffold started', async () => {
    const tempDir = await mkdtemp(join(tmpdir(), 'scafix-shared-scaffold-'));
    tempDirs.push(tempDir);
    const projectPath = join(tempDir, 'web');
    const task = vi.fn();
    await mkdir(projectPath);
    await writeFile(join(projectPath, 'notes.txt'), 'keep me');

    await expect(runScaffold(projectPath, task)).rejects.toThrow('already exists');

    expect(task).not.toHaveBeenCalled();
    expect(await readFile(join(projectPath, 'notes.txt'), 'utf8')).toBe('keep me');
  });

  it('removes only what it created when the task fails', async () => {
    const tempDir = await mkdtemp(join(tmpdir(), 'scafix-shared-scaffold-'));
    tempDirs.push(tempDir);
    const cwdSpy = vi.spyOn(process, 'cwd').mockReturnValue(tempDir);
    await mkdir(join(tempDir, 'apps'));
    const projectPath = join(tempDir, 'apps', 'team', 'web');

    await expect(
      runScaffold(projectPath, async () => {
        await mkdir(projectPath);
        throw new Error('install failed');
      })
    ).rejects.toThrow('install failed');
    cwdSpy.mockRestore();

    await expect(access(join(tempDir, 'apps', 'team'))).rejects.toThrow();
    await expect(access(join(tempDir, 'apps'))).resolves.toBeUndefined();
  });

  it('takes over a project that upstream locked to another package manager', async () => {
    const projectPath = await mkdtemp(join(tmpdir(), 'scafix-shared-scaffold-'));
    tempDirs.push(projectPath);
    await writeFile(
      join(projectPath, 'package.json'),
      JSON.stringify({ name: 'web', packageManager: 'npm@12.2.3' })
    );
    await writeFile(join(projectPath, 'package-lock.json'), '{}');

    await ensureProjectDependencies(projectPath, 'pnpm');

    const packageJson = JSON.parse(await readFile(join(projectPath, 'package.json'), 'utf8'));
    expect(packageJson).toEqual({ name: 'web' });
    await expect(access(join(projectPath, 'package-lock.json'))).rejects.toThrow();
    expect(mocks.exec).toHaveBeenCalledWith(
      'pnpm',
      ['install'],
      expect.objectContaining({ cwd: projectPath })
    );
  });

  it('leaves a project alone when its dependencies are already installed', async () => {
    const projectPath = await mkdtemp(join(tmpdir(), 'scafix-shared-scaffold-'));
    tempDirs.push(projectPath);
    mocks.exec.mockClear();
    await writeFile(join(projectPath, 'package.json'), '{"dependencies":{"astro":"^7"}}');
    await mkdir(join(projectPath, 'node_modules', 'astro'), { recursive: true });

    await ensureProjectDependencies(projectPath, 'npm');

    expect(mocks.exec).not.toHaveBeenCalled();
  });

  it('refreshes the lockfile when the project was renamed after its install', async () => {
    const projectPath = await mkdtemp(join(tmpdir(), 'scafix-shared-scaffold-'));
    tempDirs.push(projectPath);
    mocks.exec.mockClear();
    await mkdir(join(projectPath, 'node_modules'));
    await writeFile(join(projectPath, 'package.json'), '{"name":"template"}');

    const isRenamed = await reconcileGeneratedPackageJsonName(projectPath, 'web', 'web');
    await ensureProjectDependencies(projectPath, 'npm', isRenamed);

    expect(mocks.exec).toHaveBeenCalledWith('npm', ['install'], expect.anything());
  });

  it('finishes an install that upstream gave up on', async () => {
    const projectPath = await mkdtemp(join(tmpdir(), 'scafix-shared-scaffold-'));
    tempDirs.push(projectPath);
    mocks.exec.mockClear();
    await writeFile(join(projectPath, 'package.json'), '{"dependencies":{"astro":"^7"}}');
    await mkdir(join(projectPath, 'node_modules', 'sharp'), { recursive: true });

    await ensureProjectDependencies(projectPath, 'npm');

    expect(mocks.exec).toHaveBeenCalledWith('npm', ['install'], expect.anything());
  });
});
