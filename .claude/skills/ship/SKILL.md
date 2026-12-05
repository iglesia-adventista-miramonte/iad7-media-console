---
name: ship
description: Make and publish a new release of Media Console. Raises the version, checks the code, writes the release notes, commits and tags the release, builds the Windows installer, and uploads it to GitHub Releases so the church computer updates itself. Use when the user says "ship", "release", "publish", "package", "package a new version", "make an installer", "new version", "send an update", "build for the church PC", or similar.
---

# Ship a new version

The installed app on the church computer updates itself from GitHub Releases
(`docs/SPEC.md` section 12). Shipping means: a new version number, a commit
and tag, and a GitHub release with the installer, `latest.yml` and the
`.blockmap`.

Follow these steps in order. Stop and tell the user if a step fails. Do not
skip a step to make the release go through.

If the user asks only for an installer to test ("make an installer", "build it
but don't publish"), run only steps 1–3 and then `npm run dist`. That builds
into `dist/` without a new version and without uploading.

## 1. Check that publishing can work

- `GH_TOKEN` must be set. Check it without showing it:
  `[ -n "$GH_TOKEN" ] && echo set || echo missing` (Bash) or
  `[bool]$env:GH_TOKEN` (PowerShell). If it is missing, stop and tell the user
  how to make one (below). Never ask the user to paste the token in the chat,
  and never write it in a file in the project.
- The repository must be public, or the church computer cannot download the
  update. If you cannot tell, ask once.

**How the user makes a token (once):** GitHub → Settings → Developer settings
→ Personal access tokens → Fine-grained tokens → Generate new token. Repository
access: only `iglesia-adventista-miramonte/iad7-media-console`. Permissions: Contents → Read and
write. Then, in a terminal on this computer: `setx GH_TOKEN "<the token>"`,
and restart Claude Code so it sees the new variable.

## 2. Check the working tree

Run `git status --short`.

- If there are uncommitted changes, show a short list and ask the user if they
  belong in this release. If yes, commit them first with a normal commit
  message that says what changed (not "release"). If no, stop: a release must
  be built from committed code only.
- Releases are made from `main`. If the branch is another one, say so and ask
  before you continue.
- Run `git fetch` and check that `main` is not behind `origin/main`.

## 3. Check the code

Run `npm run typecheck`. If it fails, show the errors and stop.

## 4. Decide the new version

Read `version` from `package.json`. Find the last release tag with
`git describe --tags --abbrev=0 --match "v*"` (there may be none yet; then use
all commits). List the commits since that tag with
`git log <tag>..HEAD --oneline`.

Pick the version bump from the user's words, or from the commits:

| Bump | When | Example |
|---|---|---|
| patch | Only fixes and small changes | 1.2.0 → 1.2.1 |
| minor | New features | 1.2.1 → 1.3.0 |
| major | Big changes, or data files from the old version no longer work | 1.3.0 → 2.0.0 |

If the user named a version or a bump type, use it. Otherwise choose one,
and tell the user which one and why in one line. If there are no commits
since the last tag, tell the user there is nothing new to ship and stop.

The first release is special: if there is no tag yet and the version is
`1.0.0`, ship `1.0.0` as it is (no bump).

## 5. Raise the version

Run `npm version <patch|minor|major|x.y.z> --no-git-tag-version`. This
changes `package.json` and `package-lock.json`.

## 6. Write the release notes

Add a new section at the top of `CHANGELOG.md` (make the file if it does not
exist, with a `# Changes` heading). Format:

```markdown
## 1.3.0 – 2026-10-29

- Short line per change, written for the media team, not for programmers.
```

Use plain, literal English (see `CLAUDE.md`). Group many small fixes into one
line. Leave out changes that only touch code structure or docs.

Also write only this version's lines (without the heading) to
`build/release-notes.md`. `electron-builder` puts this text on the GitHub
release. This file is not committed (it is in `.gitignore`).

## 7. Commit, tag and push

```bash
git add package.json package-lock.json CHANGELOG.md
git commit -m "Release v<version>"
git tag v<version>
git push origin main
git push origin v<version>
```

End the commit message with the attribution lines the session asks for. The
tag must be on GitHub before the upload, so the release points at this commit.

## 8. Build and publish

**On GitHub (the usual way).** Pushing the tag in step 7 starts the workflow
`.github/workflows/release.yml`. It builds on a Windows machine at GitHub,
takes this version's notes from `CHANGELOG.md`, makes the release and uploads
the files. Nothing has to be built here, so this also works from a cloud
session or from a computer that is not Windows. Follow the run with
`gh api repos/iglesia-adventista-miramonte/iad7-media-console/actions/runs?event=push`
(it takes about 10 minutes), then do the checks at the end of this step. If
the run fails, read its log, fix the cause, and run it again (re-run the
workflow, or delete and push the tag again if the fix needs a new commit).

**On this computer (only when GitHub cannot build).** The rest of this step.
Check first that no copy of the app is running from `dist/` (a running copy
locks the files).

Create the GitHub release first, with the release notes. If the release does
not exist yet, the two builds (installer and portable) each create one at the
same moment, and the files end up split over two releases with the same tag.
Make the JSON body with Node (so the notes are escaped correctly) in the
scratchpad, then:

```bash
node -e 'process.stdout.write(JSON.stringify({tag_name:"v<version>",name:"<version>",body:require("fs").readFileSync("build/release-notes.md","utf8")}))' > <scratchpad>/release.json
curl -s -o /dev/null -w "%{http_code}\n" -X POST -H "Authorization: Bearer $GH_TOKEN" \
  -H "Content-Type: application/json" --data @<scratchpad>/release.json \
  https://api.github.com/repos/iglesia-adventista-miramonte/iad7-media-console/releases
```

It must print `201`. Then run `npm run release` in the background (it takes
a few minutes). It builds the installer and uploads the files to that release.

When it finishes, check:

- `dist/Media Console Setup <version>.exe` and `dist/latest.yml` exist, and
  `latest.yml` has the new version.
- With the token, `GET https://api.github.com/repos/iglesia-adventista-miramonte/iad7-media-console/releases`
  shows exactly one release for `v<version>`, not a draft, with these 4 files:
  `Media-Console-Setup-<version>.exe`, its `.blockmap`, `latest.yml` and
  `Media-Console-<version>-portable.exe`. Use the token for this check:
  GitHub caches answers without a token, so they can be old.
- If there are two releases for the tag anyway, upload the missing files to
  the one that has `latest.yml`, delete the other one, and check again.
- Do not test the plain `latest.yml` download address before the upload ends:
  GitHub caches the "not found" answer for some minutes.

If the upload fails (for example the token is wrong), show the error. The
commit and tag are already pushed, and that is fine: fix the cause and run
`npm run release` again. It uploads to the same release.

## 9. Tell the user

Give:

- The new version and the release notes.
- The link to the GitHub release.
- What happens at church: the next time the app starts with internet, it
  downloads the update and shows "Version x.y.z is ready" in the top bar. It
  installs when the app closes. Nothing restarts during a service.
- The first install on a new computer is still by hand: download
  `Media Console Setup <version>.exe` from the release, run it, and click
  **More info** → **Run anyway** at the Windows warning.
