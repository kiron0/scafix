import { join } from 'path';
import { promptT3Customizations } from '../prompts/customizations.js';
import type { CreateOptions, StackAdapter } from '../types/stack.js';
import { CliExitError } from '../utils/cli-error.js';
import { exec } from '../utils/exec.js';
import { logger } from '../utils/logger.js';
import { validateDirectory, validateProjectName } from '../utils/validate.js';
import {
  installProjectDependencies,
  reconcileGeneratedPackageJsonName,
  runScaffold,
} from './shared/scaffold.js';
import { assertSupportedStackOverrides, shouldAcceptPromptDefaults } from './shared/prompting.js';

function resolveBooleanOverride(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined;
}

function setPackageSelection(
  packages: string[],
  name: string,
  enabled: boolean | undefined
): string[] {
  if (enabled === undefined) {
    return packages;
  }

  const nextPackages = packages.filter((pkg) => pkg !== name);
  if (enabled) {
    nextPackages.push(name);
  }

  return nextPackages;
}

export const t3Adapter: StackAdapter = {
  id: 't3',
  name: 'T3 Stack',
  description: 'Scaffold a T3 project (Next.js + tRPC + Prisma + Tailwind) via create-t3-app',
  category: 'fullstack',

  async create(options: CreateOptions): Promise<void> {
    const { projectName, directory = projectName, packageManager = 'npm' } = options;

    if (!validateProjectName(projectName)) {
      throw new Error('Invalid project name');
    }

    const dirInfo = validateDirectory(directory);
    if (!dirInfo.valid) {
      throw new Error(dirInfo.reason ?? `Invalid directory: ${directory}`);
    }
    if (dirInfo.exists) {
      logger.warn(`The directory "${directory}" already exists.`);
      logger.info(`Please choose a different project name or remove the existing directory.`);
      throw new CliExitError(1);
    }

    assertSupportedStackOverrides('t3', options);

    logger.info(`Launching T3 Stack CLI for: ${projectName}`);
    logger.info('');

    const promptedCustomizations = await promptT3Customizations({
      yes: shouldAcceptPromptDefaults(options),
      answers: {
        appRouter: resolveBooleanOverride(options.appRouter),
        trpc: resolveBooleanOverride(options.trpc),
        prisma: resolveBooleanOverride(options.prisma),
        tailwind: resolveBooleanOverride(options.tailwind),
        nextAuth: resolveBooleanOverride(options.nextAuth),
      },
    });
    const customizations = {
      ...promptedCustomizations,
      packages: setPackageSelection(
        setPackageSelection(
          setPackageSelection(
            setPackageSelection(
              promptedCustomizations.packages,
              'tailwind',
              resolveBooleanOverride(options.tailwind)
            ),
            'trpc',
            resolveBooleanOverride(options.trpc)
          ),
          'prisma',
          resolveBooleanOverride(options.prisma)
        ),
        'nextAuth',
        resolveBooleanOverride(options.nextAuth)
      ),
      appRouter: resolveBooleanOverride(options.appRouter) ?? promptedCustomizations.appRouter,
    };
    const hasPackage = (pkg: string): boolean => customizations.packages.includes(pkg);
    const projectPath = join(process.cwd(), directory);

    await runScaffold(projectPath, async () => {
      await exec(
        'npx',
        [
          '--yes',
          'create-t3-app@latest',
          directory,
          '--noGit',
          '--noInstall',
          '--CI',
          '--tailwind',
          String(hasPackage('tailwind')),
          '--trpc',
          String(hasPackage('trpc')),
          '--prisma',
          String(hasPackage('prisma')),
          '--nextAuth',
          String(hasPackage('nextAuth')),
          '--appRouter',
          String(customizations.appRouter),
        ],
        { cwd: process.cwd(), stdio: 'inherit' }
      );
      await reconcileGeneratedPackageJsonName(projectPath, projectName, directory);
      await installProjectDependencies(projectPath, packageManager);
    });
  },
};
