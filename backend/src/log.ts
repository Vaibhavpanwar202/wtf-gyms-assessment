// Structured logs. Never pass connection strings, headers or request bodies here.
export function log(level: 'info' | 'error', message: string, fields: Record<string, unknown> = {}) {
  if (process.env.LOG_SILENT) return;
  process.stdout.write(JSON.stringify({ time: new Date().toISOString(), level, message, ...fields }) + '\n');
}
