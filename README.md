# producer-tag

> You're the artist. Your code is the beat. Every `git push` drops your tag.

Inspired by producers like Metro Boomin — *"If Young Metro don't trust you…"* — `producer-tag` plays a personal, effects-processed audio tag every time you push.

macOS for now. Uses `say` (TTS) + `sox` (effects) + `afplay` (playback). An 808-style sub-boom is synthesized on install and layered under your voice so it actually sounds like a tag, not like Siri.

## Install

```bash
brew install sox       # one-time dep
./install.sh
```

That:
- symlinks `producer-tag` into your PATH
- sets `git config --global core.hooksPath` to `~/.producer-tag/hooks`
- synthesizes an 808 boom at `~/.producer-tag/808.wav`
- seeds a default tag: *"if young $USER don't trust you, shoot a pull request"*

## Styles

| Style   | Vibe                              | What it does |
|---------|-----------------------------------|-----|
| `metro` | dark, pitched-down, big reverb    | pitch -3.5 semi, bass boost, hall reverb, slapback echo (default) |
| `chop`  | chipmunk / drill                  | pitch +4 semi, sped up 10%, short reverb |
| `khaled`| hype, compressed, shouty          | heavy compression + reverb, no pitch shift |

## Usage

```bash
producer-tag set "if young omar don't trust you"      # render w/ default style
producer-tag set --style chop "another one"           # pick a style
producer-tag set -v Daniel "we the best"              # pick a voice
producer-tag restyle khaled                           # re-render current phrase
producer-tag play                                     # preview
producer-tag status                                   # show config
producer-tag uninstall                                # unwire the global hook
```

Push any repo. Hear yourself.

## How it works

1. `say -o raw.aiff "<phrase>"` — macOS TTS into aiff
2. `sox raw.aiff vocal.wav <style fx chain>` — pitch / reverb / compression / echo
3. `sox -m vocal.wav 808.wav tag.wav` — layer the 808 boom under the vocal
4. A global `pre-push` hook backgrounds `afplay tag.wav` so it plays instantly and never blocks the push
5. If the current repo has its own `pre-push`, ours execs it afterward — nothing you had before is lost

## Notes

- Audio is backgrounded + errors silenced — a broken speaker never blocks a push.
- `core.hooksPath` is global. `producer-tag uninstall` unsets it.
- State lives in `~/.producer-tag/` (`tag.wav`, `808.wav`, `phrase`, `voice`, `style`).

## Roadmap

- Cross-platform: swap `say`/`afplay` for portable backends (`espeak` on Linux, PowerShell on Windows; `sox` already works everywhere).
- VSCode extension so the tag plays when you push from the source-control panel too.
- Bundled 808 library — different boom samples for different styles.
