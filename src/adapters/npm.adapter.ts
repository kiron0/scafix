import { mkdir, writeFile } from 'fs/promises';
import { join } from 'path';
import type { NpmPackageCustomizations } from '../prompts/customizations.js';
import { promptNpmPackageCustomizations } from '../prompts/customizations.js';
import { addPackages, runScaffold, writePrettierConfig } from './shared/scaffold.js';
import {
  assertSupportedStackOverrides,
  omitUndefined,
  resolveChoiceOverride,
  shouldAcceptPromptDefaults,
} from './shared/prompting.js';
import type { CreateOptions, StackAdapter } from '../types/stack.js';
import { CliExitError, isCliExitError } from '../utils/cli-error.js';
import { TYPESCRIPT_PACKAGE, getEslintPackages } from '../utils/eslint.js';
import { logger } from '../utils/logger.js';
import {
  detectYarnFlavor,
  getAddCommand,
  getInstallCommand,
  getPublishCommand,
  getRunCommand,
} from '../utils/package-manager.js';
import { runStep } from '../utils/step.js';
import {
  getDefaultDirectoryName,
  validateDirectory,
  validateNpmPackageName,
} from '../utils/validate.js';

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

type PackageJsonFile = {
  name: string;
  version: string;
  description: string;
  type: 'module';
  files: string[];
  scripts: Record<string, string>;
  keywords: string[];
  author: string;
  license: string;
  main?: string;
  module?: string;
  types?: string;
  exports?: Record<string, Record<string, string | Record<string, string>>>;
};

type TsConfigFile = {
  compilerOptions: Record<string, unknown>;
  include: string[];
  exclude: string[];
};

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
    const packageManagerCommandOptions =
      packageManager === 'yarn'
        ? {
            directory: projectPath,
            yarnFlavor: detectYarnFlavor(projectPath),
          }
        : undefined;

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

    try {
      await runScaffold(projectPath, async () => {
        // Create project directory
        await mkdir(projectPath);

        // Create src directory
        await mkdir(join(projectPath, 'src'), { recursive: true });

        const ext = customizations.typescript ? 'ts' : 'js';

        // Create package.json
        const packageJson: PackageJsonFile = {
          name: projectName,
          version: '0.0.1',
          description: '',
          type: 'module',
          files: customizations.typescript
            ? ['dist']
            : ['src', `!src/**/*.test.${ext}`, `!src/**/*.spec.${ext}`, '!src/**/__tests__/**'],
          scripts: {},
          keywords: [],
          author: '',
          license: 'MIT',
        };

        // Set build script and entry points based on build tool
        if (customizations.typescript) {
          packageJson.types = 'dist/index.d.ts';

          switch (customizations.buildTool) {
            case 'tsup':
              packageJson.main = 'dist/index.js';
              packageJson.module = 'dist/index.js';
              packageJson.exports = {
                '.': {
                  import: { types: './dist/index.d.ts', default: './dist/index.js' },
                  require: { types: './dist/index.d.cts', default: './dist/index.cjs' },
                },
              };
              packageJson.scripts.build = 'tsup';
              packageJson.scripts.dev = 'tsup --watch';
              break;
            case 'rollup':
              packageJson.main = 'dist/index.cjs';
              packageJson.module = 'dist/index.js';
              packageJson.exports = {
                '.': {
                  types: './dist/index.d.ts',
                  import: './dist/index.js',
                  require: './dist/index.cjs',
                },
              };
              packageJson.scripts.build =
                'rollup -c && tsc --emitDeclarationOnly --declaration --outDir dist';
              packageJson.scripts.dev = 'rollup -c --watch';
              break;
            case 'esbuild':
              packageJson.main = 'dist/index.js';
              packageJson.exports = {
                '.': {
                  types: './dist/index.d.ts',
                  import: './dist/index.js',
                },
              };
              packageJson.scripts.build =
                'node build.js && tsc --emitDeclarationOnly --declaration --declarationMap false --outDir dist';
              packageJson.scripts.dev = 'node build.js --watch';
              break;
            case 'none':
              packageJson.main = 'dist/index.js';
              packageJson.types = 'dist/index.d.ts';
              packageJson.scripts.build = 'tsc';
              packageJson.scripts.dev = 'tsc --watch';
              break;
          }
          packageJson.scripts.prepublishOnly = packageJson.scripts.build;
        } else {
          packageJson.main = 'src/index.js';
          packageJson.scripts.build = 'echo "No build needed"';
          packageJson.scripts.prepublishOnly = 'echo "Ready to publish"';
        }

        if (customizations.testFramework === 'vitest') {
          packageJson.scripts.test = 'vitest run';
          packageJson.scripts['test:watch'] = 'vitest';
        } else if (customizations.testFramework === 'jest') {
          packageJson.scripts.test =
            'node --experimental-vm-modules ./node_modules/jest/bin/jest.js';
          packageJson.scripts['test:watch'] =
            'node --experimental-vm-modules ./node_modules/jest/bin/jest.js --watch';
        }

        if (customizations.eslint) {
          packageJson.scripts.lint = `eslint "src/**/*.${ext}"`;
        }

        await writeFile(join(projectPath, 'package.json'), JSON.stringify(packageJson, null, 2));

        // Create TypeScript config if needed
        if (customizations.typescript) {
          const usesCompilerOnly = customizations.buildTool === 'none';
          const tsconfig: TsConfigFile = {
            compilerOptions: {
              target: 'ES2022',
              module: usesCompilerOnly ? 'NodeNext' : 'ESNext',
              moduleResolution: usesCompilerOnly ? 'NodeNext' : 'bundler',
              lib: ['ES2022'],
              types: customizations.testFramework === 'jest' ? ['node', 'jest'] : ['node'],
              rootDir: './src',
              strict: true,
              esModuleInterop: true,
              skipLibCheck: true,
              forceConsistentCasingInFileNames: true,
              resolveJsonModule: true,
            },
            include: ['src/**/*'],
            exclude: ['node_modules', 'dist', '**/*.test.ts', '**/*.spec.ts'],
          };

          // Only add outDir, declaration if using tsc (none build tool)
          if (usesCompilerOnly) {
            tsconfig.compilerOptions.outDir = './dist';
            tsconfig.compilerOptions.declaration = true;
            tsconfig.compilerOptions.declarationMap = true;
            tsconfig.compilerOptions.sourceMap = true;
          }

          await writeFile(join(projectPath, 'tsconfig.json'), JSON.stringify(tsconfig, null, 2));

          // Create build tool configs
          if (customizations.buildTool === 'tsup') {
            const tsupConfig = `import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm', 'cjs'],
  dts: true,
  splitting: false,
  sourcemap: true,
  clean: true,
});
`;
            await writeFile(join(projectPath, 'tsup.config.ts'), tsupConfig);
          } else if (customizations.buildTool === 'rollup') {
            const rollupConfig = `import typescript from '@rollup/plugin-typescript';
import { defineConfig } from 'rollup';

export default defineConfig({
  input: 'src/index.ts',
  output: [
    {
      file: 'dist/index.cjs',
      format: 'cjs',
      sourcemap: true,
    },
    {
      file: 'dist/index.js',
      format: 'esm',
      sourcemap: true,
    },
  ],
  plugins: [typescript({ tsconfig: './tsconfig.json' })],
  external: [],
});
`;
            await writeFile(join(projectPath, 'rollup.config.js'), rollupConfig);
          } else if (customizations.buildTool === 'esbuild') {
            const esbuildConfig = `import { build, context } from 'esbuild';

const isWatch = process.argv.includes('--watch');

const buildOptions = {
  entryPoints: ['src/index.ts'],
  bundle: true,
  outfile: 'dist/index.js',
  format: 'esm',
  platform: 'node',
  target: 'es2022',
  sourcemap: true,
  minify: false,
};

if (isWatch) {
  const ctx = await context(buildOptions);
  await ctx.watch();
  console.log('Watching for changes...');
} else {
  await build(buildOptions);
  console.log('Build complete!');
}
`;
            await writeFile(join(projectPath, 'build.js'), esbuildConfig);
          }
        }

        // Create main source file
        const indexContent = customizations.typescript
          ? `/**
 * Main entry point for ${projectName}
 */

export function greet(name: string): string {
  return \`Hello, \${name}!\`;
}

export default {
  greet,
};
`
          : `/**
 * Main entry point for ${projectName}
 */

export function greet(name) {
  return \`Hello, \${name}!\`;
}

export default {
  greet,
};
`;

        await writeFile(join(projectPath, 'src', `index.${ext}`), indexContent);

        // Create README
        const readmeContent = `# ${projectName}

## Description

A Node.js package ready for publishing to npm.

## Installation

\`\`\`bash
${getAddCommand(packageManager, projectName)}
\`\`\`

## Usage

\`\`\`${customizations.typescript ? 'typescript' : 'javascript'}
import { greet } from '${projectName}';

console.log(greet('World'));
\`\`\`

## Development

\`\`\`bash
# Install dependencies
${getInstallCommand(packageManager)}

${customizations.typescript ? `# Build\n${getRunCommand(packageManager, 'build')}\n\n` : ''}${customizations.testFramework !== 'none' ? `# Run tests\n${getRunCommand(packageManager, 'test')}\n\n` : ''}# Publish
${getPublishCommand(packageManager, packageManagerCommandOptions)}
\`\`\`

## License

MIT
`;

        await writeFile(join(projectPath, 'README.md'), readmeContent);

        // Create .gitignore
        const gitignore = `node_modules
dist
*.log
.DS_Store
.env
coverage
.nyc_output
`;
        await writeFile(join(projectPath, '.gitignore'), gitignore);

        // Create .npmignore
        const npmignore = customizations.typescript
          ? `src
**/*.test.${ext}
**/*.spec.${ext}
**/__tests__/**
tsconfig.json
.gitignore
.env
coverage
.nyc_output
`
          : `**/*.test.${ext}
**/*.spec.${ext}
**/__tests__/**
.gitignore
.env
coverage
.nyc_output
`;
        await writeFile(join(projectPath, '.npmignore'), npmignore);

        // Install dependencies
        const devDependencies: string[] = [];

        if (customizations.typescript) {
          devDependencies.push(TYPESCRIPT_PACKAGE, '@types/node');

          // Add build tool dependencies
          if (customizations.buildTool === 'tsup') {
            devDependencies.push('tsup');
          } else if (customizations.buildTool === 'rollup') {
            devDependencies.push('rollup', '@rollup/plugin-typescript', 'tslib');
          } else if (customizations.buildTool === 'esbuild') {
            devDependencies.push('esbuild');
          }
        }

        if (customizations.eslint) {
          devDependencies.push(...getEslintPackages({ typescript: customizations.typescript }));
        }

        if (customizations.prettier) {
          devDependencies.push('prettier');
        }

        if (customizations.testFramework === 'vitest') {
          devDependencies.push('vitest');
        } else if (customizations.testFramework === 'jest') {
          if (customizations.typescript) {
            devDependencies.push('jest', '@types/jest', 'ts-jest');
          } else {
            devDependencies.push('jest');
          }
        }

        // Setup ESLint if requested
        if (customizations.eslint) {
          const eslintConfig = customizations.typescript
            ? `module.exports = {
  parser: '@typescript-eslint/parser',
  extends: [
    'eslint:recommended',
    'plugin:@typescript-eslint/recommended',
  ],
  parserOptions: {
    ecmaVersion: 2022,
    sourceType: 'module',
  },
  env: {
    node: true,
    es2022: true,
  },
  rules: {},
};`
            : `module.exports = {
  extends: ['eslint:recommended'],
  env: {
    node: true,
    es2022: true,
  },
  rules: {},
};`;

          await writeFile(join(projectPath, '.eslintrc.cjs'), eslintConfig);
        }

        // Setup Prettier if requested
        if (customizations.prettier) {
          await writePrettierConfig(projectPath, [
            'node_modules',
            'dist',
            'coverage',
            '.nyc_output',
          ]);
        }

        // Setup tests if requested
        if (customizations.testFramework !== 'none') {
          const testExt = customizations.typescript ? 'ts' : 'js';
          const testFile = `index.test.${testExt}`;

          await mkdir(join(projectPath, 'src', '__tests__'), {
            recursive: true,
          });

          if (customizations.testFramework === 'vitest') {
            const testContent = `import { describe, it, expect } from 'vitest';
import { greet } from '../index.js';

describe('greet', () => {
  it('should return a greeting message', () => {
    expect(greet('World')).toBe('Hello, World!');
  });
});
`;
            await writeFile(join(projectPath, 'src', '__tests__', testFile), testContent);

            await writeFile(
              join(projectPath, 'vitest.config.ts'),
              `import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
  },
});
`
            );
          } else {
            // Jest
            const testContent = `import { greet } from '../index.js';

describe('greet', () => {
  it('should return a greeting message', () => {
    expect(greet('World')).toBe('Hello, World!');
  });
});
`;
            await writeFile(join(projectPath, 'src', '__tests__', testFile), testContent);

            const jestConfig = customizations.typescript
              ? `/** @type {import('jest').Config} */
module.exports = {
  preset: 'ts-jest/presets/default-esm',
  testEnvironment: 'node',
  extensionsToTreatAsEsm: ['.ts'],
  moduleFileExtensions: ['ts', 'js'],
  moduleNameMapper: {
    '^(\\\\.{1,2}/.*)\\\\.js$': '$1',
  },
  transform: {
    '^.+\\\\.ts$': ['ts-jest', { useESM: true }],
  },
};
`
              : `/** @type {import('jest').Config} */
module.exports = {
  testEnvironment: 'node',
};
`;
            await writeFile(join(projectPath, 'jest.config.cjs'), jestConfig);
          }
        }

        await runStep(
          {
            start: 'Installing dependencies...',
            done: 'Dependencies installed',
            failed: 'Failed to install dependencies',
          },
          () => addPackages(projectPath, packageManager, devDependencies, { dev: true })
        );

        logger.success(`Package ${projectName} created successfully!`);
        logger.info(`Next steps:`);
        logger.info(`  cd ${directory}`);
        if (customizations.typescript) {
          logger.info(`  ${getRunCommand(packageManager, 'build')}`);
        }
        if (customizations.testFramework !== 'none') {
          logger.info(`  ${getRunCommand(packageManager, 'test')}`);
        }
        logger.info(`  ${getPublishCommand(packageManager, packageManagerCommandOptions)}`);
      });
    } catch (error) {
      if (isCliExitError(error)) {
        throw error;
      }

      logger.error(
        `Failed to create package: ${error instanceof Error ? error.message : String(error)}`
      );
      throw new CliExitError(1, error instanceof Error ? error.message : String(error));
    }
  },
};
