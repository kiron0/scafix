import { execFileSync } from 'child_process';

const windowsShell = process.env.ComSpec ?? 'cmd.exe';

function execNpmSync(args: string[], options: Parameters<typeof execFileSync>[2]): string {
  if (process.platform === 'win32') {
    return execFileSync(windowsShell, ['/d', '/s', '/c', 'npm', ...args], options);
  }

  return execFileSync('npm', args, options);
}

export interface PackSummary {
  filename: string;
  files?: Array<{ path: string }>;
}

export function parsePackSummary(packOutput: string): PackSummary {
  const [summary] = Object.values(JSON.parse(packOutput) as Record<string, PackSummary>);
  return summary;
}

export function getPackedFileNames(projectPath: string, cachePath: string): string[] {
  const packOutput = execNpmSync(['pack', '--dry-run', '--json', '--cache', cachePath], {
    cwd: projectPath,
    encoding: 'utf8',
    stdio: 'pipe',
  });

  return (parsePackSummary(packOutput).files ?? []).map((file) => file.path);
}

export function runGeneratedCommand(
  projectPath: string,
  command: string,
  args: string[],
  extraEnv: NodeJS.ProcessEnv = {}
): string {
  try {
    return execFileSync(command, args, {
      cwd: projectPath,
      encoding: 'utf8',
      env: {
        ...process.env,
        ...extraEnv,
      },
      stdio: 'pipe',
    });
  } catch (error) {
    const commandError = error as Error & {
      code?: number | string;
      status?: number | null;
      signal?: string | null;
      stderr?: string | Buffer;
      stdout?: string | Buffer;
      output?: Array<string | Buffer | null>;
    };

    throw new Error(
      JSON.stringify(
        {
          args,
          code: commandError.code,
          command,
          signal: commandError.signal,
          status: commandError.status,
          stderr: commandError.stderr?.toString(),
          stdout: commandError.stdout?.toString(),
        },
        null,
        2
      ),
      { cause: error }
    );
  }
}
