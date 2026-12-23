import { CliExitError } from './cli-error.js';

const controller = new AbortController();
let activeScaffolds = 0;

export const interruptSignal: AbortSignal = controller.signal;

export function interruptActiveScaffold(): boolean {
  if (activeScaffolds === 0 || controller.signal.aborted) {
    return false;
  }

  controller.abort();
  return true;
}

export function throwIfInterrupted(): void {
  if (controller.signal.aborted) {
    throw new CliExitError(130);
  }
}

export async function trackScaffold<T>(task: () => Promise<T>): Promise<T> {
  activeScaffolds += 1;
  try {
    return await task();
  } finally {
    activeScaffolds -= 1;
  }
}
