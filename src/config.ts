/**
 * Pure configuration resolution: turns raw (possibly invalid) user settings
 * into a validated, fully expanded config. No `vscode` import so it can be
 * unit tested in plain Node.
 */
import * as path from 'path';
import { isStyle, Style } from './audio/render';
import { BUNDLED_TAGS, BundledTagName } from './audio/synth';

export const SOURCES = ['tts', 'bundled', 'file'] as const;
export type Source = (typeof SOURCES)[number];

export const TRIGGERS = ['success', 'attempt'] as const;
export type Trigger = (typeof TRIGGERS)[number];

export const DEFAULTS = {
  enabled: true,
  source: 'tts' as Source,
  tagText: '${user} on the beat',
  style: 'metro' as Style,
  voice: '',
  boomVolume: 0.7,
  bundledTag: '808' as BundledTagName,
  customFile: '',
  volume: 80,
  trigger: 'success' as Trigger,
  cooldownSeconds: 5,
  showStatusBar: true,
};

export const MAX_TAG_TEXT = 200;

export type RawConfig = { [K in keyof typeof DEFAULTS]?: unknown };

export interface ResolvedConfig {
  enabled: boolean;
  source: Source;
  /** Tag text with placeholders expanded and whitespace collapsed. */
  tagText: string;
  style: Style;
  voice: string;
  boomVolume: number;
  bundledTag: BundledTagName;
  /** Absolute path, or '' when unset or not absolute after expansion. */
  customFile: string;
  volume: number;
  trigger: Trigger;
  cooldownMs: number;
  showStatusBar: boolean;
  /** Human readable problems found while resolving (shown in the log). */
  warnings: string[];
}

export interface ResolveEnv {
  username: string;
  homedir: string;
}

export function resolveConfig(raw: RawConfig, env: ResolveEnv): ResolvedConfig {
  const warnings: string[] = [];

  const source = pickEnum(raw.source, ['tts', 'bundled', 'file'] as const, DEFAULTS.source, 'source', warnings);
  const style = isStyle(raw.style) ? raw.style : warnDefault(raw.style, DEFAULTS.style, 'style', warnings);
  const bundledTag = isBundledTag(raw.bundledTag)
    ? raw.bundledTag
    : warnDefault(raw.bundledTag, DEFAULTS.bundledTag, 'bundledTag', warnings);
  const trigger = pickEnum(raw.trigger, ['success', 'attempt'] as const, DEFAULTS.trigger, 'trigger', warnings);

  let tagText = expandTagText(asString(raw.tagText, DEFAULTS.tagText), env.username);
  if (tagText.length === 0) {
    warnings.push('tagText is empty, using the default phrase');
    tagText = expandTagText(DEFAULTS.tagText, env.username);
  }
  if (tagText.length > MAX_TAG_TEXT) {
    warnings.push(`tagText is longer than ${MAX_TAG_TEXT} characters and was truncated`);
    tagText = tagText.slice(0, MAX_TAG_TEXT).trim();
  }

  let customFile = '';
  const rawFile = asString(raw.customFile, '').trim();
  if (rawFile) {
    const expanded = expandHome(rawFile, env.homedir);
    if (isAbsoluteAnyOs(expanded)) {
      customFile = expanded;
    } else {
      warnings.push(`customFile must be an absolute path (got "${rawFile}")`);
    }
  }
  let resolvedSource = source;
  if (source === 'file' && !customFile) {
    warnings.push('source is "file" but customFile is not set, using the bundled tag');
    resolvedSource = 'bundled';
  }

  return {
    enabled: asBool(raw.enabled, DEFAULTS.enabled),
    source: resolvedSource,
    tagText,
    style,
    voice: asString(raw.voice, '').trim(),
    boomVolume: clamp(asNumber(raw.boomVolume, DEFAULTS.boomVolume), 0, 1),
    bundledTag,
    customFile,
    volume: Math.round(clamp(asNumber(raw.volume, DEFAULTS.volume), 0, 100)),
    trigger,
    cooldownMs: Math.round(clamp(asNumber(raw.cooldownSeconds, DEFAULTS.cooldownSeconds), 0, 3600) * 1000),
    showStatusBar: asBool(raw.showStatusBar, DEFAULTS.showStatusBar),
    warnings,
  };
}

/** Replaces `${user}` and collapses whitespace (including newlines). */
export function expandTagText(text: string, username: string): string {
  const user = username.trim() || 'producer';
  return text.replace(/\$\{user\}/g, user).replace(/\s+/g, ' ').trim();
}

/** Expands a leading `~` to the home directory. */
export function expandHome(p: string, homedir: string): string {
  if (p === '~') return homedir;
  if (p.startsWith('~/') || p.startsWith('~\\')) return path.join(homedir, p.slice(2));
  return p;
}

/** Absolute on POSIX or Windows (drive letter or UNC), whatever we run on. */
export function isAbsoluteAnyOs(p: string): boolean {
  return path.posix.isAbsolute(p) || /^([a-zA-Z]:[\\/]|\\\\)/.test(p);
}

export function isBundledTag(v: unknown): v is BundledTagName {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(BUNDLED_TAGS, v);
}

function pickEnum<T extends string>(
  v: unknown,
  allowed: readonly T[],
  fallback: T,
  name: string,
  warnings: string[],
): T {
  if (typeof v === 'string' && (allowed as readonly string[]).includes(v)) return v as T;
  return warnDefault(v, fallback, name, warnings);
}

function warnDefault<T>(v: unknown, fallback: T, name: string, warnings: string[]): T {
  if (v !== undefined && v !== null && v !== '') {
    warnings.push(`invalid value for ${name}: ${JSON.stringify(v)}, using "${String(fallback)}"`);
  }
  return fallback;
}

function asString(v: unknown, fallback: string): string {
  return typeof v === 'string' ? v : fallback;
}

function asBool(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback;
}

function asNumber(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/** Stable cache key for a rendered TTS tag. */
export function renderCacheKey(parts: {
  text: string;
  voice: string;
  style: string;
  boomVolume: number;
  platform: string;
  version: number;
}): string {
  return JSON.stringify([parts.version, parts.platform, parts.text, parts.voice, parts.style, parts.boomVolume]);
}
