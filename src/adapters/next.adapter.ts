import { join } from 'path';
import type { NextCustomizations } from '../prompts/customizations.js';
import { promptNextCustomizations } from '../prompts/customizations.js';
import type { CreateOptions, StackAdapter } from '../types/stack.js';
import { CliExitError } from '../utils/cli-error.js';
import { exec } from '../utils/exec.js';
import { logger } from '../utils/logger.js';
import { detectYarnFlavor, getDlxCommand } from '../utils/package-manager.js';
import { validateDirectory, validateProjectName } from '../utils/validate.js';
import {
  ensureProjectDependencies,
  reconcileGeneratedPackageJsonName,
  runScaffold,
  setupPrettier,
} from './shared/scaffold.js';
import {
  assertSupportedStackOverrides,
  omitUndefined,
  shouldAcceptPromptDefaults,
} from './shared/prompting.js';

function resolveBooleanOverride(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined;
}

function resolveOverrides(options: CreateOptions): Partial<NextCustomizations> {
  return omitUndefined({
    typescript: resolveBooleanOverride(options.typescript),
    tailwind: resolveBooleanOverride(options.tailwind),
    shadcn: resolveBooleanOverride(options.shadcn),
    eslint: resolveBooleanOverride(options.eslint),
    prettier: resolveBooleanOverride(options.prettier),
    appRouter: resolveBooleanOverride(options.appRouter),
    srcDir: resolveBooleanOverride(options.srcDir),
  });
}

export const nextAdapter: StackAdapter = {
  id: 'next',
  name: 'Next.js',
  description: 'Scaffold a Next.js project via the official create-next-app CLI',
  category: 'frontend',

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

    assertSupportedStackOverrides('next', options);

    const overrides = resolveOverrides(options);
    const customizations = {
      ...(await promptNextCustomizations({
        yes: shouldAcceptPromptDefaults(options),
        answers: overrides,
      })),
      ...overrides,
    };
    const addShadcn = customizations.shadcn && customizations.tailwind;
    if (customizations.shadcn && !addShadcn) {
      logger.warn('shadcn/ui needs Tailwind CSS, so it will be skipped.');
    }

    logger.info(`Launching Next.js's official CLI for: ${projectName}`);
    logger.info('');

    const packageManagerFlag =
      packageManager === 'pnpm'
        ? '--use-pnpm'
        : packageManager === 'yarn'
          ? '--use-yarn'
          : packageManager === 'bun'
            ? '--use-bun'
            : '--use-npm';
    const pmCommands: Record<string, { cmd: string; args: string[] }> = {
      npm: {
        cmd: 'npx',
        args: [
          'create-next-app@latest',
          directory,
          customizations.typescript ? '--ts' : '--js',
          customizations.eslint ? '--eslint' : '--no-eslint',
          customizations.appRouter ? '--app' : '--no-app',
          customizations.srcDir ? '--src-dir' : '--no-src-dir',
          customizations.tailwind ? '--tailwind' : '--no-tailwind',
          '--import-alias',
          '@/*',
          packageManagerFlag,
          '--disable-git',
          '--yes',
        ],
      },
      pnpm: {
        cmd: 'pnpm',
        args: [
          'dlx',
          'create-next-app@latest',
          directory,
          customizations.typescript ? '--ts' : '--js',
          customizations.eslint ? '--eslint' : '--no-eslint',
          customizations.appRouter ? '--app' : '--no-app',
          customizations.srcDir ? '--src-dir' : '--no-src-dir',
          customizations.tailwind ? '--tailwind' : '--no-tailwind',
          '--import-alias',
          '@/*',
          packageManagerFlag,
          '--disable-git',
          '--yes',
        ],
      },
      yarn: {
        cmd: 'yarn',
        args: [
          'create',
          'next-app',
          directory,
          customizations.typescript ? '--ts' : '--js',
          customizations.eslint ? '--eslint' : '--no-eslint',
          customizations.appRouter ? '--app' : '--no-app',
          customizations.srcDir ? '--src-dir' : '--no-src-dir',
          customizations.tailwind ? '--tailwind' : '--no-tailwind',
          '--import-alias',
          '@/*',
          packageManagerFlag,
          '--disable-git',
          '--yes',
        ],
      },
      bun: {
        cmd: 'bunx',
        args: [
          'create-next-app@latest',
          directory,
          customizations.typescript ? '--ts' : '--js',
          customizations.eslint ? '--eslint' : '--no-eslint',
          customizations.appRouter ? '--app' : '--no-app',
          customizations.srcDir ? '--src-dir' : '--no-src-dir',
          customizations.tailwind ? '--tailwind' : '--no-tailwind',
          '--import-alias',
          '@/*',
          packageManagerFlag,
          '--disable-git',
          '--yes',
        ],
      },
    };

    const projectPath = join(process.cwd(), directory);
    const { cmd, args } = pmCommands[packageManager] ?? pmCommands.npm;

    await runScaffold(projectPath, async () => {
      await exec(cmd, args, { cwd: process.cwd(), stdio: 'inherit' });
      const isRenamed = await reconcileGeneratedPackageJsonName(
        projectPath,
        projectName,
        directory
      );
      await ensureProjectDependencies(projectPath, packageManager, isRenamed);

      if (customizations.prettier) {
        await setupPrettier(projectPath, packageManager, ['.next', 'node_modules']);
      }

      if (addShadcn) {
        logger.info('');
        logger.info('Initialising shadcn/ui...');
        const yarnFlavor = packageManager === 'yarn' ? detectYarnFlavor(projectPath) : undefined;
        const dlx = getDlxCommand(
          packageManager,
          'shadcn@latest',
          ['init', '--defaults', '--yes', '--template', 'next', '--cwd', projectPath],
          {
            directory: projectPath,
            yarnFlavor,
          }
        );
        await exec(dlx.cmd, dlx.args, {
          cwd: projectPath,
          stdio: 'inherit',
        });
      }

      logger.info('');
      logger.info('Next steps:');
      logger.info(`  cd ${directory}`);
      logger.info(`  ${packageManager === 'npm' ? 'npm run dev' : `${packageManager} run dev`}`);
    });
  },
};
