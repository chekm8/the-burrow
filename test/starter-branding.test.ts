import { describe, expect, test } from 'bun:test';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.ts';
import { readBranding, seedUsers } from '../server/seed.ts';

const ROOT = join(import.meta.dir, '..');

function walkFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist' || name.startsWith('.')) continue;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) out.push(...walkFiles(full));
    else if (/\.(ts|tsx|css|svg|json|md)$/.test(name)) out.push(full);
  }
  return out;
}

describe('ISC-13 configurable house branding and zero hardcoded legacy branding', () => {
  test('readBranding uses config defaults, custom config, and live env overrides', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'burrow-branding-test-'));
    const prev = {
      config: process.env.BURROW_FAMILY_CONFIG,
      house: process.env.BURROW_HOUSE_NAME,
      daily: process.env.BURROW_DAILY_TITLE,
      coin: process.env.BURROW_COIN_NAME,
    };
    const set = (key: string, value: string | undefined) => {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    };
    try {
      const defaultConfig = join(tmp, 'default.json');
      writeFileSync(
        defaultConfig,
        JSON.stringify({
          houseName: 'The Burrow',
          dailyTitle: 'The Daily Burrow',
          coinName: 'Burrow Koin',
          members: [],
        }),
      );
      set('BURROW_FAMILY_CONFIG', defaultConfig);
      set('BURROW_HOUSE_NAME', undefined);
      set('BURROW_DAILY_TITLE', undefined);
      set('BURROW_COIN_NAME', undefined);
      expect(readBranding()).toEqual({
        houseName: 'The Burrow',
        dailyTitle: 'The Daily Burrow',
        coinName: 'Burrow Koin',
      });

      const customConfig = join(tmp, 'custom.json');
      writeFileSync(
        customConfig,
        JSON.stringify({
          houseName: 'The Oak House',
          dailyTitle: 'The Daily Oak',
          coinName: 'Oak Koin',
          members: [
            { name: 'Alex', username: 'alex', role: 'admin', glyph: '🧭', sort: 10 },
            { name: 'Maya', username: 'maya', role: 'member', glyph: '🦊', sort: 20 },
          ],
        }),
      );
      set('BURROW_FAMILY_CONFIG', customConfig);
      expect(readBranding()).toEqual({
        houseName: 'The Oak House',
        dailyTitle: 'The Daily Oak',
        coinName: 'Oak Koin',
      });

      set('BURROW_HOUSE_NAME', 'The Env House');
      set('BURROW_DAILY_TITLE', 'The Env Daily');
      set('BURROW_COIN_NAME', 'Env Koin');
      expect(readBranding()).toEqual({
        houseName: 'The Env House',
        dailyTitle: 'The Env Daily',
        coinName: 'Env Koin',
      });

      const app = createApp(join(tmp, 'test.sqlite'));
      seedUsers(app.db);
      try {
        const res = await app.fetch(
          new Request('http://burrow.local/api/panel', { headers: { host: 'burrow.local' } }),
        );
        expect(res.status).toBe(200);
        const body = (await res.json()) as { branding: unknown };
        expect(body.branding).toEqual({
          houseName: 'The Env House',
          dailyTitle: 'The Env Daily',
          coinName: 'Env Koin',
        });
      } finally {
        app.db.close();
      }
    } finally {
      set('BURROW_FAMILY_CONFIG', prev.config);
      set('BURROW_HOUSE_NAME', prev.house);
      set('BURROW_DAILY_TITLE', prev.daily);
      set('BURROW_COIN_NAME', prev.coin);
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test('server/, client/, and shared/ contain zero hardcoded legacy Koin or family strings', () => {
    const forbidden = new RegExp(['K' + 'eith Koin', 'K' + 'eith Family', 'The K' + 'eiths'].join('|'), 'i');
    const hits: string[] = [];
    for (const dir of ['server', 'client', 'shared']) {
      for (const file of walkFiles(join(ROOT, dir))) {
        const text = readFileSync(file, 'utf8');
        if (forbidden.test(text)) hits.push(file.slice(ROOT.length + 1));
      }
    }
    expect(hits).toEqual([]);
  });
});
