import { env } from '../../config/env.js';
import { consoleProvider } from './console.provider.js';

// A provider is an object: { name, send({ to, text }) -> Promise<{ status }> }
const providers = {
  console: consoleProvider,
};

export function getSmsProvider() {
  return providers[env.SMS_PROVIDER];
}

export function sendSms({ to, text }) {
  return getSmsProvider().send({ to, text });
}