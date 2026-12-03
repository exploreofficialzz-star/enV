# Dependency lock maintenance

enV pins shared toolchain dependencies in `package.json` overrides. Keep the lockfile in sync when changing those constraints:

1. Run `npm run refresh:dependency-lock` to update `package-lock.json` from the manifest.
2. Run `npm run verify:dependency-lock` on a clean install. It uses `npm ci` and then runs the project dependency audit.
3. Commit both `package.json` and `package-lock.json` together.

The current security overrides pin `minimatch` 11.0.10 and `cross-spawn` 7.1.0. The `typescript-eslint` toolchain is set to 8.74.0. Do not add exceptions to `scripts/check-npm-audit.mjs` merely to make a build pass; resolve or document the exact advisory and verify that the installed dependency tree no longer reports it.

The normal install and audit steps remain part of the authoritative Web CI. This note does not replace the full build, tests or application-level checks.
