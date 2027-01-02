// Explicit preload for historical characterization ONLY. Never load in current-policy tests.
// Usage with --require tsx/cjs --require ./tests/fixtures/historical-ownership.cjs
// The existing test fixtures disable external access and replace lib/db before calling handlers.
const path = require('node:path');
const file = require.resolve('../../lib/ownership/runtime.ts');
const database = require.resolve('../../lib/db.ts');
function isolated() {
  const db = require.cache[database]?.exports.db;
  if (!db || db.$connect || db.$queryRaw || !db.session || !db.lead) {
    throw Error('Historical characterization requires an isolated synthetic database');
  }
}
if (require.cache[file] || !process.argv[1] ||
    !/^(tests[\\/].*\.test\.ts|modules[\\/]security[\\/]tests[\\/]domain\.test\.ts|scripts[\\/]test-crm\.cjs)$/.test(path.relative(process.cwd(), process.argv[1])) ||
    process.argv[1].endsWith('ownership.test.ts')) throw Error('Historical fixture outside legacy suite');
require.cache[file] = {
  id: file, filename: file, loaded: true,
  exports: {
    permitted() { isolated(); return true; },
    dispatchScope(user) {
      isolated();
      return user.role === 'Salesperson'
        ? { wholesaler: { salesperson: { equals: user.fullName, mode: 'insensitive' } } } : {};
    },
  },
};
