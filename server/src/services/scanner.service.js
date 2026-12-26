/**
 * Extension point for malware scanning.
 *
 * No scanner is connected yet, so every file is reported as "not_scanned" and the platform never
 * claims that a document was checked. To connect an antivirus (for example ClamAV running as
 * another container), send the buffer to it here and return "clean", "infected" or "error".
 */
export async function scanDocument() {
  return { status: 'not_scanned' };
}