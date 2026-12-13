/**
 * Resolves the configured tag into a playable file: a bundled sound, the
 * user's own file, or a text-to-speech render (cached on disk) with a
 * graceful fallback to the bundled sound when TTS is not available.
 */
import { execFile } from 'child_process';
import { createHash } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { applyVolumeWav, RENDER_VERSION, renderTagWav } from './audio/render';
import { isWav } from './audio/wav';
import { renderCacheKey, ResolvedConfig } from './config';
import { CommandLookup } from './platform/player';
import { missingTtsHint, selectTts } from './platform/tts';

export interface TagSourceDeps {
  extensionPath: string;
  storageDir: string;
  platform: NodeJS.Platform;
  lookup: CommandLookup;
  log: (msg: string) => void;
}

export interface PreparedTag {
  file: string;
  isWav: boolean;
  /** What is actually playing, for logs and tooltips. */
  label: string;
  /** Set when we had to fall back to the bundled tag, with the reason. */
  fallbackReason?: string;
}

export class TagSource {
  private readonly inflight = new Map<string, Promise<string>>();

  constructor(private readonly deps: TagSourceDeps) {}

  bundledFile(name: string): string {
    return path.join(this.deps.extensionPath, 'media', 'tags', `${name}.wav`);
  }

  async prepare(cfg: ResolvedConfig): Promise<PreparedTag> {
    const bundled = (reason?: string): PreparedTag => ({
      file: this.bundledFile(cfg.bundledTag),
      isWav: true,
      label: `bundled "${cfg.bundledTag}"`,
      fallbackReason: reason,
    });

    if (cfg.source === 'bundled') return bundled();

    if (cfg.source === 'file') {
      try {
        const fd = await fs.promises.open(cfg.customFile, 'r');
        const head = Buffer.alloc(12);
        await fd.read(head, 0, 12, 0);
        await fd.close();
        return { file: cfg.customFile, isWav: isWav(head), label: path.basename(cfg.customFile) };
      } catch (e) {
        return bundled(`custom file not readable: ${cfg.customFile} (${errMsg(e)})`);
      }
    }

    try {
      const file = await this.renderTts(cfg);
      return { file, isWav: true, label: `"${cfg.tagText}" (${cfg.style})` };
    } catch (e) {
      return bundled(errMsg(e));
    }
  }

  /** Returns a cached render, or synthesizes and processes a new one. */
  renderTts(cfg: ResolvedConfig): Promise<string> {
    const key = renderCacheKey({
      text: cfg.tagText,
      voice: cfg.voice,
      style: cfg.style,
      boomVolume: cfg.boomVolume,
      platform: this.deps.platform,
      version: RENDER_VERSION,
    });
    const hash = createHash('sha256').update(key).digest('hex').slice(0, 16);
    const out = path.join(this.deps.storageDir, 'renders', `tag-${hash}.wav`);
    if (fs.existsSync(out)) return Promise.resolve(out);

    let job = this.inflight.get(out);
    if (!job) {
      job = this.synthesize(cfg, out, hash).finally(() => this.inflight.delete(out));
      this.inflight.set(out, job);
    }
    return job;
  }

  private async synthesize(cfg: ResolvedConfig, out: string, hash: string): Promise<string> {
    const workDir = path.join(this.deps.storageDir, 'work');
    await fs.promises.mkdir(workDir, { recursive: true });
    await fs.promises.mkdir(path.dirname(out), { recursive: true });
    const textFile = path.join(workDir, `text-${hash}.txt`);
    const rawFile = path.join(workDir, `raw-${hash}.wav`);
    await fs.promises.writeFile(textFile, cfg.tagText, 'utf8');

    const cmd = selectTts(
      { platform: this.deps.platform, textFile, text: cfg.tagText, outFile: rawFile, voice: cfg.voice },
      this.deps.lookup,
    );
    if (!cmd) throw new Error(missingTtsHint(this.deps.platform));

    this.deps.log(`rendering tag with ${cmd.engine}: "${cfg.tagText}" (style ${cfg.style})`);
    try {
      await run(cmd.command, cmd.args, cmd.env, 30_000);
      const raw = await fs.promises.readFile(rawFile);
      const rendered = renderTagWav(raw, { style: cfg.style, boomVolume: cfg.boomVolume });
      const tmp = `${out}.${process.pid}.tmp`;
      await fs.promises.writeFile(tmp, rendered);
      await fs.promises.rename(tmp, out);
      await this.pruneRenders(out);
      return out;
    } catch (e) {
      throw new Error(`${cmd.engine} failed: ${errMsg(e)}`);
    } finally {
      await fs.promises.rm(textFile, { force: true });
      await fs.promises.rm(rawFile, { force: true });
    }
  }

  /** Keeps the render cache small: only the newest few renders survive. */
  private async pruneRenders(keep: string, max = 5): Promise<void> {
    const dir = path.dirname(keep);
    const entries = await fs.promises.readdir(dir).catch(() => [] as string[]);
    const files = await Promise.all(
      entries
        .filter((f) => f.startsWith('tag-') && f.endsWith('.wav'))
        .map(async (f) => {
          const full = path.join(dir, f);
          const st = await fs.promises.stat(full).catch(() => undefined);
          return { full, mtime: st?.mtimeMs ?? 0 };
        }),
    );
    files.sort((a, b) => b.mtime - a.mtime);
    for (const f of files.slice(max)) {
      if (f.full !== keep) await fs.promises.rm(f.full, { force: true });
    }
  }

  /**
   * For WAV files, bakes the playback volume into a cached copy so every
   * platform's player gets the same loudness without player specific flags.
   */
  async withVolume(tag: PreparedTag, volume: number): Promise<string> {
    if (!tag.isWav || volume >= 100) return tag.file;
    const st = await fs.promises.stat(tag.file);
    const hash = createHash('sha256')
      .update(JSON.stringify([tag.file, st.mtimeMs, st.size, volume]))
      .digest('hex')
      .slice(0, 16);
    const dir = path.join(this.deps.storageDir, 'playback');
    const out = path.join(dir, `play-${hash}.wav`);
    if (fs.existsSync(out)) return out;
    await fs.promises.mkdir(dir, { recursive: true });
    const scaled = applyVolumeWav(await fs.promises.readFile(tag.file), volume);
    await fs.promises.writeFile(out, scaled);
    for (const f of await fs.promises.readdir(dir).catch(() => [] as string[])) {
      const full = path.join(dir, f);
      if (full !== out) await fs.promises.rm(full, { force: true }).catch(() => undefined);
    }
    return out;
  }
}

function run(
  command: string,
  args: string[],
  env: Record<string, string> | undefined,
  timeout: number,
): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(
      command,
      args,
      { env: { ...process.env, ...env }, windowsHide: true, timeout },
      (err, _stdout, stderr) => {
        if (err) reject(new Error(stderr?.toString().trim() || err.message));
        else resolve();
      },
    );
  });
}

export function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
