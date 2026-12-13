/**
 * Spawns the platform player picked by `selectPlayer`. Fire and forget: a
 * missing speaker or a broken player is logged, never thrown at the user in
 * the middle of a push.
 */
import { ChildProcess, spawn } from 'child_process';
import { CommandLookup, missingPlayerHint, selectPlayer } from './platform/player';

export class AudioPlayer {
  private current: ChildProcess | undefined;

  constructor(
    private readonly platform: NodeJS.Platform,
    private readonly lookup: CommandLookup,
    private readonly log: (msg: string) => void,
  ) {}

  /** Resolves when playback ends; rejects only if no player could start. */
  play(file: string, isWav: boolean, volume: number): Promise<void> {
    const cmd = selectPlayer({ platform: this.platform, file, isWav, volume }, this.lookup);
    if (!cmd) return Promise.reject(new Error(missingPlayerHint(this.platform, isWav)));

    this.stop();
    this.log(`playing with ${cmd.name}: ${file}`);
    return new Promise((resolve, reject) => {
      const child = spawn(cmd.command, cmd.args, {
        env: { ...process.env, ...cmd.env },
        stdio: 'ignore',
        windowsHide: true,
      });
      this.current = child;
      const safety = setTimeout(() => child.kill(), 60_000);
      child.on('error', (err) => {
        clearTimeout(safety);
        if (this.current === child) this.current = undefined;
        reject(new Error(`${cmd.name} could not start: ${err.message}. ${missingPlayerHint(this.platform, isWav)}`));
      });
      child.on('exit', (code, signal) => {
        clearTimeout(safety);
        if (this.current === child) this.current = undefined;
        if (code && code !== 0) this.log(`${cmd.name} exited with code ${code}`);
        else if (signal) this.log(`${cmd.name} stopped (${signal})`);
        resolve();
      });
    });
  }

  stop(): void {
    if (this.current && this.current.exitCode === null) {
      this.current.kill();
    }
    this.current = undefined;
  }
}
