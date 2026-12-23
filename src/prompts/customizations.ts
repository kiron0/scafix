import { cancel, confirm, select } from '@clack/prompts';
import chalk from 'chalk';
import { APP_CONFIG } from '../config/index.js';
import { CliExitError } from '../utils/cli-error.js';
import { logger } from '../utils/logger.js';

export interface ViteReactCustomizations {
  framework: 'react' | 'vue';
  typescript: boolean;
  tailwind: boolean;
  tailwindVersion?: 'v3' | 'v4';
  shadcn: boolean;
  prettier: boolean;
}

export interface NextCustomizations {
  typescript: boolean;
  tailwind: boolean;
  shadcn: boolean;
  eslint: boolean;
  prettier: boolean;
  appRouter: boolean;
  srcDir: boolean;
}

export interface AstroCustomizations {
  template: 'minimal' | 'blog' | 'docs';
}

export interface SvelteKitCustomizations {
  template: 'minimal' | 'demo' | 'library';
  types: 'ts' | 'jsdoc';
}

export interface NuxtCustomizations {
  template: 'minimal' | 'content' | 'ui';
}

export interface NestCustomizations {
  language: 'ts' | 'js';
  strict: boolean;
}

export interface HonoCustomizations {
  template: 'nodejs' | 'bun' | 'cloudflare-workers' | 'vercel';
}

export interface ExpressCustomizations {
  typescript: boolean;
  pattern: 'mvc' | 'rest' | 'layered' | 'simple';
  eslint: boolean;
  prettier: boolean;
  cors: boolean;
  helmet: boolean;
  dotenv: boolean;
}

export interface NpmPackageCustomizations {
  typescript: boolean;
  buildTool: 'tsup' | 'rollup' | 'esbuild' | 'none';
  eslint: boolean;
  prettier: boolean;
  testFramework: 'vitest' | 'jest' | 'none';
}

export interface ExpoCustomizations {
  template: 'default' | 'default@sdk-55' | 'blank' | 'tabs' | 'bare-minimum';
}

export interface FastifyCustomizations {
  language: 'ts' | 'js';
}

export interface TauriCustomizations {
  template:
    'vanilla' | 'vanilla-ts' | 'react' | 'react-ts' | 'vue' | 'vue-ts' | 'svelte' | 'svelte-ts';
}

export interface T3Customizations {
  packages: string[];
  appRouter: boolean;
}

export interface T3Answers {
  appRouter: boolean;
  trpc: boolean;
  prisma: boolean;
  tailwind: boolean;
  nextAuth: boolean;
}

export interface PromptOptions<T> {
  yes?: boolean;
  answers?: Partial<T>;
}

type SelectOption<T> = { label: string; value: T; hint?: string };

export interface AngularCustomizations {
  style: 'css' | 'scss' | 'less';
  ssr: boolean;
  routing: boolean;
  zard: boolean;
}

class PromptCancelledError extends Error {
  constructor() {
    super('Prompt cancelled');
  }
}

function unwrapPromptResponse<T>(response: unknown): T | undefined {
  if (typeof response === 'symbol') {
    throw new PromptCancelledError();
  }

  return (response as T | null | undefined) ?? undefined;
}

async function askSelect<T extends string | boolean>(
  answer: T | undefined,
  message: string,
  options: SelectOption<T>[]
): Promise<T> {
  if (answer !== undefined) {
    return answer;
  }

  const response = await select<unknown>({ message, options: options as SelectOption<unknown>[] });
  return unwrapPromptResponse<T>(response) ?? options[0].value;
}

async function askConfirm(
  answer: boolean | undefined,
  message: string,
  initialValue: boolean
): Promise<boolean> {
  if (answer !== undefined) {
    return answer;
  }

  return unwrapPromptResponse<boolean>(await confirm({ message, initialValue })) ?? initialValue;
}

function askTypeScript(answer: boolean | undefined): Promise<boolean> {
  return askSelect(answer, 'Use TypeScript?', [
    { label: 'Yes', value: true },
    { label: 'No (JavaScript)', value: false },
  ]);
}

function askLanguage(answer: 'ts' | 'js' | undefined): Promise<'ts' | 'js'> {
  return askSelect(answer, 'Use TypeScript or JavaScript?', [
    { label: 'TypeScript', value: 'ts' },
    { label: 'JavaScript', value: 'js' },
  ]);
}

async function collectAnswers<T extends object>(
  options: PromptOptions<T>,
  defaults: T,
  ask: (answers: Partial<T>) => Promise<T>
): Promise<T> {
  if (options.yes) {
    return defaults;
  }

  try {
    return await ask(options.answers ?? {});
  } catch (error) {
    if (error instanceof PromptCancelledError) {
      logger.debug(`Prompt cancelled: ${error}`);
      cancel(chalk.cyan(APP_CONFIG.thankYouMessage));
      throw new CliExitError(130);
    }

    throw error;
  }
}

export async function promptViteReactCustomizations(
  options: PromptOptions<ViteReactCustomizations> = {}
): Promise<ViteReactCustomizations> {
  const defaults: ViteReactCustomizations = {
    framework: 'react',
    typescript: true,
    tailwind: false,
    shadcn: false,
    prettier: false,
  };

  return collectAnswers(options, defaults, async (answers) => {
    const framework = await askSelect(answers.framework, 'Select Vite framework:', [
      { label: 'React', value: 'react' },
      { label: 'Vue', value: 'vue' },
    ]);
    const typescript = await askTypeScript(answers.typescript);
    const tailwind = await askConfirm(answers.tailwind, 'Add Tailwind CSS?', false);
    const tailwindVersion = tailwind
      ? await askSelect(answers.tailwindVersion, 'Tailwind CSS version:', [
          { label: 'v4 (Latest)', value: 'v4' },
          { label: 'v3 (Stable)', value: 'v3' },
        ])
      : undefined;
    const shadcn =
      tailwindVersion === 'v4'
        ? await askConfirm(
            answers.shadcn,
            framework === 'vue' ? 'Add shadcn-vue?' : 'Add shadcn/ui?',
            false
          )
        : false;
    const prettier = await askConfirm(answers.prettier, 'Add Prettier?', false);

    return {
      framework,
      typescript,
      tailwind,
      ...(tailwindVersion ? { tailwindVersion } : {}),
      shadcn,
      prettier,
    };
  });
}

export async function promptNextCustomizations(
  options: PromptOptions<NextCustomizations> = {}
): Promise<NextCustomizations> {
  const defaults: NextCustomizations = {
    typescript: true,
    tailwind: true,
    shadcn: false,
    eslint: true,
    prettier: false,
    appRouter: true,
    srcDir: true,
  };

  return collectAnswers(options, defaults, async (answers) => {
    const typescript = await askTypeScript(answers.typescript);
    const tailwind = await askConfirm(answers.tailwind, 'Add Tailwind CSS?', true);
    const shadcn = tailwind ? await askConfirm(answers.shadcn, 'Add shadcn/ui?', false) : false;

    return {
      typescript,
      tailwind,
      shadcn,
      eslint: await askConfirm(answers.eslint, 'Add ESLint?', true),
      prettier: await askConfirm(answers.prettier, 'Add Prettier?', false),
      appRouter: await askConfirm(answers.appRouter, 'Use App Router?', true),
      srcDir: await askConfirm(answers.srcDir, 'Use src/ directory?', true),
    };
  });
}

export async function promptAstroCustomizations(
  options: PromptOptions<AstroCustomizations> = {}
): Promise<AstroCustomizations> {
  return collectAnswers(options, { template: 'minimal' }, async (answers) => ({
    template: await askSelect(answers.template, 'Select Astro template:', [
      { label: 'Minimal', hint: 'Smallest Astro starter', value: 'minimal' },
      { label: 'Blog', hint: 'Content-focused starter', value: 'blog' },
      { label: 'Docs', hint: 'Documentation-focused starter', value: 'docs' },
    ]),
  }));
}

export async function promptSvelteKitCustomizations(
  options: PromptOptions<SvelteKitCustomizations> = {}
): Promise<SvelteKitCustomizations> {
  return collectAnswers(options, { template: 'minimal', types: 'ts' }, async (answers) => ({
    template: await askSelect(answers.template, 'Select SvelteKit template:', [
      { label: 'Minimal', hint: 'Smallest app starter', value: 'minimal' },
      { label: 'Demo', hint: 'Feature-rich demo app', value: 'demo' },
      { label: 'Library', hint: 'Reusable package starter', value: 'library' },
    ]),
    types: await askSelect(answers.types, 'Type checking mode:', [
      { label: 'TypeScript', value: 'ts' },
      { label: 'JSDoc / CheckJS', value: 'jsdoc' },
    ]),
  }));
}

export async function promptNuxtCustomizations(
  options: PromptOptions<NuxtCustomizations> = {}
): Promise<NuxtCustomizations> {
  return collectAnswers(options, { template: 'minimal' }, async (answers) => ({
    template: await askSelect(answers.template, 'Select Nuxt template:', [
      { label: 'Minimal', hint: 'Lean Nuxt 4 starter', value: 'minimal' },
      { label: 'Content', hint: 'Content-driven website starter', value: 'content' },
      { label: 'UI', hint: 'Nuxt UI starter', value: 'ui' },
    ]),
  }));
}

export async function promptNestCustomizations(
  options: PromptOptions<NestCustomizations> = {}
): Promise<NestCustomizations> {
  return collectAnswers(options, { language: 'ts', strict: true }, async (answers) => {
    const language = await askLanguage(answers.language);

    return {
      language,
      strict:
        language === 'ts'
          ? await askConfirm(answers.strict, 'Enable strict TypeScript mode?', true)
          : false,
    };
  });
}

export async function promptHonoCustomizations(
  options: PromptOptions<HonoCustomizations> = {}
): Promise<HonoCustomizations> {
  return collectAnswers(options, { template: 'nodejs' }, async (answers) => ({
    template: await askSelect(answers.template, 'Select Hono runtime template:', [
      { label: 'Node.js', value: 'nodejs' },
      { label: 'Bun', value: 'bun' },
      { label: 'Cloudflare Workers', value: 'cloudflare-workers' },
      { label: 'Vercel', value: 'vercel' },
    ]),
  }));
}

export async function promptExpressCustomizations(
  options: PromptOptions<ExpressCustomizations> = {}
): Promise<ExpressCustomizations> {
  const defaults: ExpressCustomizations = {
    typescript: true,
    pattern: 'mvc',
    eslint: true,
    prettier: false,
    cors: false,
    helmet: false,
    dotenv: true,
  };

  return collectAnswers(options, defaults, async (answers) => ({
    typescript: await askTypeScript(answers.typescript),
    pattern: await askSelect(answers.pattern, 'Select architecture pattern:', [
      {
        label: 'MVC (Model-View-Controller)',
        hint: 'Separates concerns into models, views, and controllers',
        value: 'mvc',
      },
      {
        label: 'REST API',
        hint: 'RESTful API with routes, controllers, and services',
        value: 'rest',
      },
      {
        label: 'Layered Architecture',
        hint: 'Presentation, Business, and Data layers',
        value: 'layered',
      },
      {
        label: 'Simple',
        hint: 'Minimal structure with routes and middleware',
        value: 'simple',
      },
    ]),
    eslint: await askConfirm(answers.eslint, 'Add ESLint?', true),
    prettier: await askConfirm(answers.prettier, 'Add Prettier?', false),
    cors: await askConfirm(answers.cors, 'Add CORS support?', false),
    helmet: await askConfirm(answers.helmet, 'Add Helmet (security headers)?', false),
    dotenv: await askConfirm(answers.dotenv, 'Add dotenv for environment variables?', true),
  }));
}

export async function promptNpmPackageCustomizations(
  options: PromptOptions<NpmPackageCustomizations> = {}
): Promise<NpmPackageCustomizations> {
  const defaults: NpmPackageCustomizations = {
    typescript: true,
    buildTool: 'tsup',
    eslint: true,
    prettier: false,
    testFramework: 'none',
  };

  return collectAnswers(options, defaults, async (answers) => {
    const typescript = await askTypeScript(answers.typescript);
    const buildTool = typescript
      ? await askSelect(answers.buildTool, 'Select build tool:', [
          { label: 'tsup', hint: 'Fast, zero-config bundler (Recommended)', value: 'tsup' },
          { label: 'Rollup', hint: 'Module bundler with tree-shaking', value: 'rollup' },
          { label: 'esbuild', hint: 'Extremely fast JavaScript bundler', value: 'esbuild' },
          {
            label: 'None (TypeScript compiler only)',
            hint: 'Use tsc directly',
            value: 'none',
          },
        ])
      : defaults.buildTool;

    return {
      typescript,
      buildTool,
      eslint: await askConfirm(answers.eslint, 'Add ESLint?', true),
      prettier: await askConfirm(answers.prettier, 'Add Prettier?', false),
      testFramework: await askSelect(answers.testFramework, 'Add test setup?', [
        { label: 'None', value: 'none' },
        { label: 'Vitest', hint: 'Fast, Vite-native test runner', value: 'vitest' },
        { label: 'Jest', hint: 'Widely adopted, great ecosystem', value: 'jest' },
      ]),
    };
  });
}

export async function promptExpoCustomizations(
  options: PromptOptions<ExpoCustomizations> = {}
): Promise<ExpoCustomizations> {
  return collectAnswers(options, { template: 'default' }, async (answers) => ({
    template: await askSelect(answers.template, 'Select Expo template:', [
      { label: 'Default', hint: 'Recommended Expo starter (latest SDK)', value: 'default' },
      { label: 'Blank', hint: 'Minimal blank project', value: 'blank' },
      { label: 'Tabs', hint: 'Tab navigation starter', value: 'tabs' },
      { label: 'Bare minimum', hint: 'Bare React Native project', value: 'bare-minimum' },
    ]),
  }));
}

export async function promptFastifyCustomizations(
  options: PromptOptions<FastifyCustomizations> = {}
): Promise<FastifyCustomizations> {
  return collectAnswers(options, { language: 'ts' }, async (answers) => ({
    language: await askLanguage(answers.language),
  }));
}

export async function promptTauriCustomizations(
  options: PromptOptions<TauriCustomizations> = {}
): Promise<TauriCustomizations> {
  return collectAnswers(options, { template: 'react-ts' }, async (answers) => ({
    template: await askSelect(answers.template, 'Select Tauri frontend template:', [
      { label: 'React + TypeScript', value: 'react-ts' },
      { label: 'React', value: 'react' },
      { label: 'Vue + TypeScript', value: 'vue-ts' },
      { label: 'Vue', value: 'vue' },
      { label: 'Svelte + TypeScript', value: 'svelte-ts' },
      { label: 'Svelte', value: 'svelte' },
      { label: 'Vanilla + TypeScript', value: 'vanilla-ts' },
      { label: 'Vanilla', value: 'vanilla' },
    ]),
  }));
}

export async function promptT3Customizations(
  options: PromptOptions<T3Answers> = {}
): Promise<T3Customizations> {
  const defaults: T3Answers = {
    appRouter: true,
    trpc: true,
    prisma: true,
    tailwind: true,
    nextAuth: false,
  };

  const { appRouter, ...packages } = await collectAnswers(options, defaults, async (answers) => ({
    appRouter: await askConfirm(answers.appRouter, 'Use App Router?', true),
    trpc: await askConfirm(answers.trpc, 'Add tRPC?', true),
    prisma: await askConfirm(answers.prisma, 'Add Prisma?', true),
    tailwind: await askConfirm(answers.tailwind, 'Add Tailwind CSS?', true),
    nextAuth: await askConfirm(answers.nextAuth, 'Add NextAuth.js?', false),
  }));

  return {
    packages: (['tailwind', 'trpc', 'prisma', 'nextAuth'] as const).filter(
      (name) => packages[name]
    ),
    appRouter,
  };
}

export async function promptAngularCustomizations(
  options: PromptOptions<AngularCustomizations> = {}
): Promise<AngularCustomizations> {
  const defaults: AngularCustomizations = { style: 'css', ssr: false, routing: true, zard: false };

  return collectAnswers(options, defaults, async (answers) => {
    const style = await askSelect(answers.style, 'Stylesheet format:', [
      { label: 'CSS', value: 'css' },
      { label: 'SCSS', value: 'scss' },
      { label: 'Less', value: 'less' },
    ]);

    return {
      style,
      ssr: await askConfirm(answers.ssr, 'Enable server-side rendering (SSR)?', false),
      routing: await askConfirm(answers.routing, 'Add routing?', true),
      zard: style === 'css' ? await askConfirm(answers.zard, 'Add zard/ui?', false) : false,
    };
  });
}
