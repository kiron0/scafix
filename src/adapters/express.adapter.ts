import { join } from 'path';
import type { ExpressCustomizations } from '../prompts/customizations.js';
import { promptExpressCustomizations } from '../prompts/customizations.js';
import type { CreateOptions, StackAdapter } from '../types/stack.js';
import { logger } from '../utils/logger.js';
import { getDevCommand } from '../utils/package-manager.js';
import { validateDirectory, validateNpmPackageName } from '../utils/validate.js';
import { createExpressFiles } from './express.templates.js';
import {
  assertSupportedStackOverrides,
  omitUndefined,
  resolveChoiceOverride,
  shouldAcceptPromptDefaults,
} from './shared/prompting.js';
import {
  formatProject,
  installTemplatePackages,
  reportTemplateFailure,
  runScaffold,
  writeProjectFiles,
} from './shared/scaffold.js';
import { ESLINT_PACKAGES, TYPESCRIPT_ESLINT_PACKAGES } from './shared/templates.js';

function resolveBooleanOverride(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined;
}

function resolvePatternOverride(value: unknown): ExpressCustomizations['pattern'] | undefined {
  return resolveChoiceOverride(value, 'pattern', ['mvc', 'rest', 'layered', 'simple']);
}

function resolveOverrides(options: CreateOptions): Partial<ExpressCustomizations> {
  return omitUndefined({
    typescript: resolveBooleanOverride(options.typescript),
    pattern: resolvePatternOverride(options.pattern),
    eslint: resolveBooleanOverride(options.eslint),
    prettier: resolveBooleanOverride(options.prettier),
    cors: resolveBooleanOverride(options.cors),
    helmet: resolveBooleanOverride(options.helmet),
    dotenv: resolveBooleanOverride(options.dotenv),
  });
}

export const expressAdapter: StackAdapter = {
  id: 'express',
  name: 'Node.js + Express + TypeScript',
  description: 'Express server with TypeScript',
  category: 'backend',

  async create(options: CreateOptions): Promise<void> {
    const { projectName, directory = projectName, packageManager = 'npm' } = options;

    if (!validateNpmPackageName(projectName)) {
      throw new Error('Invalid npm package name');
    }

    const projectPath = join(process.cwd(), directory);
    const dirInfo = validateDirectory(directory);

    if (!dirInfo.valid) {
      throw new Error(dirInfo.reason ?? `Invalid directory: ${directory}`);
    }

    if (dirInfo.exists) {
      throw new Error(`Directory ${directory} already exists`);
    }

    assertSupportedStackOverrides('express', options);

    logger.info(`Creating Express project: ${projectName}`);

    // Prompt for customizations
    const overrides = resolveOverrides(options);
    const customizations = {
      ...(await promptExpressCustomizations({
        yes: shouldAcceptPromptDefaults(options),
        answers: overrides,
      })),
      ...overrides,
    };

    const { typescript, cors, dotenv, eslint, helmet, prettier } = customizations;

    try {
      await runScaffold(projectPath, async () => {
        await writeProjectFiles(
          projectPath,
          createExpressFiles(projectName, packageManager, customizations)
        );
        await installTemplatePackages(projectPath, packageManager, {
          dependencies: [
            'express',
            ...(dotenv ? ['dotenv'] : []),
            ...(cors ? ['cors'] : []),
            ...(helmet ? ['helmet'] : []),
          ],
          devDependencies: [
            ...(typescript ? ['typescript', 'tsx', '@types/express', '@types/node'] : []),
            ...(typescript && cors ? ['@types/cors'] : []),
            ...(eslint ? (typescript ? TYPESCRIPT_ESLINT_PACKAGES : ESLINT_PACKAGES) : []),
            ...(prettier ? ['prettier'] : []),
          ],
        });
        if (prettier) {
          await formatProject(projectPath);
        }
      });

      logger.success(`Project ${projectName} created successfully!`);
      logger.info(`Next steps:`);
      logger.info(`  cd ${directory}`);
      logger.info(`  ${getDevCommand(packageManager)}`);
    } catch (error) {
      throw reportTemplateFailure('project', error);
    }
  },
};
