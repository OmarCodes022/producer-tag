# Publishing to the VSCode Marketplace

## 1. Try it locally first (no account needed)

```bash
cd vscode-extension
npm install
npm run build
npx vsce package --allow-missing-repository --no-dependencies
code --install-extension producer-tag-0.1.0.vsix
```

Reload the VSCode window (`Cmd+Shift+P` → "Developer: Reload Window"). You should see **$(megaphone) metro** in the status bar.

Uninstall anytime: `code --uninstall-extension omar.producer-tag`

## 2. Things to edit before publishing

In [package.json](package.json):

- `publisher` → your real marketplace publisher ID (step 3 below)
- `repository.url` → real GitHub URL
- `version` → bump on each publish

In [README.md](README.md) and [src/extension.ts](src/extension.ts):

- Replace `REPLACE_ME` with your GitHub username

Add an icon: drop a 128×128 PNG at `icon.png` and add to `package.json`:

```json
"icon": "icon.png"
```

## 3. Create a publisher account (one time, ~10 min)

1. Go to <https://dev.azure.com> and sign in with any Microsoft account (create one if needed).
2. Create an **organization** (default settings are fine).
3. Profile → **Personal Access Tokens** → **+ New Token**:
   - Name: `vscode-marketplace`
   - Organization: **All accessible organizations**
   - Expiration: your call (1 year is typical)
   - Scopes: click **Show all scopes** → under **Marketplace** check **Manage**
   - Create → **copy the token immediately** (shown once)
4. Go to <https://marketplace.visualstudio.com/manage> and create a publisher. The **ID** you pick here is what goes in `package.json`'s `publisher` field — it's permanent, lowercase, no spaces.

## 4. Log in and publish

```bash
cd vscode-extension
npx vsce login <your-publisher-id>     # paste the PAT when prompted
npx vsce publish                        # builds, packages, uploads
```

Your extension is live at
`https://marketplace.visualstudio.com/items?itemName=<publisher>.producer-tag`
within ~1 minute.

## 5. Subsequent publishes

```bash
# bump version
npm version patch    # 0.1.0 → 0.1.1
npx vsce publish
```

Or let vsce bump for you: `npx vsce publish patch` / `minor` / `major`.

## Gotchas

- The extension's listing requires a valid README (we have one) and LICENSE (we have one).
- A repo URL in `package.json` is required by the marketplace; `--allow-missing-repository` is for local packaging only.
- Extensions with `*` engine constraints get rejected. We use `^1.80.0` — fine.
- First publish sometimes takes 5-10 minutes to appear in search (direct URL works immediately).
