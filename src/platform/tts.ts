/**
 * OS-native text-to-speech command selection. Pure: the caller provides a
 * command lookup and runs the returned command.
 *
 *   macOS   `say` (always present) writing 16 bit WAV
 *   Windows System.Speech via PowerShell (always present)
 *   Linux   espeak-ng, espeak or pico2wave (optional, any one of them)
 *
 * The phrase is passed through a UTF-8 text file (never as a shell string),
 * so quotes, dashes and unicode in the tag cannot break or inject anything.
 */
import { CommandLookup } from './player';

export interface TtsRequest {
  platform: NodeJS.Platform;
  /** File containing the phrase (UTF-8). */
  textFile: string;
  /** The phrase itself (only used by engines without file input). */
  text: string;
  /** Output WAV path. */
  outFile: string;
  /** Platform specific voice name, '' for the default. */
  voice: string;
}

export interface TtsCommand {
  engine: string;
  command: string;
  args: string[];
  env?: Record<string, string>;
}

export const WINDOWS_TTS_SCRIPT = [
  'Add-Type -AssemblyName System.Speech',
  '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer',
  'if ($env:PRODUCER_TAG_VOICE) { $s.SelectVoice($env:PRODUCER_TAG_VOICE) }',
  '$s.SetOutputToWaveFile($env:PRODUCER_TAG_OUT)',
  '$s.Speak([IO.File]::ReadAllText($env:PRODUCER_TAG_TEXT, [Text.Encoding]::UTF8))',
  '$s.Dispose()',
].join('; ');

export function selectTts(req: TtsRequest, lookup: CommandLookup): TtsCommand | undefined {
  switch (req.platform) {
    case 'darwin': {
      const say = lookup('say') ?? '/usr/bin/say';
      const voice = req.voice ? ['-v', req.voice] : [];
      return {
        engine: 'say',
        command: say,
        args: [...voice, '-o', req.outFile, '--file-format=WAVE', '--data-format=LEI16@22050', '-f', req.textFile],
      };
    }
    case 'win32': {
      const ps = lookup('powershell.exe') ?? lookup('pwsh.exe') ?? 'powershell.exe';
      return {
        engine: 'System.Speech',
        command: ps,
        args: ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', WINDOWS_TTS_SCRIPT],
        env: {
          PRODUCER_TAG_TEXT: req.textFile,
          PRODUCER_TAG_OUT: req.outFile,
          PRODUCER_TAG_VOICE: req.voice,
        },
      };
    }
    default: {
      for (const engine of ['espeak-ng', 'espeak'] as const) {
        const cmd = lookup(engine);
        if (cmd) {
          const voice = req.voice ? ['-v', req.voice] : [];
          return { engine, command: cmd, args: [...voice, '-w', req.outFile, '-f', req.textFile] };
        }
      }
      const pico = lookup('pico2wave');
      if (pico) {
        // pico2wave only takes language codes such as en-US or en-GB.
        const lang = /^[a-z]{2}-[A-Z]{2}$/.test(req.voice) ? ['-l', req.voice] : [];
        return { engine: 'pico2wave', command: pico, args: [...lang, '-w', req.outFile, '--', req.text] };
      }
      return undefined;
    }
  }
}

export function missingTtsHint(platform: NodeJS.Platform): string {
  if (platform === 'darwin') return 'macOS `say` was not found.';
  if (platform === 'win32') return 'Windows PowerShell speech synthesis is unavailable.';
  return 'No text-to-speech engine found. Install espeak-ng (for example `sudo apt install espeak-ng`, `sudo dnf install espeak-ng` or `sudo pacman -S espeak-ng`) to hear your own phrase. Playing the bundled tag instead.';
}
