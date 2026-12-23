const windowsShell = process.env.ComSpec ?? 'cmd.exe';

export function toPlatformCommand(command: string, args: string[]): [string, string[]] {
  return process.platform === 'win32' && command !== process.execPath
    ? [windowsShell, ['/d', '/s', '/c', command, ...args]]
    : [command, args];
}
