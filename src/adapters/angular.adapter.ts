import { join } from 'path';
import type { AngularCustomizations } from '../prompts/customizations.js';
import { promptAngularCustomizations } from '../prompts/customizations.js';
import type { CreateOptions, StackAdapter } from '../types/stack.js';
import { CliExitError } from '../utils/cli-error.js';
import { exec } from '../utils/exec.js';
import { logger } from '../utils/logger.js';
import { getDlxCommand } from '../utils/package-manager.js';
import type { PackageManager } from '../utils/package-manager.js';
import { validateDirectory, validateProjectName } from '../utils/validate.js';
import {
  installProjectDependencies,
  reconcileGeneratedPackageJsonName,
  runScaffold,
} from './shared/scaffold.js';
import {
  assertSupportedStackOverrides,
  omitUndefined,
  resolveChoiceOverride,
  shouldAcceptPromptDefaults,
} from './shared/prompting.js';

function resolveBooleanOverride(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined;
}

function resolveAngularStyleOverride(value: unknown): 'css' | 'scss' | 'less' | undefined {
  return resolveChoiceOverride(value, 'style', ['css', 'scss', 'less']);
}

function resolveAngularOverrides(options: CreateOptions): Partial<AngularCustomizations> {
  return omitUndefined({
    style: resolveAngularStyleOverride(options.style),
    ssr: resolveBooleanOverride(options.ssr),
    routing: resolveBooleanOverride(options.routing),
    zard: resolveBooleanOverride(options.zard),
  });
}

async function setupZardUi(projectPath: string, packageManager: PackageManager): Promise<void> {
  logger.info('Setting up zard/ui...');
  const { cmd, args } = getDlxCommand(
    packageManager,
    'zard-cli@latest',
    ['init', '--yes', '--no-interactive', '--type', 'angular', '--base-color', 'neutral'],
    { directory: projectPath }
  );
  await exec(cmd, args, { cwd: projectPath, stdio: 'inherit' });
}

export const angularAdapter: StackAdapter = {
  id: 'angular',
  name: 'Angular',
  description: 'Scaffold an Angular project via the official @angular/cli',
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

    assertSupportedStackOverrides('angular', options);

    logger.info(`Launching Angular CLI for: ${projectName}`);
    logger.info('');

    const promptedCustomizations = await promptAngularCustomizations({
      yes: shouldAcceptPromptDefaults(options),
      answers: resolveAngularOverrides(options),
    });
    const customizations = { ...promptedCustomizations, ...resolveAngularOverrides(options) };
    if (customizations.zard && customizations.style !== 'css') {
      logger.warn('zard/ui currently requires the CSS stylesheet option in Angular.');
      throw new CliExitError(1);
    }
    const styleFlag = ['--style', customizations.style];
    const ssrFlag = customizations.ssr ? ['--ssr'] : ['--no-ssr'];
    const scaffoldPm = packageManager === 'bun' ? 'npm' : packageManager;
    const projectPath = join(process.cwd(), directory);

    await runScaffold(projectPath, async () => {
      await exec(
        'npx',
        [
          '--yes',
          '@angular/cli@latest',
          'new',
          directory,
          '--interactive=false',
          '--defaults',
          '--ai-config',
          'none',
          '--skip-git',
          '--skip-install',
          '--package-manager',
          scaffoldPm,
          ...styleFlag,
          ...ssrFlag,
          ...(customizations.routing ? ['--routing'] : ['--no-routing']),
        ],
        { cwd: process.cwd(), stdio: 'inherit' }
      );
      await reconcileGeneratedPackageJsonName(projectPath, projectName, directory);
      await installProjectDependencies(projectPath, packageManager);
      if (customizations.zard) {
        await setupZardUi(projectPath, packageManager);
      }
    });
  },
};
