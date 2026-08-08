## Description

<!-- Briefly describe the change and why it is needed. -->

Closes #<!-- issue number -->

## Type of change

- [ ] Bug fix (non-breaking change that fixes an issue)
- [ ] Feature (non-breaking change that adds functionality)
- [ ] Breaking change (fix or feature that alters existing API contract or behavior)
- [ ] Refactor (internal change with no external behavior change)
- [ ] Documentation
- [ ] CI / infrastructure
- [ ] Dependency update

## Milestone

<!-- Which approved MVP milestone does this change belong to? -->

## Security checklist

- [ ] No secrets, passwords, tokens, or keys are committed
- [ ] No broker credentials logged anywhere
- [ ] No live trading account used in tests
- [ ] All uploaded artifacts remain user-isolated
- [ ] Ownership verified for every resource access
- [ ] Audit events created for sensitive actions
- [ ] Input validated at every trust boundary
- [ ] Database transactions used for multi-step state changes
- [ ] Financial values use Decimal-compatible arithmetic, not binary float
- [ ] API contract remains backward-compatible (or contract change explicitly approved)

## Testing

- [ ] Unit tests added / updated
- [ ] Integration tests added / updated
- [ ] E2E tests added / updated
- [ ] All tests pass locally

## Checklist

- [ ] Linted (`npm run lint`)
- [ ] Formatted (`npm run format`)
- [ ] Type-checked (`npm run typecheck`)
- [ ] Build succeeds (`npm run build`)
- [ ] Prisma migration valid (`npm run db:migration:check`)
- [ ] Relevant checks pass (`npm run check`)

## Scope of impact

<!--
- Which services, packages, or agents are affected?
- Are database migrations included? Are they reversible?
- Does this change API contracts or client code?
-->

## Remaining risks

<!--
- What could go wrong?
- What assumptions are made?
- What follow-up work is deferred?
-->
