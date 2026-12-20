/**
 * THE WALL'S CALENDAR PAINT (the Keeper's panel-colors choice).
 *
 * A separate lane from the adding switch so the export names the setting by
 * itself: `calendar/panel-colors.json` exists only when the wall no longer
 * uses its default feed colors, and a restore that does not name it leaves the
 * panel default. The setting is display-only; it never reaches Google.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DB, Migration } from '../../../db.ts';
import type { ExportFile, RestorePeople } from '../../../module.ts';
import type { TextNormalization } from '../../../lib/text.ts';
import type { PanelColorMode } from '../types.ts';
import { panelColorMode, setPanelColorMode } from './store.ts';

export const READY: boolean = true;

export const MIGRATIONS: Migration[] = [
  {
    name: 'calendar/007_calendar_panel_colors.sql',
    sql: readFileSync(join(import.meta.dir, '..', 'migrations', '007_calendar_panel_colors.sql'), 'utf8'),
  },
];

export const PANEL_COLORS_FILE = 'calendar/panel-colors.json';
export const FILES: readonly string[] = [PANEL_COLORS_FILE];

export function exportPanelColors(db: DB, _text?: TextNormalization): ExportFile[] {
  const mode = panelColorMode(db);
  if (mode === 'default') return [];
  return [{ path: PANEL_COLORS_FILE, content: `${JSON.stringify({ version: 1, mode }, null, 2)}\n` }];
}

/** Reads exactly the one file and writes the one column; unknown shapes are refused. */
export function restorePanelColors(db: DB, file: ExportFile, _people: RestorePeople, _text: TextNormalization): void {
  if (typeof file.content !== 'string') throw new Error(`${PANEL_COLORS_FILE} is not a plain file`);
  let parsed: unknown;
  try {
    parsed = JSON.parse(file.content);
  } catch {
    throw new Error(`${PANEL_COLORS_FILE} is not JSON`);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error(`${PANEL_COLORS_FILE} is not an object`);
  const got = Object.keys(parsed).sort().join(',');
  if (got !== 'mode,version') throw new Error(`${PANEL_COLORS_FILE} must have exactly mode, version`);
  const value = parsed as { version: unknown; mode: unknown };
  if (value.version !== 1) throw new Error(`${PANEL_COLORS_FILE}: version must be 1`);
  if (value.mode !== 'default' && value.mode !== 'calendar') throw new Error(`${PANEL_COLORS_FILE}: mode must be default or calendar`);
  setPanelColorMode(db, value.mode as PanelColorMode);
}
