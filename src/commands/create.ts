import { AVAILABLE_STACK_IDS_LABEL, getAdapterById } from '../adapters/index.js';
import { assertSupportedStackOverrides } from '../adapters/shared/prompting.js';
import type { CliOptions } from '../types/stack.js';
import { CliExitError } from '../utils/cli-error.js';
import { logger } from '../utils/logger.js';
import { reportCommandErrors, scaffoldProject } from './scaffold-project.js';

export async function createCommand(
  stackId: string | undefined,
  options: CliOptions = {}
): Promise<void> {
  await reportCommandErrors(options, async () => {
    // If no stack ID provided, we'll handle it in interactive mode
    if (!stackId) {
      logger.error('Stack ID is required. Use: scafix create <stack>');
      logger.info(`Available stacks: ${AVAILABLE_STACK_IDS_LABEL}`);
      throw new CliExitError(1);
    }

    const adapter = getAdapterById(stackId);
    if (!adapter) {
      logger.error(`Unknown stack: ${stackId}`);
      logger.info(`Available stacks: ${AVAILABLE_STACK_IDS_LABEL}`);
      throw new CliExitError(1);
    }

    assertSupportedStackOverrides(adapter.id, options);
    await scaffoldProject(adapter, options);
  });
}
