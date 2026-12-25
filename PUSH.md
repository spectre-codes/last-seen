# Putting Last Seen online

You run these yourself. No agent has pushed anything or logged in anywhere.

## 1. Once, on github.com

- The repo `spectre-codes/last-seen` must exist and be **public** (GitHub Pages is free only for public repos). If it does not exist yet: https://github.com/new, name `last-seen`, public, and add **no** README, licence or .gitignore there.
- In that repo: Settings, Pages, "Build and deployment", Source: **GitHub Actions**.

## 2. Look before you push

```
cd ~/Projects/GenHacks/last-seen
git status                 # must say: nothing to commit, working tree clean
git log --oneline -8
```

## 3. Push

The work is on the branch `final-look`. The page is built from `main`.

```
git switch main
git merge --ff-only final-look
git push -u origin main
```

Git asks for a user name (`spectre-codes`) and a password. The password is a **personal access token**, not your GitHub password: https://github.com/settings/tokens, "Fine-grained", only this repo, permissions "Contents: read and write" and "Workflows: read and write" (the push contains a workflow file).

If the push is rejected because the repo already holds other commits, stop there. Do not use `--force`.

## 4. Check it

- The Actions tab shows "Test, build and deploy". It runs the unit tests, builds, and publishes. It has never run on GitHub before, so look at it.
- Then open https://spectre-codes.github.io/last-seen/ in a private window, and these, each with a reload:
  - `#/pacific` and `#/atlantic`
  - `#/proof`
  - `#/search`
  - `#/sealed`
- From this computer, a check for missing files on the public page:

```
node scripts/open_build.mjs /tmp/public.png https://spectre-codes.github.io/last-seen/
```

## 5. The sealed rounds

`#/sealed` reads `https://raw.githubusercontent.com/spectre-codes/last-seen-sealed/main/data/index.json`. Until the repo `last-seen-sealed` is public, with its files on the branch `main`, the page says "No live data" and shows no round. Nothing has to change here when it goes public. GitHub may serve an old copy for about 5 minutes.

## 6. After a later change

```
git switch main
git merge --ff-only final-look
git push
```

If a push breaks the page, `git revert <commit>` and `git push` bring the last good one back.
