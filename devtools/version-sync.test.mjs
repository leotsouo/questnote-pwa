// Guards against bumping src/version.js without the service worker (or vice versa): a stale
// CACHE_NAME keeps users on the old precache, so a runtime change silently never reaches them.
// service-worker.js is a classic script and cannot import version.js, so the literals are duplicated.
// The mailbox page code and the worker share one cache by name, and the health check looks for the
// version.js image cache name in the worker, so those two names must match as well.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { APP_VERSION, CACHE_NAME, MAILBOX_RUNTIME_CACHE, PET_IMAGE_CACHE } from '../src/version.js';

const workerSource = readFileSync(new URL('../service-worker.js', import.meta.url), 'utf8');

for (const [name, expected] of Object.entries({ CACHE_NAME, PET_IMAGE_CACHE, MAILBOX_RUNTIME_CACHE })) {
  test(`service-worker.js ${name} literal matches src/version.js`, () => {
    const declared = workerSource.match(new RegExp(`^const ${name} = '([^']+)';$`, 'm'));
    assert.ok(declared, `service-worker.js declares const ${name} as a string literal`);
    assert.equal(declared[1], expected);
  });
}

test('service-worker.js header comment states APP_VERSION', () => {
  const header = workerSource.match(/^\/\*\*\s+\* QuestNote Service Worker — V(\S+)\s/);
  assert.ok(header, 'service-worker.js starts with "QuestNote Service Worker — V<version>"');
  assert.equal(header[1], APP_VERSION);
});

test('CACHE_NAME carries the APP_VERSION build tag', () => {
  // Same tag getServiceWorkerRegisterUrl() uses: 3.17.1 -> v3171.
  const buildTag = APP_VERSION.replace(/\./g, '');
  assert.match(CACHE_NAME, new RegExp(`-v${buildTag}(-|$)`), `CACHE_NAME "${CACHE_NAME}" must contain -v${buildTag}`);
});
