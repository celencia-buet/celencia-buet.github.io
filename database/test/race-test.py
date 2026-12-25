# Many people press Continue to payment at the same moment, for the last places on a code and the last seats.
# Run by run.sh on the tested database. Needs psycopg; skipped without it.
import sys, json, threading
try: import psycopg
except ImportError: print("NOTICE:  skipped the race test (psycopg is not installed)"); sys.exit()
N, PLACES, SEATS = 24, 5, 9
admin = psycopg.connect("dbname=celenica_test", autocommit=True)
def q(sql, *a): return admin.execute(sql, a).fetchone()[0]
admin.execute("insert into app.contests (id, name, type, fee, open, tba, seat_limit) values ('race', 'Race', 'solo', 500, true, false, %s)", (SEATS,))
admin.execute("insert into app.pay_numbers values ('race', 'bKash', '+8801711111111')")
admin.execute("insert into app.profiles (number, email, name, phone, university, student_id, tshirt) select 60000 + i, 'r' || i || '@x.com', 'Racer', '+88018550000' || lpad(i::text, 2, '0'), (select name from app.universities limit 1), 'R' || i, 'M' from generate_series(0, %s) i", (N,))
admin.execute("insert into app.ambassadors (code, profile, token_limit, discount) values ('RACE', 60000, %s, 100)", (PLACES,))
def together(job):
    gate, out = threading.Barrier(N), [None] * N
    def run(i):
        with psycopg.connect("dbname=celenica_test") as c:
            c.execute("select t.as(%s)", ("r%d@x.com" % (i + 1),)); c.execute("set role authenticated")
            gate.wait()
            try: out[i] = job(c, i)
            except psycopg.Error as e: out[i] = str(e).split("\n")[0]
    ts = [threading.Thread(target=run, args=(i,)) for i in range(N)]
    [t.start() for t in ts]; [t.join() for t in ts]
    return out
def ok(cond, what, extra=""):
    if not cond: print("FAIL", what, extra); sys.exit(1)
    print("NOTICE:  ok  ", what)
hold = lambda code: lambda c, i: c.execute("select hold_registration('race', null, '{}', '{}', %s)", (code,)).fetchone()[0]
pay = lambda c, i: c.execute("select register_held('race', null, '{}', '{}', 'bKash', '01711000001', %s, '01711111111')", ("RACETRX%03d" % i,)).fetchone()[0]
r = together(hold("RACE")); got = [x for x in r if isinstance(x, dict)]
ok(len(got) == PLACES, "%d people at once, %d places: exactly %d are held" % (N, PLACES, PLACES), r)
r = together(hold("")); got = [x for x in r if isinstance(x, dict)]
ok(len(got) == SEATS, "%d people at once, %d seats: exactly %d are held" % (N, SEATS, SEATS), r)
together(pay)
ok(q("select count(*) from app.entries where contest_id = 'race'") == SEATS, "and exactly those can register")
admin.execute("update app.contests set seat_limit = null where id = 'race'"); admin.execute("delete from app.entries where contest_id = 'race'")
r = together(hold("RACE")); admin.execute("update app.holds set until = now() - interval '1 second' where contest_id = 'race'")
r = together(hold("RACE")); admin.execute("update app.holds set until = now() - interval '1 second' where contest_id = 'race'")
people = q("select count(*) from app.holds where contest_id = 'race'")
r = together(pay)
used, owed = q("select count(*) from app.entries where contest_id = 'race' and has_token"), q("select count(*) from app.entries where contest_id = 'race' and owed = 100")
ok(used <= PLACES and used + owed == q("select count(*) from app.entries where contest_id = 'race' and pay_amount = 400"), "everyone pays late at once: never more discounts than places (%d kept, %d owe the difference)" % (used, owed), r)
