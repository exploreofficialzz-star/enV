# enV manual deployment release gate

**Policy:** GitHub Actions builds and checks source changes. Vercel and Render are production release targets and must only be deployed manually after the task is complete and the release checklist has passed.

## Automatic build and deploy boundaries

- [x] GitHub Actions is the CI build authority. It runs the production build for pull requests targeting `main` and pushes to `main`.
- [x] The GitHub build workflow has read-only repository permissions and contains no Vercel or Render deploy commands, credentials, deploy hooks, or API calls.
- [x] Vercel Git deployments are disabled for every branch by `vercel.json` → `git.deploymentEnabled: false`. This prevents both PR preview deployments and main-branch deployments from Git events.
- [ ] Render service `enV` (`srv-datjdrugekts73b2oipg`) must have **Settings → Auto-Deploy → Off**. Its currently observed setting was `autoDeployTrigger: commit`; this service is not currently managed by a Render Blueprint, so changing a repository YAML file alone will not change the live setting.
- [ ] Confirm the Render Auto-Deploy setting is Off before merging this release-gate change to `main`. Until that is confirmed, keep this change on its feature branch; a push or merge to `main` would still deploy Render.

## Manual release checklist

Complete this checklist only when the implementation task is concluded:

- [ ] Implementation is complete; no known blocker remains.
- [ ] Review the exact commit SHA and changed files.
- [ ] GitHub Actions build and required checks are green for that exact SHA.
- [ ] Review database migration and environment-variable impact; perform any required migration as a deliberate release step.
- [ ] Confirm Vercel Git deployment remains disabled for all branches.
- [ ] Confirm Render `enV` Auto-Deploy remains Off.
- [ ] Manually start the Vercel deployment from the Vercel dashboard for the reviewed commit and intended environment.
- [ ] Manually start the Render deployment from the Render dashboard for the same reviewed commit.
- [ ] Verify the Vercel production deployment, the Render health endpoint, and the application’s critical flows.
- [ ] Record the deployed commit SHA and deployment URLs; monitor for regressions and roll back if needed.

## Operating rules

1. Never deploy as a side effect of a PR, a merge, a commit, or a file push.
2. Never add Vercel or Render credentials to the GitHub build workflow.
3. A green GitHub build is a validation result, not release approval.
4. Start each provider deployment only after the task is explicitly concluded and the manual release checklist has been reviewed.
5. If a provider setting cannot be verified, treat the release gate as **not passed** and do not merge or deploy.

## Current service references

- Vercel project: `envtools` (linked to `exploreofficialzz-star/enV`).
- Render service: `enV`, branch `main`, service URL `https://env-q3mq.onrender.com`.
- Render settings page: https://dashboard.render.com/web/srv-datjdrugekts73b2oipg/settings
