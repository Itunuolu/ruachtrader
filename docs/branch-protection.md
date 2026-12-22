# Branch Protection Rules

These rules must be enforced on the `main` branch and any release branches
(`v*`) via the repository settings (Settings > Branches > Add rule).

## Main Branch (`main`)

| Setting | Value |
|---------|-------|
| Require pull request before merging | ✅ |
| Required approvals | 1 |
| Dismiss stale pull request approvals when new commits are pushed | ✅ |
| Require review from Code Owners | ✅ |
| Require status checks to pass before merging | ✅ |
| Require branches to be up to date | ✅ |
| Status checks (required) | See below |
| Restrict who can push to matching branches | ✅ |
| Do not allow bypassing the above settings | ✅ |
| Lock branch | ❌ |
| Allow force pushes | ❌ |
| Allow deletions | ❌ |

## Required Status Checks

Every check in the CI workflow must pass before merging. The complete list:

### Static Analysis
- `Lint & format` — Prettier formatting (Node + Python) and ESLint
- `TypeScript type check` — `tsc --noEmit` across all workspaces
- `Python type check` — mypy strict mode for all Python packages

### Database
- `Prisma validation` — Prisma schema validation and migration consistency

### Build
- `Build` — Compiles all TypeScript, builds Next.js app, compiles Python

### Testing
- `Unit tests (Node)` — Jest and `node --test` across all workspaces
- `API contract tests` — `@ruach/contracts` package tests
- `Python tests` — pytest for all Python agent packages
- `Flutter checks` — dart format, flutter analyze, flutter test, flutter build
- `End-to-end tests` — Playwright against a live local stack: the API, the
  worker and the notification worker on the test database, with PostgreSQL,
  Redis, S3Mock, Mailpit and ClamAV from Docker compose. The dashboard browser
  suites and the staff API suites are skipped until staff accounts exist to
  sign in with.

### Infrastructure
- `Integration & infrastructure` — Docker compose config validation, service
  startup, service connectivity, test database setup and seed, migration
  rollback check, and the live ClamAV scan proof
- `Docker compose image check` — Validates compose config and pulls images
- `Terraform format & validation` — `terraform fmt -check` and
  `terraform validate` for the staging root module and the Windows terminal
  module

### Security
- `Dependency scan` — `npm audit` and `safety` for npm and pip dependencies
- `Secret scan` — Gitleaks and TruffleHog for committed secrets

## Release Branches (`v*`)

Same as `main`, plus:

| Setting | Value |
|---------|-------|
| Require status checks before merging | ✅ (all of the above) |
| Restrict who can push | Admin team only |
| Allow force pushes | ❌ |

## Enforcement

1. Branch protection rules are set in the GitHub repository settings.
2. No user, including administrators, may bypass these rules without explicit
   exception approval from the core team.
3. CI configuration changes in `.github/workflows/` must be reviewed by at
   least two core team members and merged via PR.

## Exceptions

Temporary exceptions (e.g., emergency hotfix) require:
- Written approval from two core team members
- A follow-up PR within 24 hours restoring full protection
- A post-mortem issue documenting the reason

## Setup Instructions

### Via GitHub UI

1. Go to Settings > Branches > Add branch protection rule
2. Branch name pattern: `main`
3. Enable all settings listed above
4. In "Require status checks to pass before merging", search and select each
   check from the CI workflow
5. Save

Repeat for `v*` with the release branch settings above.

### Via GitHub API

```bash
# Replace OWNER/REPO with your repository
# Requires a GitHub PAT with repo scope

gh api repos/OWNER/REPO/branches/main/protection \
  --method PUT \
  --input - <<'JSON'
{
  "required_status_checks": {
    "strict": true,
    "contexts": [
      "Lint & format",
      "TypeScript type check",
      "Python type check",
      "Prisma validation",
      "Build",
      "Unit tests (Node)",
      "API contract tests",
      "Python tests",
      "Flutter checks",
      "End-to-end tests",
      "Integration & infrastructure",
      "Docker compose image check",
      "Terraform format & validation",
      "Dependency scan",
      "Secret scan"
    ]
  },
  "enforce_admins": true,
  "required_pull_request_reviews": {
    "required_approving_review_count": 1,
    "dismiss_stale_reviews": true,
    "require_code_owner_reviews": true
  },
  "restrictions": null
}
JSON
```
