#!/bin/sh
# Builds a throwaway database from the setup files and runs tests.sql. Needs PostgreSQL and a superuser.
# Usage: sh run.sh      (set PGHOST / PGPORT / PGUSER if your server is elsewhere)
set -e
cd "$(dirname "$0")"
dropdb --if-exists celenica_test
createdb celenica_test
for f in fake-supabase.sql ../1-setup.sql ../2-placeholder-data.sql ../4-random-ids.sql ../5-reference-codes.sql ../6-submissions.sql ../7-universities.sql ../8-ambassadors.sql ../9-clubs.sql ../9-clubs.sql ../10-backup.sql ../10-backup.sql ../11-event-name.sql ../11-event-name.sql ../12-notices.sql ../12-notices.sql old-notices.sql ../13-notice-details.sql ../13-notice-details.sql ../14-receiving.sql ../14-receiving.sql ../15-truss.sql ../15-truss.sql ../16-registration-checks.sql ../16-registration-checks.sql ../17-history-errors.sql ../17-history-errors.sql ../18-ambassador-call.sql ../18-ambassador-call.sql ../19-ambassador-questions.sql ../19-ambassador-questions.sql demo-contests.sql tests.sql tests-call.sql tests-pay.sql tests-edit.sql tests-files.sql tests-deadlines.sql tests-vol.sql tests-vol-kits.sql tests-student-id.sql tests-edit-profile.sql tests-vol-managers.sql tests-messenger.sql tests-vol-admin.sql tests-vol-details.sql; do
  psql -q -v ON_ERROR_STOP=1 -d celenica_test -f "$f"
done
python3 race-test.py
node restore-test.js
dropdb celenica_test
echo "all database tests passed"
