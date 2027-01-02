// Builds SameWay's public web pages (this folder) into _site/ for GitHub
// Pages. The Publish web pages workflow runs it. It fills in the contact
// details and Supabase settings from the repository's Actions variables,
// so they are set in one place (see docs/play-closed-test.md).
//
//   node site/build.mjs
import { copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Change this date whenever privacy.html changes.
export const POLICY_DATE = '2 January 2027';

const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (c) => HTML_ESCAPES[c]);
}

/** Checks the settings and returns them, or throws with a plain message. */
export function readSettings(env) {
  const get = (name) => (env[name] ?? '').trim();
  const settings = {
    supabaseUrl: get('SAMEWAY_SUPABASE_URL'),
    publishableKey: get('SAMEWAY_PUBLISHABLE_KEY'),
    contactEmail: get('SAMEWAY_CONTACT_EMAIL'),
    developerName: get('SAMEWAY_DEVELOPER_NAME'),
    backupDays: get('SAMEWAY_BACKUP_DAYS') || '7',
  };
  if (!/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(settings.supabaseUrl)) {
    throw new Error('SAMEWAY_SUPABASE_URL must look like https://<project ref>.supabase.co');
  }
  if (settings.publishableKey.startsWith('sb_secret_')) {
    throw new Error(
      'SAMEWAY_PUBLISHABLE_KEY holds the SECRET key. Use the publishable key, and make a new secret key in Supabase now.',
    );
  }
  if (!/^sb_publishable_[A-Za-z0-9_-]+$/.test(settings.publishableKey)) {
    throw new Error('SAMEWAY_PUBLISHABLE_KEY must be the publishable key (sb_publishable_...)');
  }
  if (!/^[^\s@<>"']+@[^\s@<>"']+\.[a-z]{2,}$/i.test(settings.contactEmail)) {
    throw new Error('SAMEWAY_CONTACT_EMAIL must be an email address');
  }
  if (settings.developerName.length < 2 || settings.developerName.length > 80) {
    throw new Error('SAMEWAY_DEVELOPER_NAME must be the name shown on Google Play');
  }
  if (!/^\d{1,3}$/.test(settings.backupDays)) {
    throw new Error('SAMEWAY_BACKUP_DAYS must be a number of days');
  }
  return settings;
}

/** Puts the settings into a page. Every value is HTML-escaped. */
export function fillPage(html, settings) {
  const values = {
    CONTACT_EMAIL: settings.contactEmail,
    DEVELOPER_NAME: settings.developerName,
    BACKUP_DAYS: settings.backupDays,
    POLICY_DATE,
  };
  return html.replace(/\{\{([A-Z_]+)\}\}/g, (match, name) => {
    if (!(name in values)) throw new Error(`Unknown placeholder ${match}`);
    return escapeHtml(values[name]);
  });
}

/** config.js for the delete account page. */
export function configScript(settings) {
  const config = { supabaseUrl: settings.supabaseUrl, publishableKey: settings.publishableKey };
  return `window.SAMEWAY_CONFIG = ${JSON.stringify(config)};\n`;
}

function build() {
  const here = dirname(fileURLToPath(import.meta.url));
  const root = join(here, '..');
  const out = join(root, '_site');
  const settings = readSettings(process.env);
  mkdirSync(join(out, 'vendor'), { recursive: true });
  for (const name of readdirSync(here)) {
    if (name.endsWith('.html')) {
      writeFileSync(join(out, name), fillPage(readFileSync(join(here, name), 'utf8'), settings));
    } else if (name.endsWith('.css') || name === 'delete-account.js') {
      copyFileSync(join(here, name), join(out, name));
    }
  }
  writeFileSync(join(out, 'config.js'), configScript(settings));
  // Supabase's browser library, from the installed package (no CDN).
  copyFileSync(
    join(root, 'node_modules/@supabase/supabase-js/dist/umd/supabase.js'),
    join(out, 'vendor/supabase.js'),
  );
  console.log(`Built the web pages into ${out}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    build();
  } catch (error) {
    console.error(`::error::${error.message}`);
    process.exit(1);
  }
}
