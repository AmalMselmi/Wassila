import crypto from 'node:crypto';
import { env } from '../config/env.js';

const key = Buffer.from(env.FILE_ENCRYPTION_KEY, 'hex');

/** AES-256-GCM: confidentiality and tamper detection, with a new random IV for every file. */
export function encryptBuffer(plain) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(plain), cipher.final()]);
  return { data, iv: iv.toString('hex'), authTag: cipher.getAuthTag().toString('hex') };
}

/** Throws if the data was modified or the key is wrong. */
export function decryptBuffer(data, ivHex, authTagHex) {
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(authTagHex, 'hex'));
  return Buffer.concat([decipher.update(data), decipher.final()]);
}