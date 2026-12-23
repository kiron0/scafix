import { readFile, writeFile } from 'fs/promises';
import { join } from 'path';
import type { ViteReactCustomizations } from '../prompts/customizations.js';
import { promptViteReactCustomizations } from '../prompts/customizations.js';
import {
  addPackages,
  installProjectDependencies,
  reconcileGeneratedPackageJsonName,
  runScaffold,
  setupPrettier,
} from './shared/scaffold.js';
import type { CreateOptions, StackAdapter } from '../types/stack.js';
import { CliExitError } from '../utils/cli-error.js';
import { exec } from '../utils/exec.js';
import { patchJsonFile } from '../utils/json.js';
import { logger } from '../utils/logger.js';
import { detectYarnFlavor, getDlxCommand } from '../utils/package-manager.js';
import type { PackageManager } from '../utils/package-manager.js';
import { runStep } from '../utils/step.js';
import { pathExists, validateDirectory, validateProjectName } from '../utils/validate.js';
import {
  assertSupportedStackOverrides,
  omitUndefined,
  resolveChoiceOverride,
  shouldAcceptPromptDefaults,
} from './shared/prompting.js';

async function detectViteConfigPath(projectPath: string): Promise<string | null> {
  const ts = join(projectPath, 'vite.config.ts');
  const js = join(projectPath, 'vite.config.js');
  if (pathExists(ts)) return ts;
  if (pathExists(js)) return js;
  return null;
}

function getLocalBinaryPath(projectPath: string, binaryName: string): string {
  return join(
    projectPath,
    'node_modules',
    '.bin',
    process.platform === 'win32' ? `${binaryName}.cmd` : binaryName
  );
}

function resolveBooleanOverride(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined;
}

function resolveViteFrameworkOverride(value: unknown): 'react' | 'vue' | undefined {
  return resolveChoiceOverride(value, 'framework', ['react', 'vue']);
}

function resolveViteTailwindVersionOverride(value: unknown): 'v3' | 'v4' | undefined {
  return resolveChoiceOverride(value, 'tailwind-version', ['v3', 'v4']);
}

type ViteTemplateId = 'react' | 'react-ts' | 'vue' | 'vue-ts';

function resolveViteTemplateOverride(value: unknown): ViteTemplateId | undefined {
  return resolveChoiceOverride(value, 'template', ['react', 'react-ts', 'vue', 'vue-ts']);
}

function getViteTemplateShape(template: ViteTemplateId): {
  framework: 'react' | 'vue';
  typescript: boolean;
} {
  return template === 'react'
    ? { framework: 'react', typescript: false }
    : template === 'react-ts'
      ? { framework: 'react', typescript: true }
      : template === 'vue'
        ? { framework: 'vue', typescript: false }
        : { framework: 'vue', typescript: true };
}

function assertNoConflictingViteOverrides(options: CreateOptions): void {
  const templateOverride = resolveViteTemplateOverride(options.template);
  const frameworkOverride = resolveViteFrameworkOverride(options.framework);
  const typescriptOverride = resolveBooleanOverride(options.typescript);
  const shadcnOverride = resolveBooleanOverride(options.shadcn);
  const shadcnVueOverride = resolveBooleanOverride(options.shadcnVue);

  if (templateOverride !== undefined) {
    const templateShape = getViteTemplateShape(templateOverride);

    if (frameworkOverride !== undefined && frameworkOverride !== templateShape.framework) {
      throw new Error(
        `Conflicting Vite overrides: --template ${templateOverride} cannot be combined with --framework ${frameworkOverride}`
      );
    }

    if (typescriptOverride !== undefined && typescriptOverride !== templateShape.typescript) {
      throw new Error(
        `Conflicting Vite overrides: --template ${templateOverride} cannot be combined with --${
          typescriptOverride ? 'typescript' : 'no-typescript'
        }`
      );
    }

    if (shadcnVueOverride && templateShape.framework !== 'vue') {
      throw new Error(
        `Conflicting Vite overrides: --template ${templateOverride} cannot be combined with --shadcn-vue`
      );
    }
  }

  if (frameworkOverride === 'react' && shadcnVueOverride) {
    throw new Error(
      'Conflicting Vite overrides: --framework react cannot be combined with --shadcn-vue'
    );
  }

  if (shadcnOverride === false && shadcnVueOverride) {
    throw new Error('Conflicting Vite overrides: --no-shadcn cannot be combined with --shadcn-vue');
  }
}

function resolveViteOverrides(options: CreateOptions): Partial<ViteReactCustomizations> {
  assertNoConflictingViteOverrides(options);

  const template = resolveViteTemplateOverride(options.template);
  const shadcnVue = resolveBooleanOverride(options.shadcnVue);

  return omitUndefined({
    ...(template === undefined ? {} : getViteTemplateShape(template)),
    ...omitUndefined({
      framework: shadcnVue ? ('vue' as const) : resolveViteFrameworkOverride(options.framework),
      typescript: resolveBooleanOverride(options.typescript),
    }),
    tailwind: resolveBooleanOverride(options.tailwind),
    tailwindVersion: resolveViteTailwindVersionOverride(options.tailwindVersion),
    shadcn: shadcnVue || resolveBooleanOverride(options.shadcn),
    prettier: resolveBooleanOverride(options.prettier),
  });
}

async function detectViteStylesheetPath(projectPath: string): Promise<string | null> {
  const indexCssPath = join(projectPath, 'src', 'index.css');
  const styleCssPath = join(projectPath, 'src', 'style.css');

  if (pathExists(indexCssPath)) return indexCssPath;
  if (pathExists(styleCssPath)) return styleCssPath;
  return null;
}

async function patchViteConfig(configPath: string): Promise<void> {
  let content = await readFile(configPath, 'utf-8');

  if (!content.includes('@tailwindcss/vite')) {
    const importMatch = content.match(/^(import[^\n]*\n)+/m);
    if (importMatch) {
      content = content.replace(
        importMatch[0],
        `${importMatch[0]}import tailwindcss from "@tailwindcss/vite";\n`
      );
    } else {
      content = `import tailwindcss from "@tailwindcss/vite";\n${content}`;
    }
  }

  if (!content.includes('tailwindcss()')) {
    const pluginsMatch = content.match(/plugins:\s*\[([\s\S]*?)\](,?)/);
    if (pluginsMatch) {
      const body = pluginsMatch[1].trim();
      const sep = body.length > 0 && !body.endsWith(',') ? ', ' : '';
      const trailingComma = pluginsMatch[2] ?? '';
      content = content.replace(
        pluginsMatch[0],
        `plugins: [${body}${sep}tailwindcss()]${trailingComma}`
      );
    }
  }

  await writeFile(configPath, content);
}

async function patchViteConfigAlias(configPath: string): Promise<void> {
  let content = await readFile(configPath, 'utf-8');

  if (!content.includes("from 'node:url'") && !content.includes('from "node:url"')) {
    const importMatch = content.match(/^(import[^\n]*\n)+/m);
    if (importMatch) {
      content = content.replace(
        importMatch[0],
        `${importMatch[0]}import { fileURLToPath, URL } from 'node:url';\n`
      );
    } else {
      content = `import { fileURLToPath, URL } from 'node:url';\n${content}`;
    }
  }

  if (
    !content.includes('alias:') &&
    !content.includes("fileURLToPath(new URL('./src', import.meta.url))")
  ) {
    const resolveBlock = `resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },`;

    if (content.includes('plugins:')) {
      content = content.replace(
        /plugins:\s*\[[\s\S]*?\](,?)/,
        (match, trailingComma: string) =>
          `${match.slice(0, trailingComma ? -1 : undefined)},\n  ${resolveBlock}`
      );
    } else if (content.includes('export default defineConfig({')) {
      content = content.replace(
        'export default defineConfig({',
        `export default defineConfig({\n  ${resolveBlock}`
      );
    } else if (content.includes('export default {')) {
      content = content.replace('export default {', `export default {\n  ${resolveBlock}`);
    }
  }

  await writeFile(configPath, content);
}

function withSourceAlias(json: Record<string, unknown>): Record<string, unknown> {
  const compilerOptions = (json.compilerOptions as Record<string, unknown> | undefined) ?? {};
  const paths = (compilerOptions.paths as Record<string, unknown> | undefined) ?? {};

  return {
    ...json,
    compilerOptions: {
      ...compilerOptions,
      paths: { ...paths, '@/*': ['./src/*'] },
    },
  };
}

async function configureSourceAlias(
  projectPath: string,
  packageManager: PackageManager,
  typescript: boolean
): Promise<void> {
  const configPath = await detectViteConfigPath(projectPath);
  if (configPath) {
    await patchViteConfigAlias(configPath);
  }

  if (!typescript) {
    await patchJsonFile(
      join(projectPath, 'jsconfig.json'),
      { createIfMissing: true },
      withSourceAlias
    );
    return;
  }

  await patchJsonFile(join(projectPath, 'tsconfig.json'), {}, withSourceAlias);
  await patchJsonFile(join(projectPath, 'tsconfig.app.json'), {}, withSourceAlias);
  await addPackages(projectPath, packageManager, ['@types/node'], { dev: true, stdio: 'pipe' });
}

async function setupShadcnVue(projectPath: string, packageManager: PackageManager): Promise<void> {
  logger.info('Initialising shadcn-vue...');

  const yarnFlavor = packageManager === 'yarn' ? detectYarnFlavor(projectPath) : undefined;
  const dlx = getDlxCommand(
    packageManager,
    'shadcn-vue@latest',
    ['init', '--defaults', '--base-color', 'neutral', '--yes', '--cwd', projectPath],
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

async function setupTailwindV4(projectPath: string, packageManager: PackageManager): Promise<void> {
  await runStep(
    {
      start: 'Installing Tailwind CSS v4...',
      done: 'Tailwind CSS v4 installed',
      failed: 'Failed to install Tailwind CSS v4',
    },
    () =>
      addPackages(projectPath, packageManager, ['tailwindcss', '@tailwindcss/vite'], {
        dev: true,
        stdio: 'pipe',
      })
  );

  const configPath = await detectViteConfigPath(projectPath);
  if (configPath) {
    await patchViteConfig(configPath);
    logger.debug('Patched vite.config to add tailwindcss() plugin');
  }

  const cssPath = await detectViteStylesheetPath(projectPath);
  if (cssPath && pathExists(cssPath)) {
    let css = await readFile(cssPath, 'utf-8');
    if (!css.includes('@import "tailwindcss"')) {
      css = `@import "tailwindcss";\n\n${css}`;
      await writeFile(cssPath, css);
    }
  }
}

async function setupTailwindV3(projectPath: string, packageManager: PackageManager): Promise<void> {
  await runStep(
    {
      start: 'Installing Tailwind CSS v3...',
      done: 'Tailwind CSS v3 installed',
      failed: 'Failed to install Tailwind CSS v3',
    },
    () =>
      addPackages(projectPath, packageManager, ['tailwindcss@^3', 'postcss', 'autoprefixer'], {
        dev: true,
        stdio: 'pipe',
      })
  );

  await exec(getLocalBinaryPath(projectPath, 'tailwindcss'), ['init', '-p'], {
    cwd: projectPath,
    stdio: 'pipe',
  });

  await writeFile(
    join(projectPath, 'tailwind.config.js'),
    `/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx,vue}",
  ],
  theme: {
    extend: {},
  },
  plugins: [],
};
`
  );

  const cssPath = await detectViteStylesheetPath(projectPath);
  if (cssPath && pathExists(cssPath)) {
    let css = await readFile(cssPath, 'utf-8');
    if (!css.includes('@tailwind base')) {
      css = `@tailwind base;\n@tailwind components;\n@tailwind utilities;\n\n${css}`;
      await writeFile(cssPath, css);
    }
  }
}

export const viteReactAdapter: StackAdapter = {
  id: 'vite',
  name: 'Vite',
  description: 'Scaffold any Vite project via the official create-vite CLI',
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

    assertSupportedStackOverrides('vite', options);

    const overrides = resolveViteOverrides(options);
    const customizations: ViteReactCustomizations = {
      ...(await promptViteReactCustomizations({
        yes: shouldAcceptPromptDefaults(options),
        answers: overrides,
      })),
      ...overrides,
    };
    if (
      customizations.tailwind &&
      customizations.shadcn &&
      customizations.tailwindVersion === 'v3'
    ) {
      throw new Error(
        'shadcn needs Tailwind CSS v4. Use --tailwind-version v4, or leave shadcn out to stay on v3.'
      );
    }
    if (!customizations.tailwind && customizations.shadcn) {
      logger.warn(
        'shadcn needs Tailwind CSS, so it will be skipped. Add --tailwind to include it.'
      );
    }
    if (!customizations.tailwind && customizations.tailwindVersion) {
      logger.warn('--tailwind-version has no effect without --tailwind.');
    }

    logger.info(`Launching Vite's official CLI for: ${projectName}`);
    logger.info('');

    const template = customizations.typescript
      ? `${customizations.framework}-ts`
      : customizations.framework;

    const pmCommands: Record<string, { cmd: string; args: string[] }> = {
      npm: {
        cmd: 'npm',
        args: [
          'create',
          'vite@latest',
          directory,
          '--',
          '--template',
          template,
          '--no-interactive',
        ],
      },
      pnpm: {
        cmd: 'pnpm',
        args: ['create', 'vite@latest', directory, '--template', template, '--no-interactive'],
      },
      yarn: {
        cmd: 'yarn',
        args: ['create', 'vite', directory, '--template', template, '--no-interactive'],
      },
      bun: {
        cmd: 'bun',
        args: ['create', 'vite@latest', directory, '--template', template, '--no-interactive'],
      },
    };

    const projectPath = join(process.cwd(), directory);
    const { cmd, args } = pmCommands[packageManager] ?? pmCommands.npm;

    await runScaffold(projectPath, async () => {
      await exec(cmd, args, { cwd: process.cwd(), stdio: 'inherit' });
      await reconcileGeneratedPackageJsonName(projectPath, projectName, directory);
      await installProjectDependencies(projectPath, packageManager);

      let tailwindAdded = false;
      if (customizations.tailwind) {
        if (customizations.tailwindVersion === 'v3') {
          await setupTailwindV3(projectPath, packageManager);
        } else {
          await setupTailwindV4(projectPath, packageManager);
        }
        tailwindAdded = true;
      }

      if (customizations.prettier) {
        await setupPrettier(projectPath, packageManager, ['dist', 'node_modules']);
      }

      if (tailwindAdded && customizations.shadcn) {
        await configureSourceAlias(projectPath, packageManager, customizations.typescript);
        if (customizations.framework === 'vue') {
          await setupShadcnVue(projectPath, packageManager);
        } else {
          logger.info('Initialising shadcn/ui...');
          const yarnFlavor = packageManager === 'yarn' ? detectYarnFlavor(projectPath) : undefined;
          const dlx = getDlxCommand(
            packageManager,
            'shadcn@latest',
            ['init', '--defaults', '--yes', '--template', 'vite', '--cwd', projectPath],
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
      }

      logger.info('');
      logger.info('Next steps:');
      logger.info(`  cd ${directory}`);
      logger.info(`  ${packageManager === 'npm' ? 'npm run dev' : `${packageManager} run dev`}`);
    });
  },
};
