function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable ${name}`);
  return value;
}

function integer(name: string, fallback: number): number {
  const value = Number(process.env[name] || fallback);
  if (!Number.isInteger(value) || value <= 0) throw new Error(`${name} must be a positive integer`);
  return value;
}

export function loadConfig() {
  return {
    databaseUrl: required('DATABASE_URL'),
    port: integer('PORT', 3000),
    corsOrigin: process.env.CORS_ORIGIN || '',
    instance: process.env.INSTANCE_NAME || 'api',
    workerIntervalMs: Math.min(integer('WORKER_INTERVAL_MS', 10_000), 30_000),
  };
}
