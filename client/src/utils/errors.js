/** Returns the API's error code, "NETWORK_ERROR" if the server was unreachable, or "UNKNOWN". */
export function errorCode(error) {
  const code = error?.response?.data?.error?.code;
  if (code) return code;
  return error?.request ? 'NETWORK_ERROR' : 'UNKNOWN';
}

/** For a VALIDATION_ERROR: returns { fieldName: true } for each field the server rejected. */
export function invalidFields(error) {
  const details = error?.response?.data?.error?.details;
  if (!Array.isArray(details)) return {};

  const fields = {};
  for (const item of details) {
    const name = String(item?.field ?? '').replace(/^body\./, '').split('.')[0];
    if (name) fields[name] = true;
  }
  return fields;
}