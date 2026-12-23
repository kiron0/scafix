import { join } from 'path';
import type { AstroCustomizations } from '../prompts/customizations.js';
import { promptAstroCustomizations } from '../prompts/customizations.js';
import type { CreateOptions, StackAdapter } from '../types/stack.js';
import { CliExitError } from '../utils/cli-error.js';
import { exec } from '../utils/exec.js';
import { logger } from '../utils/logger.js';
import { validateDirectory, validateProjectName } from '../utils/validate.js';
import {
  ensureProjectDependencies,
  reconcileGeneratedPackageJsonName,
  runScaffold,
} from './shared/scaffold.js';
import {
  assertSupportedStackOverrides,
  resolveChoiceOverride,
  shouldAcceptPromptDefaults,
} from './shared/prompting.js';

const UPSTREAM_TEMPLATES: Record<AstroCustomizations['template'], string> = {
  minimal: 'minimal',
  blog: 'blog',
  docs: 'starlight',
};

function resolveAstroTemplateOverride(
  value: unknown
): Awaited<ReturnType<typeof promptAstroCustomizations>>['template'] | undefined {
  return resolveChoiceOverride(value, 'template', ['minimal', 'blog', 'docs']);
}

export const astroAdapter: StackAdapter = {
  id: 'astro',
  name: 'Astro',
  description: 'Scaffold an Astro project via the official create astro CLI',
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

    assertSupportedStackOverrides('astro', options);

    logger.info(`Launching Astro's official CLI for: ${projectName}`);
    logger.info('');

    const acceptDefaults = shouldAcceptPromptDefaults(options);
    const promptedCustomizations = await promptAstroCustomizations({
      yes: acceptDefaults,
      answers: { template: resolveAstroTemplateOverride(options.template) },
    });
    const customizations = {
      ...promptedCustomizations,
      template: resolveAstroTemplateOverride(options.template) ?? promptedCustomizations.template,
    };
    const upstreamTemplate = UPSTREAM_TEMPLATES[customizations.template];
    const yesFlag = acceptDefaults ? ['--yes'] : [];

    const pmCommands: Record<string, { cmd: string; args: string[] }> = {
      npm: {
        cmd: 'npm',
        args: [
          'create',
          'astro@latest',
          directory,
          '--',
          '--template',
          upstreamTemplate,
          '--no-install',
          '--no-git',
          ...yesFlag,
        ],
      },
      pnpm: {
        cmd: 'pnpm',
        args: [
          'create',
          'astro@latest',
          directory,
          '--template',
          upstreamTemplate,
          '--no-install',
          '--no-git',
          ...yesFlag,
        ],
      },
      yarn: {
        cmd: 'yarn',
        args: [
          'create',
          'astro',
          directory,
          '--template',
          upstreamTemplate,
          '--no-install',
          '--no-git',
          ...yesFlag,
        ],
      },
      bun: {
        cmd: 'bun',
        args: [
          'create',
          'astro@latest',
          directory,
          '--template',
          upstreamTemplate,
          '--no-install',
          '--no-git',
          ...yesFlag,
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
    });
  },
};
