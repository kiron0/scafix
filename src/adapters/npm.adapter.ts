import { join } from 'path';
import type { NpmPackageCustomizations } from '../prompts/customizations.js';
import { promptNpmPackageCustomizations } from '../prompts/customizations.js';
import type { CreateOptions, StackAdapter } from '../types/stack.js';
import { logger } from '../utils/logger.js';
import { detectYarnFlavor, getPublishCommand, getRunCommand } from '../utils/package-manager.js';
import {
  getDefaultDirectoryName,
  validateDirectory,
  validateNpmPackageName,
} from '../utils/validate.js';
import { createNpmPackageFiles } from './npm.templates.js';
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

const BUILD_PACKAGES: Record<NpmPackageCustomizations['buildTool'], string[]> = {
  tsup: ['tsup'],
  rollup: ['rollup', '@rollup/plugin-typescript', 'tslib'],
  esbuild: ['esbuild'],
  none: [],
};

function resolveBooleanOverride(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined;
}

function resolveBuildToolOverride(
  value: unknown
): NpmPackageCustomizations['buildTool'] | undefined {
  return resolveChoiceOverride(value, 'build-tool', ['tsup', 'rollup', 'esbuild', 'none']);
}

function resolveTestFrameworkOverride(
  value: unknown
): NpmPackageCustomizations['testFramework'] | undefined {
  return resolveChoiceOverride(value, 'test-framework', ['vitest', 'jest', 'none']);
}

function resolveOverrides(options: CreateOptions): Partial<NpmPackageCustomizations> {
  return omitUndefined({
    typescript: resolveBooleanOverride(options.typescript),
    buildTool: resolveBuildToolOverride(options.buildTool),
    eslint: resolveBooleanOverride(options.eslint),
    prettier: resolveBooleanOverride(options.prettier),
    testFramework: resolveTestFrameworkOverride(options.testFramework),
  });
}

export const npmPackageAdapter: StackAdapter = {
  id: 'npm',
  name: 'NPM Package',
  description: 'NPM package ready for publishing (JavaScript or TypeScript)',
  category: 'library',

  async create(options: CreateOptions): Promise<void> {
    const { projectName, packageManager = 'npm' } = options;
    const directory =
      typeof options.directory === 'string' && options.directory.trim().length > 0
        ? options.directory
        : getDefaultDirectoryName(projectName);

    if (!validateNpmPackageName(projectName)) {
      throw new Error('Invalid npm package name');
    }

    const projectPath = join(process.cwd(), directory);
    const dirInfo = validateDirectory(directory);
    const yarnFlavor = packageManager === 'yarn' ? detectYarnFlavor(projectPath) : undefined;

    if (!dirInfo.valid) {
      throw new Error(dirInfo.reason ?? `Invalid directory: ${directory}`);
    }

    if (dirInfo.exists) {
      throw new Error(`Directory ${directory} already exists`);
    }

    assertSupportedStackOverrides('npm', options);

    logger.info(`Creating NPM package: ${projectName}`);

    // Prompt for customizations
    const overrides = resolveOverrides(options);
    const customizations = {
      ...(await promptNpmPackageCustomizations({
        yes: shouldAcceptPromptDefaults(options),
        answers: overrides,
      })),
      ...overrides,
    };

    const { typescript, buildTool, eslint, prettier, testFramework } = customizations;

    try {
      await runScaffold(projectPath, async () => {
        await writeProjectFiles(
          projectPath,
          createNpmPackageFiles(projectName, packageManager, customizations, yarnFlavor)
        );
        await installTemplatePackages(projectPath, packageManager, {
          devDependencies: [
            ...(typescript ? ['typescript', '@types/node', ...BUILD_PACKAGES[buildTool]] : []),
            ...(eslint ? (typescript ? TYPESCRIPT_ESLINT_PACKAGES : ESLINT_PACKAGES) : []),
            ...(prettier ? ['prettier'] : []),
            ...(testFramework === 'vitest' ? ['vitest'] : []),
            ...(testFramework === 'jest' ? ['jest', '@jest/globals'] : []),
            ...(testFramework === 'jest' && typescript ? ['ts-jest'] : []),
          ],
        });
        if (prettier) {
          await formatProject(projectPath);
        }
      });

      logger.success(`Package ${projectName} created successfully!`);
      logger.info(`Next steps:`);
      logger.info(`  cd ${directory}`);
      if (typescript) {
        logger.info(`  ${getRunCommand(packageManager, 'build')}`);
      }
      if (testFramework !== 'none') {
        logger.info(`  ${getRunCommand(packageManager, 'test')}`);
      }
      logger.info(`  ${getPublishCommand(packageManager, { yarnFlavor })}`);
    } catch (error) {
      throw reportTemplateFailure('package', error);
    }
  },
};
