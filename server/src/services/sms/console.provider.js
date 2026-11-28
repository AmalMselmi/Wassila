import { env } from '../../config/env.js';
import { logger } from '../../utils/logger.js';

export const consoleProvider = {
  name: 'console',

  async send({ to, text }) {
    if (env.NODE_ENV === 'production') {
      throw new Error('The console SMS provider cannot be used in production');
    }
    // DEVELOPMENT ONLY: the message (which contains the one-time code) is shown in the terminal.
    const masked = `***${String(to).slice(-3)}`;
    logger.warn({ to: masked, text }, 'DEV ONLY: SMS not sent, printed here instead');
    return { status: 'not_configured' };
  },
};