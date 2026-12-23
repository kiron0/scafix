import { join } from 'path';
import { promptFastifyCustomizations } from '../prompts/customizations.js';
import type { CreateOptions, StackAdapter } from '../types/stack.js';
import { CliExitError } from '../utils/cli-error.js';
import { exec } from '../utils/exec.js';
import { patchJsonFile } from '../utils/json.js';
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

async function fixGeneratedTsConfigs(projectPath: string): Promise<void> {
  await patchJsonFile(join(projectPath, 'tsconfig.json'), {}, (json) => ({
    ...json,
    compilerOptions: {
      rootDir: 'src',
      types: ['node'],
      ...(json.compilerOptions as object | undefined),
    },
  }));
  await patchJsonFile(join(projectPath, 'test', 'tsconfig.json'), {}, (json) => {
    const compilerOptions: Record<string, unknown> = {
      rootDir: '..',
      ...(json.compilerOptions as object | undefined),
    };
    delete compilerOptions.baseUrl;
    return { ...json, compilerOptions };
  });
}

function resolveLanguageOverride(value: unknown): 'ts' | 'js' | undefined {
  const typescript = resolveBooleanOverride(value);
  return typescript === undefined ? undefined : typescript ? 'ts' : 'js';
}

export const fastifyAdapter: StackAdapter = {
  id: 'fastify',
  name: 'Fastify',
  description: 'Scaffold a Fastify API via the official fastify-cli generate command',
  category: 'backend',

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

    assertSupportedStackOverrides('fastify', options);

    logger.info(`Launching Fastify CLI for: ${projectName}`);
    logger.info('');

    const promptedCustomizations = await promptFastifyCustomizations({
      yes: shouldAcceptPromptDefaults(options),
      answers: { language: resolveLanguageOverride(options.typescript) },
    });
    const customizations = {
      ...promptedCustomizations,
      language: resolveLanguageOverride(options.typescript) ?? promptedCustomizations.language,
    };
    const langFlag = customizations.language === 'ts' ? ['--lang=ts'] : [];
    const projectPath = join(process.cwd(), directory);

    await runScaffold(projectPath, async () => {
      await exec('npx', ['--yes', 'fastify-cli@latest', 'generate', directory, ...langFlag], {
        cwd: process.cwd(),
        stdio: 'inherit',
      });
      await reconcileGeneratedPackageJsonName(projectPath, projectName, directory);
      if (customizations.language === 'ts') {
        await fixGeneratedTsConfigs(projectPath);
      }
      await installProjectDependencies(projectPath, packageManager);
    });
  },
};
