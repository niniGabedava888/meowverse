import { spawn, ChildProcess } from 'child_process';
import 'dotenv/config';

/**
 * E2E tests are black-box: we start the *built* app (`pnpm build` runs first, see test:e2e)
 * and hit it over HTTP. This avoids pushing the ESM-only @nestjs/* packages through Jest's
 * CommonJS transform, and tests exactly what ships.
 *
 * Uses DATABASE_URL_TEST when set so tests never touch dev data.
 */
export const E2E_PORT = 3100;

export default async function globalSetup() {
  const server: ChildProcess = spawn('node', ['dist/src/main'], {
    env: {
      ...process.env,
      NODE_ENV: 'test',
      PORT: String(E2E_PORT),
      DATABASE_URL: process.env.DATABASE_URL_TEST || process.env.DATABASE_URL,
      // Fake S3: presigning is a local computation, so it works offline. The endpoint refuses
      // connections so best-effort deletes fail fast (and are swallowed) instead of hanging.
      S3_BUCKET: 'meowverse-e2e',
      S3_REGION: 'us-east-1',
      S3_ENDPOINT: 'http://127.0.0.1:9',
      S3_FORCE_PATH_STYLE: 'true',
      S3_ACCESS_KEY_ID: 'e2e',
      S3_SECRET_ACCESS_KEY: 'e2e',
    },
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  (globalThis as any).__E2E_SERVER__ = server;

  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) throw new Error('E2E server exited during startup');
    try {
      const res = await fetch(`http://127.0.0.1:${E2E_PORT}/health`);
      if (res.ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  server.kill();
  throw new Error('E2E server did not become healthy within 30s');
}
