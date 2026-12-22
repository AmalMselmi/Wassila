/** Returns the API's error code, "NETWORK_ERROR" if the server was unreachable, or "UNKNOWN". */
export function errorCode(error) {
  const code = error?.response?.data?.error?.code;
  if (code) return code;
  return error?.request ? 'NETWORK_ERROR' : 'UNKNOWN';
}