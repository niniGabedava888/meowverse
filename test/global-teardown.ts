import type { ChildProcess } from 'child_process';

export default async function globalTeardown() {
  const server: ChildProcess | undefined = (globalThis as any).__E2E_SERVER__;
  server?.kill();
}
