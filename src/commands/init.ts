import { adapters } from '../adapters/index.js';
import { assertSupportedStackOverrides } from '../adapters/shared/prompting.js';
import { selectStack } from '../prompts/select-stack.js';
import type { CliOptions } from '../types/stack.js';
import { CliExitError } from '../utils/cli-error.js';
import { logger } from '../utils/logger.js';
import { reportCommandErrors, scaffoldProject } from './scaffold-project.js';

export async function initCommand(options: CliOptions = {}): Promise<void> {
  await reportCommandErrors(options, async () => {
    if (options.yes) {
      logger.error(
        'Non-interactive usage requires an explicit stack: use `scafix create <stack> --yes`.'
      );
      throw new CliExitError(1);
    }

    if (!process.stdin.isTTY) {
      logger.error(
        'Interactive init usage requires a TTY. Re-run in a terminal or use `scafix create <stack> --yes`.'
      );
      throw new CliExitError(1);
    }

    const adapter = await selectStack(adapters);
    if (!adapter) {
      return;
    }

    assertSupportedStackOverrides(adapter.id, options);

    logger.info(`Selected: ${adapter.name}`);
    logger.info('');

    if (await scaffoldProject(adapter, options)) {
      logger.info('');
      logger.success('Project created successfully!');
    }
  });
}
