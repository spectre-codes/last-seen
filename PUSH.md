# Putting Last Seen online

You run these yourself. No agent has pushed anything or logged in anywhere.

## 1. Once, on github.com

- The repo `spectre-codes/last-seen` must exist and be **public** (GitHub Pages is free only for public repos). If it does not exist yet: https://github.com/new, name `last-seen`, public, and add **no** README, licence or .gitignore there.
- In that repo: Settings, Pages, "Build and deployment", Source: **GitHub Actions**.

## 2. Look before you push

The version to publish is the tag `safe-2`. It was cloned into an empty folder, tested, built and opened at four screen sizes, and in Firefox. The older `safe-1` (`6a7bf49`) stays as it is, in case you want to go back.

```
cd ~/Projects/GenHacks/last-seen
git log --oneline -1 safe-2      # must end with: Final round: one light for each run, a calmer first screen, ...
```

## 3. Push

This publishes exactly `safe-2`. It does not matter which branch is open or whether work is going on: nothing in the folder changes, and nothing newer than the tag goes out.

```
git push origin safe-2:refs/heads/main
```

It sends about 27 MB, half of it the recorded film, so it can take a few minutes. Git asks for a user name (`spectre-codes`) and a password. The password is a **personal access token**, not your GitHub password: https://github.com/settings/tokens, "Fine-grained", only this repo, permissions "Contents: read and write" and "Workflows: read and write" (the push contains a workflow file).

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

## 6. A later version

Each version that may go public gets its own tag (`safe-3`, and so on), named in this file after all tests have passed on it. The command stays the same with the new tag:

```
git push origin safe-3:refs/heads/main
```

If a push breaks the page: in the Actions tab open the last good run of "Test, build and deploy" and press "Re-run all jobs". That puts the earlier version back without touching the code.
