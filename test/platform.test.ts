import assert from 'node:assert/strict';
import { test } from 'node:test';
import { missingPlayerHint, selectPlayer, WINDOWS_MEDIA_SCRIPT, WINDOWS_WAV_SCRIPT } from '../src/platform/player';
import { selectTts, WINDOWS_TTS_SCRIPT } from '../src/platform/tts';
import { which } from '../src/platform/which';

const has = (...cmds: string[]) => (c: string) => (cmds.includes(c) ? `/usr/bin/${c}` : undefined);
const none = () => undefined;

test('which: POSIX PATH search', () => {
  const found = which('paplay', {
    platform: 'linux',
    PATH: '/nope:/usr/bin',
    isExecutable: (f) => f === '/usr/bin/paplay',
  });
  assert.equal(found, '/usr/bin/paplay');
  assert.equal(which('ghost', { platform: 'linux', PATH: '/usr/bin', isExecutable: () => false }), undefined);
  assert.equal(which('/opt/x/play', { platform: 'linux', PATH: '', isExecutable: (f) => f === '/opt/x/play' }), '/opt/x/play');
});

test('which: Windows PATHEXT and quoted PATH entries', () => {
  const seen: string[] = [];
  const found = which('powershell', {
    platform: 'win32',
    PATH: 'C:\\Tools;"C:\\Windows\\System32\\WindowsPowerShell\\v1.0"',
    PATHEXT: '.COM;.EXE',
    isExecutable: (f) => {
      seen.push(f);
      return f === 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.EXE';
    },
  });
  assert.equal(found, 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.EXE');
  assert.ok(seen.includes('C:\\Tools\\powershell.COM'));
  const exact = which('pwsh.exe', { platform: 'win32', PATH: 'C:\\ps', isExecutable: (f) => f === 'C:\\ps\\pwsh.exe' });
  assert.equal(exact, 'C:\\ps\\pwsh.exe');
});

test('player: macOS uses afplay, volume flag only for non-WAV', () => {
  const wav = selectPlayer({ platform: 'darwin', file: '/t.wav', isWav: true, volume: 40 }, none)!;
  assert.equal(wav.command, '/usr/bin/afplay');
  assert.deepEqual(wav.args, ['/t.wav']);
  const mp3 = selectPlayer({ platform: 'darwin', file: '/t.mp3', isWav: false, volume: 40 }, has('afplay'))!;
  assert.deepEqual(mp3.args, ['-v', '0.40', '/t.mp3']);
});

test('player: Windows uses PowerShell, file passed via env not argv', () => {
  const file = "C:\\it's a \"tag\"; rm -rf.wav";
  const wav = selectPlayer({ platform: 'win32', file, isWav: true, volume: 80 }, none)!;
  assert.equal(wav.command, 'powershell.exe');
  assert.equal(wav.args.at(-1), WINDOWS_WAV_SCRIPT);
  assert.ok(!wav.args.join(' ').includes(file));
  assert.equal(wav.env?.PRODUCER_TAG_FILE, file);
  const mp3 = selectPlayer({ platform: 'win32', file: 'C:\\t.mp3', isWav: false, volume: 25 }, has('pwsh.exe'))!;
  assert.equal(mp3.command, '/usr/bin/pwsh.exe');
  assert.equal(mp3.args.at(-1), WINDOWS_MEDIA_SCRIPT);
  assert.equal(mp3.env?.PRODUCER_TAG_VOLUME, '0.25');
});

test('player: Linux preference order for WAV', () => {
  const pick = (...cmds: string[]) => selectPlayer({ platform: 'linux', file: '/t.wav', isWav: true, volume: 80 }, has(...cmds))?.name;
  assert.equal(pick('aplay', 'paplay', 'pw-play'), 'pw-play');
  assert.equal(pick('aplay', 'paplay'), 'paplay');
  assert.equal(pick('aplay'), 'aplay');
  assert.equal(pick('ffplay'), 'ffplay');
  assert.equal(pick(), undefined);
  const aplay = selectPlayer({ platform: 'linux', file: '/t.wav', isWav: true, volume: 80 }, has('aplay'))!;
  assert.deepEqual(aplay.args, ['-q', '/t.wav']);
});

test('player: Linux non-WAV needs ffplay, mpv or sox, with volume', () => {
  const req = { platform: 'linux' as const, file: '/t.mp3', isWav: false, volume: 60 };
  assert.equal(selectPlayer(req, has('pw-play', 'paplay', 'aplay')), undefined);
  assert.deepEqual(selectPlayer(req, has('ffplay'))!.args, ['-nodisp', '-autoexit', '-loglevel', 'quiet', '-volume', '60', '/t.mp3']);
  assert.ok(selectPlayer(req, has('mpv'))!.args.includes('--volume=60'));
  assert.deepEqual(selectPlayer(req, has('play'))!.args, ['-q', '-v', '0.60', '/t.mp3']);
  assert.equal(selectPlayer({ ...req, platform: 'freebsd' }, has('mpv'))!.name, 'mpv');
  assert.match(missingPlayerHint('linux', false), /ffplay/);
  assert.match(missingPlayerHint('linux', true), /paplay/);
});

const ttsReq = { textFile: '/tmp/t.txt', text: '-v evil', outFile: '/tmp/o.wav', voice: '' };

test('tts: macOS say writes WAV from a text file', () => {
  const c = selectTts({ ...ttsReq, platform: 'darwin', voice: 'Samantha' }, none)!;
  assert.equal(c.engine, 'say');
  assert.deepEqual(c.args, ['-v', 'Samantha', '-o', '/tmp/o.wav', '--file-format=WAVE', '--data-format=LEI16@22050', '-f', '/tmp/t.txt']);
});

test('tts: Windows System.Speech gets paths and voice via env', () => {
  const c = selectTts({ ...ttsReq, platform: 'win32', voice: 'Microsoft Zira Desktop' }, none)!;
  assert.equal(c.args.at(-1), WINDOWS_TTS_SCRIPT);
  assert.deepEqual(c.env, { PRODUCER_TAG_TEXT: '/tmp/t.txt', PRODUCER_TAG_OUT: '/tmp/o.wav', PRODUCER_TAG_VOICE: 'Microsoft Zira Desktop' });
});

test('tts: Linux engine order and graceful absence', () => {
  assert.equal(selectTts({ ...ttsReq, platform: 'linux' }, has('espeak', 'espeak-ng'))!.engine, 'espeak-ng');
  const es = selectTts({ ...ttsReq, platform: 'linux', voice: 'en-us+m3' }, has('espeak'))!;
  assert.deepEqual(es.args, ['-v', 'en-us+m3', '-w', '/tmp/o.wav', '-f', '/tmp/t.txt']);
  const pico = selectTts({ ...ttsReq, platform: 'linux', voice: 'en-GB' }, has('pico2wave'))!;
  assert.deepEqual(pico.args, ['-l', 'en-GB', '-w', '/tmp/o.wav', '--', '-v evil']);
  const picoNoLang = selectTts({ ...ttsReq, platform: 'linux', voice: 'en-us+m3' }, has('pico2wave'))!;
  assert.ok(!picoNoLang.args.includes('-l'));
  assert.equal(selectTts({ ...ttsReq, platform: 'linux' }, none), undefined);
});
