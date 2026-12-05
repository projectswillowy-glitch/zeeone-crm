# Overdue site survey alerts

When an enquiry becomes Completed, its site survey is due 72 hours later,
including weekends. The assigned employee, active branch managers, and active admins receive an
in-app notification if the survey has not been submitted by the deadline.

## How the worker runs

The worker connects directly to PostgreSQL using Prisma. It does not call an HTTP
endpoint and does not use `CRON_SECRET`.

The flow is:

1. Read the database time and load enquiry IDs in pages of 100.
2. Check that the enquiry is still Completed and its deadline has passed.
3. Check for a submitted site survey.
4. Find the assigned employee, active managers in the enquiry's branch, and active admins.
5. Resolve outdated alerts and save any missing notifications.
6. Close the database connection and exit.

The entry point is `src/jobs/site-survey-alerts.ts`. Business rules are in
`src/modules/site-survey-alerts/site-survey-alerts.service.ts`; database queries
are in `site-survey-alerts.repository.ts`. Each enquiry is checked in a transaction.
Row locks and the existing unique notification key prevent duplicate alerts.

The public `/api/v1/internal/site-survey-alerts` endpoint has been removed from
the backend. The hourly Vercel HTTP cron entry has also been removed.

## Run once locally

Set `POSTGRES_PRISMA_DATABASE_URL` in the backend's ignored `.env` file, then run
from the backend directory:

```sh
pnpm run alerts:survey
```

The worker can also use `DATABASE_URL` when `POSTGRES_PRISMA_DATABASE_URL` is unset.
It logs notification counts after a successful check. On failure it exits with
code 1 and a safe message; it does not print connection credentials.

This command processes real enquiries and can create real in-app notifications.
It is not a dry run.

## Hourly GitHub Actions schedule

The workflow is `.github/workflows/site-survey-alerts.yml` in the backend repository.
It runs around minute 17 of every hour and also supports manual runs.

To activate it:

1. Add a GitHub Actions repository secret named `POSTGRES_PRISMA_DATABASE_URL`
   containing the production database connection string. Do not commit the value.
2. Merge the workflow, worker, and alert service into the backend repository's
   default branch, and ensure GitHub Actions is enabled.
3. Open Actions, select Site survey alerts, and choose Run workflow.
4. Confirm that the Check overdue site surveys step succeeds and prints its counts.

The workflow installs dependencies and generates the Prisma client before running
the worker. The production database secret is passed only to the worker step.
GitHub runs are serialized so a manual run does not overlap a scheduled run.

GitHub's schedule is best effort and may be delayed. Overdue alerts normally appear
on the next hourly run after 72 hours. Monitor failed runs in GitHub Actions.
Scheduled workflows run from the repository's default branch:
[GitHub schedule documentation](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule).

No Vercel cron, backend HTTP deployment, or `CRON_SECRET` is needed for this worker.
The unrelated Meta recovery endpoint still uses its existing `CRON_SECRET`.

## Recipients and survey completion

The employee is `Enquiry.assignedToUserId`. Branch managers are active users whose
`branch` matches `Enquiry.branchId` and whose role is `manager` or `branch manager`.
Banned/inactive users are excluded. A manager who is also the assignee receives
one notification. Missing branches never select managers from unrelated branches.
Active admins receive overdue survey alerts across all branches, even when an
enquiry has no assigned employee or branch. Admins who are also the assignee
receive only one notification per enquiry and completion cycle.

A linked non-cancelled Admission counts as a submitted survey when its notes contain
one of these timeline stages: `SURVEY_COMPLETED`, `DOCUMENTS_VERIFIED`,
`MATERIAL_DISPATCHED`, `INSTALLATION_IN_PROGRESS`, or `INSTALLED`. A completed
installation also counts. Drafts and opening the form do not complete the survey.

Survey submission resolves alerts immediately and marks them read. Leaving
Completed cancels the countdown; entering Completed again starts a fresh cycle.
Repeated saves of Completed do not restart the clock. Reassignments update alert
recipients on the next worker run. Cancelling/removing a survey can reactivate
an overdue alert on the next run.

The CRM's existing notification bell reads the saved notifications. No email,
SMS, or WhatsApp message is sent by this worker.

## Database migration

The previously applied `202612010001_site_survey_alerts` migration is unchanged.
It supplies the deadline fields, notification keys, and triggers used by the worker.
No additional database migration is required for the direct-database worker.

For another database, apply that migration through the existing deployment process
before enabling the worker. `prisma db push` alone does not install its triggers.
Existing Completed enquiries receive a full 72-hour grace period at migration.
The original SQL worker function remains for migration compatibility; the new
worker uses the TypeScript service instead.

## Tests

```sh
pnpm test:survey-alerts
```

Tests cover deadline boundaries, recipient selection, duplicate prevention,
reassignment, resolution/reactivation, database triggers, and safe worker failures.
They use mocks or isolated PostgreSQL through PGlite, never the configured live
production database.
