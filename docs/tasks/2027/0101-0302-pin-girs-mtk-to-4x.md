---
status: completed
pipeline_phase: null
plan: null
base_ref: null
perspectives: null
retries_remaining: 1
check_command: "npm run build && npm run check:strict && npm run test:run && for t in .github/scripts/*.test.sh; do bash \"$t\" || exit 1; done && test \"$(grep -c '\"@girs/mtk-18\": \"4.9.0\"' package.json)\" = 2 && node -e \"const l=require('./package-lock.json');const bad=Object.entries(l.packages).filter(([k,v])=>k.startsWith('node_modules/@girs/')&&k!=='node_modules/@girs/gnome-shell'&&!v.version.startsWith('4.'));if(bad.length){console.error(bad.map(b=>b[0]+' '+b[1].version).join('\\n'));process.exit(1)}\""
assignee: null
branch: task/0101-0302-pin-girs-mtk-to-4x
created_at: 2026-12-31T18:02:32Z
updated_at: 2026-12-31T18:12:41Z
---

# build(deps): pin @girs/mtk-18 back to 4.9.0

## Overview

zatto targets GNOME Shell 50 (`"shell-version": ["50"]` in
`dist/metadata.json`) and keeps every `@girs/*` type package on the 4.x line
(`4.9.0`, with `@girs/gnome-shell` at `50.0.4`), because the 5.x line types
GNOME Shell 51 and would let calls to APIs missing from Shell 50 compile.
`@girs/mtk-18` alone was bumped to `5.6.0` by a Dependabot pull request
(#83) that was merged before the rule ignoring `@girs/*` major updates landed
in `.github/dependabot.yml`. That rule is in place now, so only the version
has to be put back.

Make these changes:

1. In `package.json`, set `@girs/mtk-18` to `4.9.0` in both
   `devDependencies` and `overrides`.
2. Run `npm install` to update `package-lock.json` (the `@haco-studio`
   registry is GitHub Packages, read through `.npmrc` with
   `NODE_AUTH_TOKEN`). No other package should change version.
3. If `tsc --build` reports errors with the 4.9.0 types, fix the source so it
   compiles. None are expected.

## Acceptance criteria

### Automated (pipeline-verified)

- [x] `@girs/mtk-18` is `4.9.0` in both `devDependencies` and `overrides` of
      `package.json`, and no `@girs/*` package other than
      `@girs/gnome-shell` resolves to a version outside 4.x in `package-lock.json`
      (gates in `check_command`).
- [x] The project builds (including `tsc --build`), passes
      `biome check --error-on-warnings`, and the unit tests and the release
      script tests pass (`check_command`).

### Before merge (verified outside the check command)

- [x] `npm ci` from a clean `node_modules` succeeds with the committed
      `package-lock.json`.
- [x] The release bundle is unchanged: `npm run build:release` on this branch
      and on `main` (each from a clean `npm ci`) produce `dist/extension.js`
      and `dist/prefs.js` that are byte-identical except for the
      `buildTimestamp` line (and any commit identifier embedded in the
      build). If anything else differs, stop and report the diff instead of
      committing.

## Out of scope

- Moving to the `@girs` 5.x line or GNOME Shell 51.
- Anything under `.github/`; the Dependabot rule already ignores `@girs/*`
  major updates.
- Other dependency updates.
