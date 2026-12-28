---
name: publish
description: Publish the current version of Text Box Helper to GitHub. Checks that the version is ready, then gives the user the one command to run (publish.cmd). Use when the user asks to publish or release this plugin, or to run the publish command again.
---

# Publish Text Box Helper

`publish.cmd` commits everything in the folder, pushes `main` and creates the GitHub release with `text-box-helper.xpi`.

**Only the user runs it.** Never run it yourself, and never do its commit, push or release steps another way. Your job is to check that it will publish the right thing, then hand over the command.

`publish.cmd` is not in git (see `.git/info/exclude`). If it is missing, say so and stop.

## 1. Check

Read `publish.cmd` every time. It is rewritten for each version, so never rely on what it said before. Then run this in Git Bash, from the project folder:

```bash
V=$(node -p "require('./src/manifest.json').version")
echo "version: $V"
echo "branch: $(git branch --show-current)"
git fetch -q --tags origin && echo "commits missing from local main: $(git rev-list --count HEAD..origin/main)"
gh release view "v$V" --json url --jq '"ALREADY RELEASED: " + .url' 2>/dev/null || echo "not released yet"
echo "email: $(git config user.email)"
echo "versions in publish.cmd: $(grep -oE '[0-9]+\.[0-9]+\.[0-9]+' publish.cmd | sort -u | xargs)"
node test/test.js
for f in $(ls src); do unzip -p text-box-helper.xpi "$f" 2>/dev/null | cmp -s - "src/$f" && echo "same: $f" || echo "DIFFERENT: $f"; done
echo "files in xpi: $(unzip -Z1 text-box-helper.xpi | wc -l), in src: $(ls src | wc -l)"
git status --short
```

Everything here must be true:

| Check | If not |
| --- | --- |
| The version is not released yet | Nothing to publish. If the code changed since that release, it needs a new version in `src/manifest.json` and `updates.json` (the version and the link) |
| The branch is `main` | Stop. From another branch, the release would contain old code |
| No commits are missing from local `main` | The push would be rejected. The user runs `git pull --autostash` first |
| The email ends in `@users.noreply.github.com` | Stop. A private email would become public |
| `publish.cmd` has only this version | Update its version, commit message and release notes, and show the user the new text |
| The tests pass | Stop and show the output |
| Every file in the `.xpi` is the same as in `src`, with none missing or extra | Build it again (see `CLAUDE.md`), then check again |
| `git status` lists only files that belong to this version | Stop and ask. `publish.cmd` uses `git add .`, so everything listed becomes public |

The icons may show as DIFFERENT although they look the same: the copies in `src` carry extra hidden metadata (a `caBX` block). If only that differs, it is fine.

## 2. Hand over

Keep it short: the version, what is new in one sentence, and any problem. If nobody has tried this version in a real Zotero yet, say so. Then give the command:

```powershell
.\publish.cmd
```

## 3. Confirm

When the user says that it is done, check these before you call it published:

- `gh release view vX.Y.Z` shows `text-box-helper.xpi`, and it is not a draft
- the file from the public download link has the same SHA-256 as the local one
- `updates.json` on `main` has the new version (`gh api repos/{owner}/{repo}/contents/updates.json -H "Accept: application/vnd.github.raw"`)
