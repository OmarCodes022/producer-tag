/**
 * Picks a native, preinstalled audio player per OS. Pure: callers pass in a
 * lookup function telling which commands exist.
 *
 *   macOS   afplay (always present)
 *   Windows PowerShell + System.Media.SoundPlayer (WAV) or
 *           PresentationCore MediaPlayer (MP3 and friends), always present
 *   Linux   first available of pw-play, paplay, aplay (WAV), then
 *           ffplay, mpv, play (sox) as optional extras for other formats
 *
 * File paths are always passed as a separate argv entry or environment
 * variable, never interpolated into a shell string.
 */

export interface PlayerCommand {
  /** Short name used in logs. */
  name: string;
  command: string;
  args: string[];
  /** Extra environment variables (used to hand paths to PowerShell safely). */
  env?: Record<string, string>;
}

export type CommandLookup = (command: string) => string | undefined;

export interface PlayerRequest {
  platform: NodeJS.Platform;
  file: string;
  /** True when `file` is a WAV file. */
  isWav: boolean;
  /**
   * Volume 0..100 for players that need it. WAV files get their volume
   * applied in process before playback, so this is only used for other
   * formats.
   */
  volume: number;
}

const LINUX_WAV_PLAYERS = ['pw-play', 'paplay', 'aplay'] as const;
const LINUX_ANY_PLAYERS = ['ffplay', 'mpv', 'play'] as const;

export function selectPlayer(req: PlayerRequest, lookup: CommandLookup): PlayerCommand | undefined {
  switch (req.platform) {
    case 'darwin':
      return macPlayer(req, lookup);
    case 'win32':
      return windowsPlayer(req, lookup);
    default:
      // Linux and the BSDs.
      return unixPlayer(req, lookup);
  }
}

function macPlayer(req: PlayerRequest, lookup: CommandLookup): PlayerCommand | undefined {
  const afplay = lookup('afplay') ?? '/usr/bin/afplay';
  const args = req.isWav ? [] : ['-v', (req.volume / 100).toFixed(2)];
  return { name: 'afplay', command: afplay, args: [...args, req.file] };
}

export const WINDOWS_WAV_SCRIPT =
  '$p = New-Object System.Media.SoundPlayer $env:PRODUCER_TAG_FILE; $p.PlaySync()';

export const WINDOWS_MEDIA_SCRIPT = [
  'Add-Type -AssemblyName PresentationCore',
  '$p = New-Object System.Windows.Media.MediaPlayer',
  '$p.Volume = [double]$env:PRODUCER_TAG_VOLUME',
  '$p.Open([Uri]::new($env:PRODUCER_TAG_FILE))',
  '$i = 0; while (-not $p.NaturalDuration.HasTimeSpan -and $i -lt 50) { Start-Sleep -Milliseconds 100; $i++ }',
  '$p.Play()',
  '$ms = 3000; if ($p.NaturalDuration.HasTimeSpan) { $ms = [int]$p.NaturalDuration.TimeSpan.TotalMilliseconds + 200 }',
  'Start-Sleep -Milliseconds ([Math]::Min($ms, 30000))',
  '$p.Close()',
].join('; ');

function windowsPlayer(req: PlayerRequest, lookup: CommandLookup): PlayerCommand | undefined {
  const ps = lookup('powershell.exe') ?? lookup('pwsh.exe') ?? 'powershell.exe';
  const script = req.isWav ? WINDOWS_WAV_SCRIPT : WINDOWS_MEDIA_SCRIPT;
  return {
    name: 'powershell',
    command: ps,
    args: ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
    env: {
      PRODUCER_TAG_FILE: req.file,
      PRODUCER_TAG_VOLUME: (req.volume / 100).toFixed(2),
    },
  };
}

function unixPlayer(req: PlayerRequest, lookup: CommandLookup): PlayerCommand | undefined {
  if (req.isWav) {
    for (const name of LINUX_WAV_PLAYERS) {
      const cmd = lookup(name);
      if (cmd) return { name, command: cmd, args: name === 'aplay' ? ['-q', req.file] : [req.file] };
    }
  }
  for (const name of LINUX_ANY_PLAYERS) {
    const cmd = lookup(name);
    if (!cmd) continue;
    const vol = req.isWav ? 100 : req.volume;
    switch (name) {
      case 'ffplay':
        return {
          name,
          command: cmd,
          args: ['-nodisp', '-autoexit', '-loglevel', 'quiet', '-volume', String(vol), req.file],
        };
      case 'mpv':
        return { name, command: cmd, args: ['--no-video', '--really-quiet', `--volume=${vol}`, req.file] };
      case 'play':
        return { name, command: cmd, args: ['-q', '-v', (vol / 100).toFixed(2), req.file] };
    }
  }
  return undefined;
}

/** Install hint shown when no player was found (Linux only in practice). */
export function missingPlayerHint(platform: NodeJS.Platform, isWav: boolean): string {
  if (platform === 'darwin' || platform === 'win32') {
    return 'The built-in system player could not be started.';
  }
  return isWav
    ? 'No audio player found. Install PipeWire (pw-play), PulseAudio (paplay) or ALSA utils (aplay); most desktop distros ship one of them.'
    : 'No player for this audio format. Install ffmpeg (ffplay) or mpv, or convert your file to WAV.';
}
