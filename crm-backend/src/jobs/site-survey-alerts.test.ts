import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const backendDirectory = fileURLToPath(new URL('../../', import.meta.url));
const tsxCommand = fileURLToPath(new URL('../../node_modules/tsx/dist/cli.mjs', import.meta.url));
const workerFile = fileURLToPath(new URL('./site-survey-alerts.ts', import.meta.url));

function runWorker(databaseUrl: string) {
  return spawnSync(process.execPath, [tsxCommand, workerFile], {
    cwd: backendDirectory,
    env: {
      NODE_ENV: 'test',
      POSTGRES_PRISMA_DATABASE_URL: databaseUrl,
      DATABASE_URL: '',
    },
    encoding: 'utf8',
    timeout: 30_000,
  });
}

test('worker exits with an error when its database connection is missing', () => {
  const result = runWorker('');
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Site survey alert worker failed/);
  assert.doesNotMatch(result.stdout, /check completed/);
});

test('worker failures do not expose database credentials', () => {
  const result = runWorker('postgresql://test:do-not-print-this@127.0.0.1:1/test?connect_timeout=1');
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Site survey alert worker failed/);
  assert.doesNotMatch(result.stderr + result.stdout, /do-not-print-this/);
});
