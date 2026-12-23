import { appendFile, mkdir, readFile, rm, rmdir, writeFile } from 'fs/promises';
import { dirname, join, relative, sep } from 'path';
import { stripGeneratedGitDirectory } from '../../utils/git.js';
import { patchJsonFile } from '../../utils/json.js';
import { throwIfInterrupted, trackScaffold } from '../../utils/interrupt.js';
import { logger } from '../../utils/logger.js';
import { detectYarnFlavor, hasYarnLinker } from '../../utils/package-manager.js';
import type { PackageManager } from '../../utils/package-manager.js';
import { CliExitError, isCliExitError } from '../../utils/cli-error.js';
import { exec } from '../../utils/exec.js';
import { runStep } from '../../utils/step.js';
import { getPreferredPackageJsonName, pathExists } from '../../utils/validate.js';
import { resolveInstallSpecs } from '../../utils/versions.js';
import type { ProjectFiles } from './templates.js';

export async function reconcileGeneratedPackageJsonName(
  projectPath: string,
  projectName: string,
  directory: string
): Promise<boolean> {
  const packageJsonPath = join(projectPath, 'package.json');
  if (!pathExists(packageJsonPath)) {
    throw new Error('The upstream CLI finished without creating a project.');
  }

  const packageJson = JSON.parse(await readFile(packageJsonPath, 'utf8')) as {
    name?: unknown;
    [key: string]: unknown;
  };
  const preferredName = getPreferredPackageJsonName(projectName, directory);

  const isRenamed = packageJson.name !== preferredName;
  if (isRenamed) {
    packageJson.name = preferredName;
    await writeFile(packageJsonPath, `${JSON.stringify(packageJson, null, 2)}\n`);
  }

  await stripGeneratedGitDirectory(projectPath);

  return isRenamed;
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

const LOCKFILES: Record<PackageManager, string[]> = {
  npm: ['package-lock.json'],
  pnpm: ['pnpm-lock.yaml'],
  yarn: ['yarn.lock'],
  bun: ['bun.lock', 'bun.lockb'],
};

function usesModernYarn(projectPath: string, packageManager: PackageManager): boolean {
  return packageManager === 'yarn' && detectYarnFlavor(projectPath) === 'berry';
}

async function isOwnYarnProject(projectPath: string): Promise<boolean> {
  try {
    await exec('yarn', ['workspaces', 'list'], { cwd: projectPath, stdio: 'ignore' });
    return true;
  } catch {
    throwIfInterrupted();
    return false;
  }
}

async function configureYarn(projectPath: string, packageManager: PackageManager): Promise<void> {
  if (!usesModernYarn(projectPath, packageManager)) {
    return;
  }

  if (!hasYarnLinker(projectPath)) {
    await appendFile(join(projectPath, '.yarnrc.yml'), 'nodeLinker: node-modules\n');
  }

  const lockfilePath = join(projectPath, 'yarn.lock');
  if (!pathExists(lockfilePath) && !(await isOwnYarnProject(projectPath))) {
    await writeFile(lockfilePath, '');
  }
}

async function adoptPackageManager(
  projectPath: string,
  packageManager: PackageManager
): Promise<void> {
  for (const lockfile of Object.values(LOCKFILES).flat()) {
    if (!LOCKFILES[packageManager].includes(lockfile)) {
      await rm(join(projectPath, lockfile), { force: true });
    }
  }

  await patchJsonFile(join(projectPath, 'package.json'), {}, (packageJson) => {
    const declared = String(packageJson.packageManager ?? packageManager);
    if (declared.split('@')[0] === packageManager) {
      return packageJson;
    }

    return Object.fromEntries(
      Object.entries(packageJson).filter(([key]) => key !== 'packageManager')
    );
  });
}

export async function installProjectDependencies(
  projectPath: string,
  packageManager: PackageManager
): Promise<void> {
  await adoptPackageManager(projectPath, packageManager);
  await configureYarn(projectPath, packageManager);
  await exec(packageManager, ['install'], {
    cwd: projectPath,
    stdio: 'inherit',
  });
}

function isPackageInstalled(directory: string, name: string): boolean {
  if (pathExists(join(directory, 'node_modules', name))) {
    return true;
  }

  const parentDirectory = dirname(directory);
  return parentDirectory !== directory && isPackageInstalled(parentDirectory, name);
}

async function hasInstalledDependencies(projectPath: string): Promise<boolean> {
  if (pathExists(join(projectPath, '.pnp.cjs'))) {
    return true;
  }

  if (!pathExists(join(projectPath, 'node_modules'))) {
    return false;
  }

  const { dependencies, devDependencies } = JSON.parse(
    await readFile(join(projectPath, 'package.json'), 'utf8')
  ) as Partial<Record<'dependencies' | 'devDependencies', Record<string, string>>>;

  return Object.keys({ ...dependencies, ...devDependencies }).every((name) =>
    isPackageInstalled(projectPath, name)
  );
}

export async function ensureProjectDependencies(
  projectPath: string,
  packageManager: PackageManager,
  isRenamed = false
): Promise<void> {
  await configureYarn(projectPath, packageManager);

  const isInstalled = await hasInstalledDependencies(projectPath);
  if (isInstalled && !isRenamed && !usesModernYarn(projectPath, packageManager)) {
    return;
  }

  logger.info(`Installing dependencies with ${packageManager}...`);
  await installProjectDependencies(projectPath, packageManager);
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

export async function writeProjectFiles(projectPath: string, files: ProjectFiles): Promise<void> {
  await mkdir(projectPath);

  for (const [path, content] of Object.entries(files)) {
    const filePath = join(projectPath, path);
    await mkdir(dirname(filePath), { recursive: true });
    await writeFile(filePath, content);
  }
}

export async function installTemplatePackages(
  projectPath: string,
  packageManager: PackageManager,
  packages: { dependencies?: string[]; devDependencies: string[] }
): Promise<void> {
  await runStep(
    {
      start: 'Installing dependencies...',
      done: 'Dependencies installed',
      failed: 'Failed to install dependencies',
    },
    async () => {
      await configureYarn(projectPath, packageManager);
      const { dependencies = [], devDependencies } = packages;
      const specs = await resolveInstallSpecs([...dependencies, ...devDependencies]);
      await addPackages(projectPath, packageManager, specs.slice(0, dependencies.length));
      await addPackages(projectPath, packageManager, specs.slice(dependencies.length), {
        dev: true,
      });
    }
  );
}

export async function formatProject(projectPath: string): Promise<void> {
  const prettier = join(projectPath, 'node_modules', 'prettier', 'bin', 'prettier.cjs');
  if (!pathExists(prettier)) {
    return;
  }

  await exec(process.execPath, [prettier, '--write', '--log-level', 'warn', '.'], {
    cwd: projectPath,
    stdio: 'inherit',
  });
}

export function reportTemplateFailure(kind: 'project' | 'package', error: unknown): Error {
  if (isCliExitError(error)) {
    return error;
  }

  const message = error instanceof Error ? error.message : String(error);
  logger.error(`Failed to create ${kind}: ${message}`);
  return new CliExitError(1, message);
}

async function writePrettierConfig(projectPath: string, ignoredPaths: string[]): Promise<void> {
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
