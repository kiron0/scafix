import { mkdir, readFile, rm, rmdir, writeFile } from 'fs/promises';
import { dirname, join, relative, sep } from 'path';
import { stripGeneratedGitDirectory } from '../../utils/git.js';
import { throwIfInterrupted, trackScaffold } from '../../utils/interrupt.js';
import { logger } from '../../utils/logger.js';
import type { PackageManager } from '../../utils/package-manager.js';
import { exec } from '../../utils/exec.js';
import { runStep } from '../../utils/step.js';
import { getPreferredPackageJsonName, pathExists } from '../../utils/validate.js';

export async function reconcileGeneratedPackageJsonName(
  projectPath: string,
  projectName: string,
  directory: string
): Promise<void> {
  const packageJsonPath = join(projectPath, 'package.json');
  if (!pathExists(packageJsonPath)) {
    throw new Error('The upstream CLI finished without creating a project.');
  }

  const packageJson = JSON.parse(await readFile(packageJsonPath, 'utf8')) as {
    name?: unknown;
    [key: string]: unknown;
  };
  const preferredName = getPreferredPackageJsonName(projectName, directory);

  if (packageJson.name !== preferredName) {
    packageJson.name = preferredName;
    await writeFile(packageJsonPath, `${JSON.stringify(packageJson, null, 2)}\n`);
  }

  await stripGeneratedGitDirectory(projectPath);
}

async function createMissingParentDirectories(
  projectPath: string,
  createdDirectories: string[]
): Promise<void> {
  const cwd = process.cwd();
  let currentPath = cwd;

  for (const segment of relative(cwd, dirname(projectPath)).split(sep).filter(Boolean)) {
    currentPath = join(currentPath, segment);
    if (!pathExists(currentPath)) {
      await mkdir(currentPath);
      createdDirectories.push(currentPath);
    }
  }
}

async function cleanupFailedScaffold(
  projectPath: string,
  createdParentDirectories: string[]
): Promise<void> {
  try {
    await rm(projectPath, { force: true, maxRetries: 5, recursive: true, retryDelay: 200 });
  } catch (error) {
    logger.warn(
      `Could not remove ${projectPath}: ${error instanceof Error ? error.message : String(error)}`
    );
  }

  for (const createdDirectory of [...createdParentDirectories].reverse()) {
    await rmdir(createdDirectory).catch(() => undefined);
  }
}

export async function runScaffold(projectPath: string, task: () => Promise<void>): Promise<void> {
  if (pathExists(projectPath)) {
    throw new Error(`${projectPath} already exists. Nothing was changed.`);
  }

  await trackScaffold(async () => {
    const createdParentDirectories: string[] = [];

    try {
      await createMissingParentDirectories(projectPath, createdParentDirectories);
      await task();
      throwIfInterrupted();
    } catch (error) {
      await cleanupFailedScaffold(projectPath, createdParentDirectories);
      throwIfInterrupted();
      throw error;
    }
  });
}

export async function installProjectDependencies(
  projectPath: string,
  packageManager: PackageManager
): Promise<void> {
  await exec(packageManager, ['install'], {
    cwd: projectPath,
    stdio: 'inherit',
  });
}

export async function addPackages(
  projectPath: string,
  packageManager: PackageManager,
  packages: string[],
  options: { dev?: boolean; stdio?: 'inherit' | 'pipe' } = {}
): Promise<void> {
  if (packages.length === 0) {
    return;
  }

  const { dev = false, stdio = 'inherit' } = options;
  const command = packageManager === 'npm' ? 'install' : 'add';
  const devFlag = packageManager === 'npm' ? '--save-dev' : '-D';

  await exec(packageManager, [command, ...(dev ? [devFlag] : []), ...packages], {
    cwd: projectPath,
    stdio,
  });
}

export async function writePrettierConfig(
  projectPath: string,
  ignoredPaths: string[]
): Promise<void> {
  await writeFile(
    join(projectPath, '.prettierrc'),
    `${JSON.stringify(
      { semi: true, singleQuote: false, tabWidth: 2, trailingComma: 'es5' },
      null,
      2
    )}\n`
  );
  await writeFile(join(projectPath, '.prettierignore'), `${ignoredPaths.join('\n')}\n`);
}

export async function setupPrettier(
  projectPath: string,
  packageManager: PackageManager,
  ignoredPaths: string[]
): Promise<void> {
  await runStep(
    {
      start: 'Setting up Prettier...',
      done: 'Prettier configured',
      failed: 'Failed to set up Prettier',
    },
    async () => {
      await addPackages(projectPath, packageManager, ['prettier'], { dev: true, stdio: 'pipe' });
      await writePrettierConfig(projectPath, ignoredPaths);
    }
  );
}
