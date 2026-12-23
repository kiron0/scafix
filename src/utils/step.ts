import { isCliExitError } from './cli-error.js';
import { logger } from './logger.js';

export async function runStep<T>(
  messages: { start: string; done: string; failed: string },
  task: () => Promise<T>
): Promise<T> {
  logger.info(messages.start);
  try {
    const result = await task();
    logger.success(messages.done);
    return result;
  } catch (error) {
    if (!isCliExitError(error)) {
      logger.warn(messages.failed);
    }
    throw error;
  }
}
