import type { NpmPackageCustomizations } from '../prompts/customizations.js';
import {
  getAddCommand,
  getInstallCommand,
  getPublishCommand,
  getRunCommand,
} from '../utils/package-manager.js';
import type { PackageManager, YarnFlavor } from '../utils/package-manager.js';
import type { ProjectFiles } from './shared/templates.js';
import { createEslintFiles, createPrettierFiles, toJson } from './shared/templates.js';

const JEST = 'node --experimental-vm-modules ./node_modules/jest/bin/jest.js';
const EMIT_TYPES = 'tsc --emitDeclarationOnly --declaration --outDir dist';

const ESM_ONLY = { '.': { types: './dist/index.d.ts', default: './dist/index.js' } };
const ESM_AND_CJS = {
  '.': {
    import: { types: './dist/index.d.ts', default: './dist/index.js' },
    require: { types: './dist/index.d.cts', default: './dist/index.cjs' },
  },
};

const BUILDS = {
  tsup: { exports: ESM_AND_CJS, main: 'dist/index.cjs', build: 'tsup', dev: 'tsup --watch' },
  rollup: {
    exports: ESM_AND_CJS,
    main: 'dist/index.cjs',
    build: `${EMIT_TYPES} && rollup -c rollup.config.ts`,
    dev: 'rollup -c rollup.config.ts --watch',
  },
  esbuild: {
    exports: ESM_ONLY,
    main: 'dist/index.js',
    build: `node build.ts && ${EMIT_TYPES}`,
    dev: 'node build.ts --watch',
  },
  none: { exports: ESM_ONLY, main: 'dist/index.js', build: 'tsc', dev: 'tsc --watch' },
} as const;

const BUILD_FILES: Record<NpmPackageCustomizations['buildTool'], ProjectFiles> = {
  tsup: {
    'tsup.config.ts': `import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm', 'cjs'],
  dts: true,
  sourcemap: true,
  clean: true,
});
`,
  },
  rollup: {
    'rollup.config.ts': `import { copyFile } from 'node:fs/promises';
import typescript from '@rollup/plugin-typescript';
import { defineConfig } from 'rollup';

export default defineConfig({
  input: 'src/index.ts',
  output: [
    { file: 'dist/index.js', format: 'esm', sourcemap: true },
    { file: 'dist/index.cjs', format: 'cjs', sourcemap: true, exports: 'named' },
  ],
  plugins: [
    typescript(),
    {
      name: 'cjs-types',
      closeBundle: () => copyFile('dist/index.d.ts', 'dist/index.d.cts'),
    },
  ],
});
`,
  },
  esbuild: {
    'build.ts': `import { context } from 'esbuild';

const ctx = await context({
  entryPoints: ['src/index.ts'],
  outfile: 'dist/index.js',
  bundle: true,
  packages: 'external',
  format: 'esm',
  platform: 'node',
  target: 'es2022',
  sourcemap: true,
});

if (process.argv.includes('--watch')) {
  await ctx.watch();
  console.log('Watching for changes...');
} else {
  await ctx.rebuild();
  await ctx.dispose();
}
`,
  },
  none: {},
};

function createTestFiles(options: NpmPackageCustomizations): ProjectFiles {
  if (options.testFramework === 'none') {
    return {};
  }

  const ext = options.typescript ? 'ts' : 'js';
  const source = options.testFramework === 'jest' ? '@jest/globals' : 'vitest';
  const files: ProjectFiles = {
    [`src/__tests__/index.test.${ext}`]: `import { describe, expect, it } from '${source}';
import { greet } from '../index.js';

describe('greet', () => {
  it('returns a greeting', () => {
    expect(greet('World')).toBe('Hello, World!');
  });
});
`,
  };

  if (options.testFramework === 'jest') {
    files[`jest.config.${ext}`] = options.typescript
      ? `import type { Config } from 'jest';

const config: Config = {
  testEnvironment: 'node',
  roots: ['<rootDir>/src'],
  extensionsToTreatAsEsm: ['.ts'],
  moduleNameMapper: { '^(\\\\.{1,2}/.*)\\\\.js$': '$1' },
  transform: { '^.+\\\\.ts$': ['ts-jest', { useESM: true }] },
};

export default config;
`
      : `export default {
  testEnvironment: 'node',
  roots: ['<rootDir>/src'],
  transform: {},
};
`;
  }

  return files;
}

function createReadme(
  projectName: string,
  packageManager: PackageManager,
  options: NpmPackageCustomizations,
  yarnFlavor?: YarnFlavor
): string {
  const run = (script: string): string => getRunCommand(packageManager, script);

  return `# ${projectName}

A short description of what this package does.

## Install

\`\`\`bash
${getAddCommand(packageManager, projectName)}
\`\`\`

## Use

\`\`\`${options.typescript ? 'ts' : 'js'}
import { greet } from '${projectName}';

console.log(greet('World'));
\`\`\`

## Develop

\`\`\`bash
${getInstallCommand(packageManager)}
${options.typescript ? `${run('build')}\n` : ''}${options.testFramework === 'none' ? '' : `${run('test')}\n`}\`\`\`

## Publish

\`\`\`bash
${getPublishCommand(packageManager, { yarnFlavor })}
\`\`\`
${projectName.startsWith('@') ? '\nScoped packages are private by default. Add `--access public` the first time to make this one public.\n' : ''}`;
}

export function createNpmPackageFiles(
  projectName: string,
  packageManager: PackageManager,
  options: NpmPackageCustomizations,
  yarnFlavor?: YarnFlavor
): ProjectFiles {
  const { typescript, testFramework } = options;
  const ext = typescript ? 'ts' : 'js';
  const build = BUILDS[options.buildTool];
  const usesCompilerOnly = options.buildTool === 'none';

  return {
    'package.json': toJson({
      name: projectName,
      version: '0.0.1',
      description: '',
      keywords: [],
      author: '',
      license: 'MIT',
      type: 'module',
      ...(typescript
        ? { exports: build.exports, main: build.main, types: 'dist/index.d.ts', files: ['dist'] }
        : { exports: './src/index.js', main: 'src/index.js', files: ['src', '!src/__tests__'] }),
      scripts: {
        ...(typescript
          ? { build: build.build, dev: build.dev, typecheck: 'tsc --noEmit' }
          : { build: 'echo "No build step needed"' }),
        ...(testFramework === 'vitest' ? { test: 'vitest run', 'test:watch': 'vitest' } : {}),
        ...(testFramework === 'jest' ? { test: JEST, 'test:watch': `${JEST} --watch` } : {}),
        ...(options.eslint ? { lint: 'eslint .' } : {}),
        ...(options.prettier
          ? { format: 'prettier --write .', 'format:check': 'prettier --check .' }
          : {}),
        ...(typescript ? { prepublishOnly: build.build } : {}),
      },
    }),
    ...(typescript
      ? {
          'tsconfig.json': toJson({
            compilerOptions: {
              target: 'ES2022',
              module: usesCompilerOnly ? 'NodeNext' : 'ESNext',
              moduleResolution: usesCompilerOnly ? 'NodeNext' : 'bundler',
              types: ['node'],
              rootDir: './src',
              ...(usesCompilerOnly
                ? { outDir: './dist', declaration: true, sourceMap: true }
                : { isolatedModules: true }),
              strict: true,
              skipLibCheck: true,
              forceConsistentCasingInFileNames: true,
            },
            include: ['src'],
            exclude: ['src/__tests__'],
          }),
          ...BUILD_FILES[options.buildTool],
        }
      : {}),
    ...(options.eslint ? createEslintFiles(typescript) : {}),
    ...(options.prettier ? createPrettierFiles() : {}),
    ...createTestFiles(options),
    [`src/index.${ext}`]: `export function greet(name${typescript ? ': string' : ''})${typescript ? ': string' : ''} {
  return \`Hello, \${name}!\`;
}
`,
    '.gitignore': 'node_modules\ndist\ncoverage\n.env\n*.log\n.DS_Store\n',
    'README.md': createReadme(projectName, packageManager, options, yarnFlavor),
  };
}
