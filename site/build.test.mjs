import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

import { configScript, fillPage, readSettings } from './build.mjs';

const require = createRequire(import.meta.url);
const { toGhanaPhone } = require('./delete-account.js');

const GOOD = {
  SAMEWAY_SUPABASE_URL: 'https://abcdefghijklmnopqrst.supabase.co',
  SAMEWAY_PUBLISHABLE_KEY: 'sb_publishable_abc123',
  SAMEWAY_CONTACT_EMAIL: 'help@example.com',
  SAMEWAY_DEVELOPER_NAME: 'Kofi Mensah',
};

test('good settings are accepted, with 7 backup days by default', () => {
  const settings = readSettings(GOOD);
  assert.equal(settings.backupDays, '7');
  assert.equal(settings.contactEmail, 'help@example.com');
});

test('the secret key is refused', () => {
  assert.throws(
    () => readSettings({ ...GOOD, SAMEWAY_PUBLISHABLE_KEY: 'sb_secret_abc' }),
    /SECRET key/,
  );
});

test('missing or odd settings are refused', () => {
  assert.throws(() => readSettings({ ...GOOD, SAMEWAY_CONTACT_EMAIL: '' }), /EMAIL/);
  assert.throws(() => readSettings({ ...GOOD, SAMEWAY_SUPABASE_URL: 'https://evil.com' }), /URL/);
  assert.throws(() => readSettings({ ...GOOD, SAMEWAY_DEVELOPER_NAME: '' }), /NAME/);
});

test('values put into pages are HTML-escaped', () => {
  const settings = readSettings({ ...GOOD, SAMEWAY_DEVELOPER_NAME: '<b>Kofi</b> & Co' });
  assert.equal(
    fillPage('By {{DEVELOPER_NAME}}.', settings),
    'By &lt;b&gt;Kofi&lt;/b&gt; &amp; Co.',
  );
});

test('an unknown placeholder stops the build', () => {
  assert.throws(() => fillPage('{{NOPE}}', readSettings(GOOD)), /Unknown placeholder/);
});

test('config.js holds only the URL and the publishable key', () => {
  const script = configScript(readSettings(GOOD));
  assert.match(script, /^window\.SAMEWAY_CONFIG = \{"supabaseUrl":"https:/);
  assert.doesNotMatch(script, /help@example\.com/);
});

test('the web page reads Ghana numbers like the app', () => {
  assert.equal(toGhanaPhone('024 123 4567'), '+233241234567');
  assert.equal(toGhanaPhone('+233 24 123 4567'), '+233241234567');
  assert.equal(toGhanaPhone('+44 20 1234 5678'), null);
  assert.equal(toGhanaPhone('0301234567'), null);
});
