import { access, mkdir, mkdtemp, readFile, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  exec: vi.fn(),
  logger: {
    debug: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    success: vi.fn(),
    warn: vi.fn(),
  },
  promptViteReactCustomizations: vi.fn(),
}));

vi.mock('@clack/prompts', () => ({
  spinner: () => ({
    start: vi.fn(),
    stop: vi.fn(),
  }),
}));

vi.mock('../../src/prompts/customizations.js', () => ({
  promptViteReactCustomizations: mocks.promptViteReactCustomizations,
}));

vi.mock('../../src/utils/exec.js', () => ({
  exec: mocks.exec,
}));

vi.mock('../../src/utils/logger.js', () => ({
  logger: mocks.logger,
}));

import { viteReactAdapter } from '../../src/adapters/vite.adapter.js';

describe('viteReactAdapter', () => {
  let cwdSpy: ReturnType<typeof vi.spyOn>;
  let tempDir: string;

  beforeEach(async () => {
    vi.clearAllMocks();
    tempDir = await mkdtemp(join(tmpdir(), 'scafix-vite-adapter-'));
    cwdSpy = vi.spyOn(process, 'cwd').mockReturnValue(tempDir);
    mocks.exec.mockImplementation(async (_command, args, options) => {
      const projectName = args[2] as string | undefined;
      if (!projectName || options?.cwd !== tempDir) {
        return;
      }

      const projectPath = join(tempDir, projectName);
      await mkdir(join(projectPath, 'src'), { recursive: true });
      await writeFile(join(projectPath, 'src', 'index.css'), 'body {}\n');
      await writeFile(join(projectPath, 'vite.config.js'), 'export default { plugins: [] }\n');
      await writeFile(
        join(projectPath, 'package.json'),
        `${JSON.stringify({ name: projectName }, null, 2)}\n`
      );
    });
  });

  afterEach(async () => {
    cwdSpy.mockRestore();
    await rm(tempDir, { force: true, recursive: true });
  });

  it('uses shared customizations to select the Vite template in --yes mode', async () => {
    mocks.promptViteReactCustomizations.mockResolvedValue({
      framework: 'react',
      prettier: false,
      shadcn: false,
      tailwind: false,
      typescript: true,
    });

    await viteReactAdapter.create({
      packageManager: 'npm',
      projectName: 'demo-vite',
      yes: true,
    });

    expect(mocks.promptViteReactCustomizations).toHaveBeenCalledWith(
      expect.objectContaining({ yes: true })
    );
    expect(mocks.exec).toHaveBeenCalledWith(
      'npm',
      ['create', 'vite@latest', 'demo-vite', '--', '--template', 'react-ts', '--no-interactive'],
      expect.objectContaining({
        cwd: tempDir,
        stdio: 'inherit',
      })
    );
    expect(mocks.exec).toHaveBeenCalledWith(
      'npm',
      ['install'],
      expect.objectContaining({
        cwd: join(tempDir, 'demo-vite'),
        stdio: 'inherit',
      })
    );
  });

  it('applies JS template, tailwind v3, and prettier when requested', async () => {
    mocks.promptViteReactCustomizations.mockResolvedValue({
      framework: 'react',
      prettier: true,
      shadcn: false,
      tailwind: true,
      tailwindVersion: 'v3',
      typescript: false,
    });
    await viteReactAdapter.create({
      directory: 'demo-vite-js',
      packageManager: 'pnpm',
      projectName: 'demo-vite-js',
    });

    const projectPath = join(tempDir, 'demo-vite-js');

    expect(mocks.exec).toHaveBeenCalledWith(
      'pnpm',
      ['create', 'vite@latest', 'demo-vite-js', '--template', 'react', '--no-interactive'],
      expect.objectContaining({
        cwd: tempDir,
        stdio: 'inherit',
      })
    );
    expect(mocks.exec).toHaveBeenCalledWith(
      'pnpm',
      ['install'],
      expect.objectContaining({
        cwd: projectPath,
        stdio: 'inherit',
      })
    );
    expect(mocks.exec).toHaveBeenCalledWith(
      'pnpm',
      ['add', '-D', 'tailwindcss@^3', 'postcss', 'autoprefixer'],
      expect.objectContaining({
        cwd: projectPath,
        stdio: 'pipe',
      })
    );
    expect(await readFile(join(projectPath, 'tailwind.config.js'), 'utf8')).toContain('content');
    expect(JSON.parse(await readFile(join(projectPath, '.postcssrc.json'), 'utf8'))).toEqual({
      plugins: { autoprefixer: {}, tailwindcss: {} },
    });
    expect(mocks.exec).toHaveBeenCalledWith(
      'pnpm',
      ['add', '-D', 'prettier'],
      expect.objectContaining({
        cwd: projectPath,
        stdio: 'pipe',
      })
    );
    await expect(access(join(projectPath, '.prettierrc'))).resolves.toBeUndefined();
    expect(await readFile(join(projectPath, 'src', 'index.css'), 'utf8')).toContain(
      '@tailwind base;'
    );
  });

  it('writes the Tailwind v3 config in TypeScript for TypeScript projects', async () => {
    mocks.promptViteReactCustomizations.mockResolvedValue({
      framework: 'react',
      prettier: false,
      shadcn: false,
      tailwind: true,
      tailwindVersion: 'v3',
      typescript: true,
    });

    await viteReactAdapter.create({
      packageManager: 'npm',
      projectName: 'demo-vite-tw3',
      yes: true,
    });

    const projectPath = join(tempDir, 'demo-vite-tw3');
    expect(await readFile(join(projectPath, 'tailwind.config.ts'), 'utf8')).toContain(
      'const config: Config'
    );
    await expect(access(join(projectPath, 'tailwind.config.js'))).rejects.toThrow();
  });

  it('rejects shadcn with Tailwind v3 before creating anything', async () => {
    mocks.promptViteReactCustomizations.mockResolvedValue({
      framework: 'react',
      prettier: false,
      shadcn: false,
      tailwind: false,
      typescript: true,
    });

    await expect(
      viteReactAdapter.create({
        packageManager: 'npm',
        projectName: 'demo-vite-v3',
        shadcn: true,
        tailwind: true,
        tailwindVersion: 'v3',
        yes: true,
      })
    ).rejects.toThrow('shadcn needs Tailwind CSS v4');

    expect(mocks.exec).not.toHaveBeenCalled();
  });

  it('uses the selected package manager to run shadcn for bun projects', async () => {
    mocks.promptViteReactCustomizations.mockResolvedValue({
      framework: 'react',
      prettier: false,
      shadcn: true,
      tailwind: true,
      tailwindVersion: 'v4',
      typescript: true,
    });

    await viteReactAdapter.create({
      directory: 'demo-vite-bun',
      packageManager: 'bun',
      projectName: 'demo-vite-bun',
    });

    expect(mocks.exec).toHaveBeenCalledWith(
      'bun',
      ['install'],
      expect.objectContaining({
        cwd: join(tempDir, 'demo-vite-bun'),
        stdio: 'inherit',
      })
    );
    expect(mocks.exec).toHaveBeenCalledWith(
      'bunx',
      [
        'shadcn@latest',
        'init',
        '--defaults',
        '--yes',
        '--template',
        'vite',
        '--cwd',
        join(tempDir, 'demo-vite-bun'),
      ],
      expect.objectContaining({
        cwd: join(tempDir, 'demo-vite-bun'),
        stdio: 'inherit',
      })
    );
  });

  it('uses the Vue template and initialises shadcn-vue when requested', async () => {
    mocks.promptViteReactCustomizations.mockResolvedValue({
      framework: 'vue',
      prettier: false,
      shadcn: true,
      tailwind: true,
      tailwindVersion: 'v4',
      typescript: true,
    });
    mocks.exec.mockImplementation(async (_command, args, options) => {
      const projectName = args[2] as string | undefined;
      if (!projectName || options?.cwd !== tempDir) {
        return;
      }

      const projectPath = join(tempDir, projectName);
      await mkdir(join(projectPath, 'src'), { recursive: true });
      await writeFile(join(projectPath, 'src', 'style.css'), 'body {}\n');
      await writeFile(
        join(projectPath, 'vite.config.ts'),
        "import { defineConfig } from 'vite'\nimport vue from '@vitejs/plugin-vue'\nexport default defineConfig({\n  plugins: [vue()],\n})\n"
      );
      await writeFile(
        join(projectPath, 'tsconfig.json'),
        `${JSON.stringify({ compilerOptions: {}, references: [{ path: './tsconfig.app.json' }] }, null, 2)}\n`
      );
      await writeFile(
        join(projectPath, 'tsconfig.app.json'),
        `{
  "compilerOptions": {
    /* Vite writes JSONC here. */
  },
}\n`
      );
      await writeFile(
        join(projectPath, 'package.json'),
        `${JSON.stringify({ name: projectName }, null, 2)}\n`
      );
    });

    await viteReactAdapter.create({
      directory: 'demo-vite-vue',
      packageManager: 'npm',
      projectName: 'demo-vite-vue',
      yes: true,
    });

    const projectPath = join(tempDir, 'demo-vite-vue');
    const viteConfig = await readFile(join(projectPath, 'vite.config.ts'), 'utf8');
    const tsconfig = JSON.parse(await readFile(join(projectPath, 'tsconfig.json'), 'utf8')) as {
      compilerOptions: { baseUrl?: string; paths?: Record<string, string[]> };
    };
    const tsconfigApp = JSON.parse(
      await readFile(join(projectPath, 'tsconfig.app.json'), 'utf8')
    ) as {
      compilerOptions: { baseUrl?: string; paths?: Record<string, string[]> };
    };

    expect(mocks.exec).toHaveBeenCalledWith(
      'npm',
      ['create', 'vite@latest', 'demo-vite-vue', '--', '--template', 'vue-ts', '--no-interactive'],
      expect.objectContaining({
        cwd: tempDir,
        stdio: 'inherit',
      })
    );
    expect(mocks.exec).toHaveBeenCalledWith(
      'npm',
      ['install', '--save-dev', '@types/node'],
      expect.objectContaining({
        cwd: projectPath,
        stdio: 'pipe',
      })
    );
    expect(mocks.exec).toHaveBeenCalledWith(
      'npx',
      [
        '--yes',
        'shadcn-vue@latest',
        'init',
        '--defaults',
        '--base-color',
        'neutral',
        '--yes',
        '--cwd',
        projectPath,
      ],
      expect.objectContaining({
        cwd: projectPath,
        stdio: 'inherit',
      })
    );
    expect(viteConfig).toContain("import { fileURLToPath, URL } from 'node:url';");
    expect(viteConfig).toContain("fileURLToPath(new URL('./src', import.meta.url))");
    expect(tsconfig.compilerOptions.baseUrl).toBeUndefined();
    expect(tsconfig.compilerOptions.paths?.['@/*']).toEqual(['./src/*']);
    expect(tsconfigApp.compilerOptions.baseUrl).toBeUndefined();
    expect(tsconfigApp.compilerOptions.paths?.['@/*']).toEqual(['./src/*']);
    expect(await readFile(join(projectPath, 'src', 'style.css'), 'utf8')).toContain(
      '@import "tailwindcss";'
    );
  });

  it('reconciles package.json name from the requested project name when directory differs', async () => {
    mocks.promptViteReactCustomizations.mockResolvedValue({
      framework: 'react',
      prettier: false,
      shadcn: false,
      tailwind: false,
      typescript: true,
    });

    await viteReactAdapter.create({
      directory: 'apps/web',
      packageManager: 'npm',
      projectName: 'Marketing Site',
      yes: true,
    });

    const packageJson = JSON.parse(
      await readFile(join(tempDir, 'apps', 'web', 'package.json'), 'utf8')
    ) as { name: string };

    expect(packageJson.name).toBe('marketing-site');
  });

  it('rejects conflicting template and framework overrides instead of silently scaffolding a different app', async () => {
    mocks.promptViteReactCustomizations.mockResolvedValue({
      framework: 'react',
      prettier: false,
      shadcn: false,
      tailwind: false,
      typescript: true,
    });

    await expect(
      viteReactAdapter.create({
        framework: 'vue',
        packageManager: 'npm',
        projectName: 'demo-vite-conflict',
        template: 'react',
        yes: true,
      })
    ).rejects.toThrow(
      'Conflicting Vite overrides: --template react cannot be combined with --framework vue'
    );

    expect(mocks.exec).not.toHaveBeenCalled();
  });

  it('removes a scaffold-created git repository during direct adapter usage', async () => {
    mocks.promptViteReactCustomizations.mockResolvedValue({
      framework: 'react',
      prettier: false,
      shadcn: false,
      tailwind: false,
      typescript: true,
    });
    mocks.exec.mockImplementation(async (_command, args, options) => {
      const projectName = args[2] as string | undefined;
      if (!projectName || options?.cwd !== tempDir) {
        return;
      }

      const projectPath = join(tempDir, projectName);
      await mkdir(join(projectPath, '.git'), { recursive: true });
      await mkdir(join(projectPath, 'src'), { recursive: true });
      await writeFile(join(projectPath, 'src', 'index.css'), 'body {}\n');
      await writeFile(join(projectPath, 'vite.config.js'), 'export default { plugins: [] }\n');
      await writeFile(
        join(projectPath, 'package.json'),
        `${JSON.stringify({ name: projectName }, null, 2)}\n`
      );
    });

    await viteReactAdapter.create({
      packageManager: 'npm',
      projectName: 'demo-vite-git',
      yes: true,
    });

    await expect(access(join(tempDir, 'demo-vite-git', '.git'))).rejects.toThrow();
  });

  it('cleans up nested parent directories it created when shadcn setup fails', async () => {
    mocks.promptViteReactCustomizations.mockResolvedValue({
      framework: 'react',
      prettier: false,
      shadcn: true,
      tailwind: true,
      tailwindVersion: 'v4',
      typescript: true,
    });
    mocks.exec.mockImplementation(async (_command, args, options) => {
      const projectName = args[2] as string | undefined;
      if (projectName && options?.cwd === tempDir) {
        const projectPath = join(tempDir, projectName);
        await mkdir(join(projectPath, 'src'), { recursive: true });
        await writeFile(join(projectPath, 'src', 'index.css'), 'body {}\n');
        await writeFile(join(projectPath, 'vite.config.js'), 'export default { plugins: [] }\n');
        await writeFile(
          join(projectPath, 'package.json'),
          `${JSON.stringify({ name: projectName }, null, 2)}\n`
        );
        return;
      }

      if (args.includes('shadcn@latest')) {
        throw new Error('shadcn init failed');
      }
    });

    await expect(
      viteReactAdapter.create({
        directory: 'apps/demo-vite-failed',
        packageManager: 'npm',
        projectName: 'demo-vite-failed',
      })
    ).rejects.toThrow('shadcn init failed');

    await expect(access(join(tempDir, 'apps', 'demo-vite-failed'))).rejects.toThrow();
    await expect(access(join(tempDir, 'apps'))).rejects.toThrow();
  });

  it.each([
    {
      args: [
        'create',
        'vite@latest',
        'demo-vite-npm',
        '--',
        '--template',
        'react-ts',
        '--no-interactive',
      ],
      cmd: 'npm',
      packageManager: 'npm',
    },
    {
      args: [
        'create',
        'vite@latest',
        'demo-vite-pnpm',
        '--template',
        'react-ts',
        '--no-interactive',
      ],
      cmd: 'pnpm',
      packageManager: 'pnpm',
    },
    {
      args: ['create', 'vite', 'demo-vite-yarn', '--template', 'react-ts', '--no-interactive'],
      cmd: 'yarn',
      packageManager: 'yarn',
    },
    {
      args: [
        'create',
        'vite@latest',
        'demo-vite-bun',
        '--template',
        'react-ts',
        '--no-interactive',
      ],
      cmd: 'bun',
      packageManager: 'bun',
    },
  ])(
    'covers the Vite external CLI command mapping for $packageManager',
    async ({ args, cmd, packageManager }) => {
      mocks.promptViteReactCustomizations.mockResolvedValue({
        framework: 'react',
        prettier: false,
        shadcn: false,
        tailwind: false,
        typescript: true,
      });

      const projectName = `demo-vite-${packageManager}`;
      await viteReactAdapter.create({
        packageManager,
        projectName,
        yes: true,
      });

      expect(mocks.exec).toHaveBeenCalledWith(
        cmd,
        args,
        expect.objectContaining({
          cwd: tempDir,
          stdio: 'inherit',
        })
      );
    }
  );
});
