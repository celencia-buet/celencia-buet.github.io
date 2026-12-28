"""Click-through of the LIVE mode, against the real SQL in a local PostgreSQL.
Supabase itself is replaced by a small stand-in (FAKE below), so Google sign-in is not tested here.
Needs PostgreSQL (superuser), `pip install playwright psycopg[binary]`.
Usage: python tests/e2e_live.py     (set PGHOST / PGPORT / PGUSER if your server is elsewhere)"""
import base64, hashlib, hmac, json, os, pathlib, re, subprocess, sys, urllib.request
from decimal import Decimal
import psycopg
from psycopg.types.json import Jsonb
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
DB = "celenica_live_test"
SITE = "http://celenica.test/"
FAKE = """
window.supabase = { createClient: function () {
  var who = function () { return localStorage.getItem("fake-email"); };
  return {
    rpc: function (name, args) { return window.fakeRpc(who() || "", name, args || {}); },
    auth: {
      getSession: function () { return Promise.resolve({ data: { session: who() ? { user: { email: who() } } : null }, error: null }); },
      signInWithOAuth: function () { localStorage.setItem("fake-email", localStorage.getItem("fake-next")); location.replace(location.pathname); return Promise.resolve({}); },
      signOut: function () { localStorage.removeItem("fake-email"); return Promise.resolve({}); }
    }
  };
} };
"""


def build_database():
    subprocess.run(["dropdb", "--if-exists", DB], check=True)
    subprocess.run(["createdb", DB], check=True)
    for f in ["database/test/fake-supabase.sql", "database/1-setup.sql", "database/2-placeholder-data.sql", "database/4-random-ids.sql", "database/5-reference-codes.sql", "database/6-submissions.sql", "database/7-universities.sql", "database/8-ambassadors.sql", "database/9-clubs.sql", "database/10-backup.sql", "database/11-event-name.sql", "database/12-notices.sql", "database/13-notice-details.sql", "database/14-receiving.sql", "database/15-truss.sql", "database/16-registration-checks.sql", "database/17-history-errors.sql", "database/18-ambassador-call.sql", "database/19-ambassador-questions.sql", "database/20-payments.sql", "database/21-cancel-payment.sql", "database/22-contest-editor.sql", "database/23-files.sql", "database/test/demo-contests.sql", "database/24-deadlines.sql", "database/25-volunteers.sql", "database/26-volunteer-kits.sql", "database/27-student-id.sql", "database/28-edit-profile.sql", "database/29-volunteer-managers.sql", "database/30-messenger-groups.sql"]:
        subprocess.run(["psql", "-q", "-v", "ON_ERROR_STOP=1", "-d", DB, "-f", str(ROOT / f)], check=True, capture_output=True)
    with psycopg.connect(dbname=DB, autocommit=True) as c:
        c.execute("insert into app.staff (email, role) values ('admin@x.com', 'admin')")
        c.execute("insert into app.pay_numbers (contest_id, method, number) select c.id, m, '+8801711111111' from app.contests c, unnest(array['bKash', 'Nagad']) m")
        c.execute("update app.settings set discount = 50")


def rpc(email, name, args):
    """Does what Supabase does: sets who is calling, then calls public.<name> as that database role."""
    with psycopg.connect(dbname=DB) as c:
        try:
            found = c.execute(
                "select proretset, prorettype::regtype::text from pg_proc "
                "where pronamespace = 'public'::regnamespace and proname = %s", [name]).fetchone()
            if not found:   # what Supabase answers when a database file has not been run
                return {"data": None, "error": {"message": "Could not find the function public.%s" % name, "details": None, "code": "PGRST202"}}
            returns_set, kind = found
            claims = json.dumps({"email": email, "app_metadata": {"providers": ["google"]}}) if email else ""
            c.execute("select set_config('request.jwt.claims', %s, true)", [claims])
            c.execute("set local role " + ("authenticated" if email else "anon"))
            call = "public.%s(%s)" % (name, ", ".join('"%s" => %%s' % k for k in args))
            # Supabase turns a JSON number into the parameter's own type, so send fractions as numeric.
            values = [Jsonb(v) if isinstance(v, dict) else Decimal(str(v)) if isinstance(v, float) else v for v in args.values()]
            if returns_set:
                data = c.execute("select coalesce(jsonb_agg(t), '[]') from %s t" % call, values).fetchone()[0]
            elif kind == "void":
                c.execute("select " + call, values)
                data = None
            else:
                data = c.execute("select to_jsonb(%s)" % call, values).fetchone()[0]
            return {"data": data, "error": None}
        except psycopg.Error as e:
            c.rollback()
            return {"data": None, "error": {"message": e.diag.message_primary, "details": e.diag.message_detail, "code": e.sqlstate}}


def sql(q, args=None):
    with psycopg.connect(dbname=DB, autocommit=True) as c:
        cur = c.execute(q, args)
        return cur.fetchone() if cur.description else None


def serve(route):
    path = route.request.url[len(SITE):].split("?")[0].split("#")[0] or "index.html"
    if path == "js/vendor/supabase.js":
        return route.fulfill(body=FAKE, content_type="application/javascript")
    f = ROOT / path
    if not f.is_file():
        return route.fulfill(status=404)
    kind = {".js": "application/javascript", ".css": "text/css", ".html": "text/html"}.get(f.suffix, "text/plain")
    route.fulfill(body=f.read_bytes(), content_type=kind + "; charset=utf-8")


# Plays drive-upload/celencia-drive.gs, the script in the organiser's Google account. With DRIVE set to an address, that is asked instead.
KEY = "ab12" * 16
DRIVE = {}    # file id: [folder, name, bytes, in the trash]
DRIVE_KEY = {"now": KEY, "down": False}


def sign(text):
    return hmac.new(DRIVE_KEY["now"].encode(), text.encode(), hashlib.sha256).hexdigest()


def drive(route):
    if DRIVE_KEY["down"]:
        return route.abort()
    body = route.request.post_data
    if os.environ.get("DRIVE"):
        out = json.loads(urllib.request.urlopen(os.environ["DRIVE"], body.encode()).read())
    else:
        head, data = body.split("\n", 1)
        head = json.loads(head)
        t = json.loads(head["t"])
        if sign(head["t"]) != head["s"]:
            out = {"ok": False, "error": "This upload was not allowed. Reload the page and try again."}
        elif t.get("ping"):
            out = {"ok": True, "proof": sign("ping|" + t["id"])}
        elif "trash" in t:
            for f in t["trash"]:
                DRIVE[f][3] = True
            out = {"ok": True, "proof": sign("trash|" + t["id"])}
        else:
            raw, f = base64.b64decode(data), "drive%d" % (len(DRIVE) + 1)
            DRIVE[f] = [t["folder"], t["name"], raw, False]
            out = {"ok": True, "file": f, "size": len(raw), "folder": "folder-" + t["folder"].replace(" ", "-")}
            out["proof"] = sign("|".join(["got", t["id"], f, str(len(raw)), out["folder"]]))
    route.fulfill(json=out, headers={"Access-Control-Allow-Origin": "*"})


def check(what, ok):
    print(("ok   " if ok else "FAIL ") + what)
    if not ok:
        print(page.url, errors, page.inner_text("body")[:1500])
        sys.exit(1)


def see(text, selector="#app"):
    """Waits for text to appear, because the live site answers a moment later."""
    try:
        page.locator(selector).get_by_text(text).first.wait_for(timeout=5000)
        return True
    except Exception:
        return False


def sign_in(email):
    page.evaluate("e => localStorage.setItem('fake-next', e)", email)
    page.click("text=Continue with Google")


def switch(email):
    page.evaluate("localStorage.removeItem('fake-email')")
    page.goto(SITE)
    page.click("#tab-participant")
    page.wait_for_selector("text=Continue with Google")
    sign_in(email)


def make_profile(name, phone, sid):
    page.fill("[name=name]", name)
    page.fill("[name=phone]", phone)
    page.fill("[name=university]", "BUET")
    page.fill("[name=studentId]", sid)
    page.select_option("[name=tshirt]", "L")
    page.click("text=Get my Celencia ID")


def pay(trx):
    """The second step of registering, after the details have been checked."""
    if page.locator("[name=trxId]").count() == 0:
        page.click("button:text-is('Continue to payment')")
        page.wait_for_selector("[name=trxId], .signup .error:not(:empty)")
        if page.locator("[name=trxId]").count() == 0:
            return
    page.check("[name=paidTo][value='bKash|+8801711111111']")
    page.fill("[name=sender]", "01711000001")
    page.fill("[name=trxId]", trx)
    page.click("button:text-is('Register')")


def tab(name):
    page.click(f"nav.tabs button:has-text('{name}')")


def open_access():
    page.click("[data-menu=access] >> text=Manage access")
    page.wait_for_selector("[name=staff]")


def add_person():
    page.click("button:text-is('Add a person')")


def pay_row(trx):
    return page.locator(f".pay-row[data-trx={trx}]")


def contests():
    page.click(("#menu" if page.locator("#menu").is_visible() else "#tabs") + " >> text=Contests")
    page.wait_for_selector("#contests-box")


def open_contest(cid):
    if page.locator(f"[data-contest={cid}]").count() == 0:
        contests()
    page.click(f"[data-contest={cid}]")
    page.wait_for_selector(".cols")


def home():
    page.click("#tab-participant")
    page.wait_for_selector(".pass")


build_database()
errors = []
called = []
down = [False]   # True: the signal is lost, every call to the database fails
with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page(viewport={"width": 390, "height": 800})
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.expose_function("fakeRpc", lambda email, name, args: {"data": None, "error": {"message": "Failed to fetch", "code": ""}} if down[0]
                         else called.append(name) or rpc(email, name, args))
    page.route("http://celenica.test/**", serve)
    page.route("https://fonts.googleapis.com/**", lambda r: r.abort())
    page.route("https://script.google.com/**", drive)

    page.goto(SITE)
    check("visitor sees the home page, with no contest list on it", see("Get your Celencia ID") and page.locator(".ccard").count() == 0)
    contests()
    check("and finds the contests in their own tab, as one list", page.locator(".ccard").count() == 6 and page.locator("#contests-box h2").count() == 0)
    check("home page shows the sample notice board empty", page.locator("button.latest").count() == 0 and page.locator("#banner button").count() == 0)
    page.click("#menu >> text=Notices") if page.locator("#menu").is_visible() else page.click("#tabs >> text=Notices")
    check("the Notices page says there are none", see("No notices yet."))
    page.click("#tab-participant")
    check("visitor gets the Google button", see("Continue with Google"))
    check("visitor has no organiser tab", page.locator("#tab-organiser").is_hidden())
    check("no demo strip on the live site", page.locator(".demo-strip").is_hidden())

    sign_in("a@x.com")
    check("new person is asked for a profile", see("Create your profile"))
    page.fill("[name=university]", "military")
    check("the university box searches the list", page.locator(".choices button", has_text="(MIST)").count() == 1)
    make_profile("Arif Hasan", "01711000001", "2100001")
    check("profile gets a random 5 digit ID", see("CEL-") and re.search(r"CEL-[1-9]\d{4}\b", page.inner_text(".pass")))

    with psycopg.connect(dbname=DB, autocommit=True) as c:   # an ambassador for the code checks below
        c.execute("insert into app.profiles (email, name, phone, university, student_id, tshirt) "
                  "select 'amb@x.com', 'Amb Person', '+8801799999999', name, 'AMB1', 'M' from app.universities where name like '%(BUET)%'")
        c.execute("insert into app.ambassadors (code, profile, token_limit) "
                  "select 'AMB07', number, 50 from app.profiles where email = 'amb@x.com'")
    open_contest("solo")
    page.fill("[name=refCode]", "amb 07")
    pay("TRX00000001")
    check("database error shows by the field", see("This is needed for this contest."))
    page.select_option("[name=info_year]", "2nd")
    pay("TRX00000001")
    check("solo registration is saved", see("Your registration"))
    check("reference code is saved and shown", see("Code AMB07: ৳50 off."))
    page.click("text=Edit answers")
    page.select_option("[name=info_year]", "3rd")
    page.click("text=Save answers")
    check("answer can be edited", see("Year of study: 3rd"))
    page.reload()
    check("still there after a reload", see("Year of study: 3rd"))

    switch("b@x.com")
    make_profile("Nadia Karim", "01711000001", "2100002")
    check("duplicate phone is refused", see("already used by another ID"))
    page.fill("[name=phone]", "01711000002")
    page.click("text=Get my Celencia ID")
    check("second profile", see("CEL-"))
    nadia = page.inner_text(".pass .code")

    switch("a@x.com")
    page.wait_for_selector(".pass")
    open_contest("team")
    page.fill("[name=teamName]", "Null Pointers")
    page.fill("[name=member1]", "CEL-11111")
    page.click("button:text-is('Continue to payment')")
    check("a wrong teammate ID is caught before paying", see("does not exist") and page.locator("[name=trxId]").count() == 0)
    page.fill("[name=member1]", nadia)
    pay("TRX00000001")
    check("used transaction ID is refused", see("already been submitted"))
    page.fill("[name=trxId]", "TRX00000002")
    page.click("button:text-is('Register')")
    check("team is registered", see("Team Null Pointers"))
    check("invited name is hidden", "Nadia" not in page.inner_text("#app"))
    check("the team card says how many have joined", see("1 of 3 people have joined."))
    row = page.locator(f"[data-member={nadia}]")
    row.locator("button", has_text="Withdraw").click()
    row.locator("button", has_text="Press again to withdraw").click()
    row.wait_for(state="detached", timeout=5000)
    check("the leader withdraws an invite", "Only people who accept" in page.inner_text(".joined-note") and "not answered" not in page.inner_text(".joined-note"))
    page.fill("[name=memberId]", nadia)
    page.click("text=Send invite")
    page.locator(f"[data-member={nadia}]").wait_for(timeout=5000)
    check("and can invite again", True)
    with psycopg.connect(dbname=DB, autocommit=True) as c:
        c.execute("update app.contests set closes = (now() at time zone 'Asia/Dhaka')::date - 1 where id in ('team', 'cad')")
    page.reload()
    check("after the contest's deadline the team is fixed", see("Your entry is locked") and page.locator("text=Edit answers").count() == 0 and "5 February" not in page.inner_text("main") and page.locator("text=Withdraw").count() == 0 and page.locator("[name=memberId]").count() == 0)
    open_contest("cad")
    check("and nobody can register", see("Registration for this contest closed on"))
    with psycopg.connect(dbname=DB, autocommit=True) as c:
        c.execute("update app.contests set closes = (select final_day from app.settings) where id in ('team', 'cad')")
        c.execute("update app.contests set seat_limit = 1 where id = 'team'")
    switch("b@x.com")
    page.wait_for_selector(".pass")
    page.evaluate("location.hash = '#/contest/quiz'")
    with psycopg.connect(dbname=DB, autocommit=True) as c:
        c.execute("update app.members set status = 'declined' where status = 'invited'")
    open_contest("team")
    check("a full contest says so before anyone fills in the form", see("All seats for this contest are taken.") and see("0 of 1 left"))
    with psycopg.connect(dbname=DB, autocommit=True) as c:
        c.execute("update app.members set status = 'invited' where status = 'declined'")
        c.execute("update app.contests set seat_limit = null, min_members = 2 where id = 'team'")

    switch("b@x.com")
    page.wait_for_selector(".pass")
    check("the invited person sees it on My pass, with a dot on Contests", see("1 team invite", ".todo") and page.locator("#menu .dot").count() == 1)
    contests()
    check("and under Your contests", page.locator("#contests-box h1").inner_text() == "Your contests" and page.locator("[data-contest=team] .status.invited").count() == 1)
    page.click("#brand")
    with psycopg.connect(dbname=DB, autocommit=True) as c:   # the leader takes the invite back while the site is open
        held = c.execute("delete from app.members where status = 'invited' returning entry_id, contest_id, profile").fetchone()
    contests()
    page.wait_for_selector(".status.invited", state="detached")
    check("opening Contests looks again, with no reload", page.locator("#contests-box h2").count() == 0 and page.locator(".dot").count() == 0)
    page.click("#brand")
    with psycopg.connect(dbname=DB, autocommit=True) as c:
        c.execute("insert into app.members (entry_id, contest_id, profile, status) values (%s, %s, %s, 'invited')", held)
    contests()
    page.wait_for_selector("[data-contest=team] .status.invited")
    check("and a new invite appears, with its dot", page.locator("#menu .dot").count() == 1)
    open_contest("team")
    check("an invited person sees the invite and no sign-up form", "You have not joined yet" in page.inner_text(".joined-note") and page.locator(".signup").count() == 0)
    page.click("button:text-is(\"Join team\")")
    check("invite can be accepted", see("Your registration"))
    page.evaluate("location.hash = '#/organiser'")
    page.reload()
    check("participant is refused the organiser page", see("no organiser access"))

    switch("admin@x.com")
    page.wait_for_selector("#tab-organiser:visible")
    page.click("#tab-organiser")
    check("admin lands on the home section", see("Waiting for you"))
    with psycopg.connect(dbname=DB, autocommit=True) as c:
        c.execute("update app.members set status = 'invited' where status = 'accepted' and profile = (select number from app.profiles where email = 'b@x.com')")
    page.click("button.refresh")
    page.locator("button.todo", has_text="1 team not complete").click()
    check("a team that is too small is listed with its leader", see("Null Pointers") and see("1 of at least 2 joined"))
    with psycopg.connect(dbname=DB, autocommit=True) as c:
        c.execute("update app.members set status = 'accepted' where status = 'invited'")
        c.execute("update app.contests set min_members = 1 where id = 'team'")
    page.click("button:text-is('Back')")
    page.wait_for_selector(".people-money")
    page.click("button.refresh")
    page.wait_for_selector("text=Waiting for you")
    check("a complete team is not listed", page.locator("button.todo", has_text="not complete").count() == 0)
    tab("Payments")
    check("admin sees the payments", see("TRX00000002"))
    check("on a phone the panel's row takes the header's place", page.locator("#orgband .short").inner_text() == "Admin" and see("Sign out", "#orgband") and not page.locator(".top").is_visible())
    page.set_viewport_size({"width": 1200, "height": 850})
    check("the organiser panel has its band, with sign out, and Admin is the filled button", see("Admin panel", "#orgband") and page.inner_text("#tab-organiser") == "Admin" and see("Sign out", "#orgband")
          and page.locator("#tab-organiser[aria-current=page]").count() == 1 and page.locator("#tab-participant[aria-current]").count() == 0)
    check("an organiser with no ID yet gets a Make my ID button (the words hide on a phone, the label stays)", page.get_attribute("#tab-participant", "aria-label") == "Make my ID" and page.evaluate("document.querySelector('#tab-participant .idtext').textContent") == "Make my ID")
    tab("Settings"); page.click("[data-menu=notices] button")
    page.fill("[name=heading]", "Registration closes tonight")
    page.fill("[name=body]", "Last chance.\nStart at https://example.com/start or [the form](https://example.com/form)")
    page.check("[name=important]")
    page.click("button:text-is('Publish')")
    check("admin posts an important notice", see("Registration closes tonight", ".noticerow"))
    with psycopg.connect(dbname=DB) as c:
        row = c.execute("select heading, body, important from app.notices").fetchone()
        check("it is saved with its heading, details and important flag", row[0] == "Registration closes tonight" and row[1].startswith("Last chance.\nStart at") and row[2] is True)
    page.click("#tab-participant")
    check("the yellow banner shows the heading on the public pages, with Read more", see("Registration closes tonight", "#banner") and see("Read more", "#banner"))
    page.click("#banner button")
    check("the details and their links show on the Notices page", page.locator(".notice.important .nbody a").count() == 2 and page.locator(".notice.important .nbody a").nth(1).get_attribute("href") == "https://example.com/form")
    page.click("#tab-organiser")
    tab("Settings"); page.click("[data-menu=notices] button")
    page.locator(".noticerow button").click()
    page.locator(".noticerow button").click()
    check("the admin can remove it", see("Nothing published yet."))
    switch("n@x.com")
    check("new person for the university check", see("Create your profile"))
    page.fill("[name=name]", "Nadia Unlisted")
    page.fill("[name=phone]", "01911000009")
    page.fill("[name=university]", "Hill Tracts Test")
    page.click("text=Not listed? Type the full name")
    page.fill("[name=otherUni]", "Hill Tracts Test Universty")
    page.fill("[name=studentId]", "5500")
    page.select_option("[name=tshirt]", "M")
    page.click("text=Get my Celencia ID")
    check("an unlisted university signs up at once", see("Hill Tracts Test Universty"))

    switch("admin@x.com")
    page.wait_for_selector("#tab-organiser:visible")
    page.click("#tab-organiser")
    check("home says a university is waiting", see("1 new university to add or merge"))
    tab("Settings")
    check("the organiser sees the new name", see("New universities (1)"))
    page.click("[data-menu=universities] >> text=Review")
    page.wait_for_selector(".newuni")
    if os.environ.get("SHOTS"):
        page.locator(".newuni").screenshot(path="/tmp/shot-queue.png")
    page.fill("[name=approve]", "Hill Tracts Test University")
    page.click("text=Add to list")
    check("the name can be approved with its spelling fixed", see("Nothing waiting"))
    page.click("text=Back to Settings")
    open_access()
    add_person()
    page.fill("[name=email]", "money@x.com")
    page.select_option("[name=role]", "payments")
    page.click("text=Give access")
    check("a checker needs a contest", see("Choose at least one contest"))
    page.check("[data-contest=solo]"); page.check("[data-contest=team]")
    page.click("text=Give access")
    check("admin adds a checker", see("Payment checker: Solo Challenge, Team Challenge"))

    switch("money@x.com")
    page.wait_for_selector("#tab-organiser:visible")
    page.click("#tab-organiser")
    check("checker sees the queue", see("Payments to check"))
    text = page.inner_text("#app")
    check("checker sees no names or emails", not any(x in text for x in ["Arif", "Nadia", "@x.com", "CEL-", "Null"]))
    page.locator("li", has_text="TRX00000002").locator("text=Confirm").click()
    check("checker confirms", see("Confirmed"))
    page.locator("li", has_text="TRX00000001").locator("text=Reject").click()
    check("checker rejects", see("Payment rejected"))
    check("no buttons left to change a decision", page.locator("li.payment button").count() == 0)

    switch("a@x.com")
    page.wait_for_selector(".pass")
    open_contest("solo")
    page.check("[name=paidTo][value='Nagad|+8801711111111']")
    page.fill("[name=sender]", "01711000001")
    page.fill("[name=trxId]", "TRX00000003")
    page.click("text=Send payment details again")
    check("rejected payment can be resent", see("checking the payment"))

    with psycopg.connect(dbname=DB, autocommit=True) as c:
        c.execute("insert into app.submissions (contest_id, form_url) values ('team', 'https://forms.example/f?entry.1=CELID')")
    switch("a@x.com")
    page.wait_for_selector(".pass")
    my_id = page.inner_text(".pass .code")
    open_contest("team")
    check("confirmed leader sees the file button",
          page.locator("a.button", has_text="Submit your file").get_attribute("href") == "https://forms.example/f?entry.1=" + my_id)

    switch("admin@x.com")
    page.set_viewport_size({"width": 1200, "height": 850})
    page.wait_for_selector("#tab-organiser:visible")
    page.click("#tab-organiser")
    page.wait_for_selector(".headline")
    check("headcount", page.locator(".headline b").all_inner_texts()[:2] == ["2", "2"])

    # Checking a payment updates that row only, without loading everything again.
    tab("Payments")
    called.clear()
    pay_row("TRX00000003").locator("text=Confirm").click()
    pay_row("TRX00000003").locator("text=Undo").wait_for(timeout=5000)
    check("admin confirms in place", called == ["set_payment_status"])
    called.clear()
    pay_row("TRX00000003").locator("text=Undo").click()
    pay_row("TRX00000003").locator("text=Confirm").wait_for(timeout=5000)
    check("admin undoes in place", called == ["set_payment_status"])

    tab("Settings")
    check("the admin sees nine cards", page.locator(".menu-card").count() == 9)
    with page.expect_download() as dl:
        page.click("text=Download full backup")
    backup_file = pathlib.Path(dl.value.path())
    backup = json.loads(backup_file.read_text(encoding="utf-8"))
    check("the backup holds the real tables", backup["format"] == "celenica-backup" and
          {"Arif Hasan", "Nadia Karim"} <= {p["name"] for p in backup["tables"]["profiles"]} and backup["tables"]["audit_log"])
    page.wait_for_selector("text=Last backup today")
    check("the card shows the last backup", True)
    tool = browser.new_page(accept_downloads=True)
    tool.goto((ROOT / "tools" / "restore.html").as_uri())
    tool.set_input_files("#file", str(backup_file))
    tool.wait_for_selector("#parts li")
    check("the restore page counts what is in the file", "%d people" % len(backup["tables"]["profiles"]) in tool.inner_text("#summary"))
    with tool.expect_download() as part:
        tool.click("text=Download part 1")
    check("it gives the SQL to run", "Celencia restore, part 1" in pathlib.Path(part.value.path()).read_text(encoding="utf-8"))
    if os.environ.get("SHOTS"):
        tool.screenshot(path="/tmp/shot-restore.png", full_page=True)
    tool.set_input_files("#file", files=[{"name": "x.json", "mimeType": "application/json", "buffer": b'{"format":"other"}'}])
    tool.wait_for_selector("text=not a backup from the live site")
    check("it refuses the wrong file", tool.locator("#parts li").count() == 0)
    tool.close()
    tab("Home")
    if os.environ.get("SHOTS"):
        page.screenshot(path="/tmp/shot-home-backup.png", full_page=True)
    with psycopg.connect(dbname=DB, autocommit=True) as c:
        c.execute("alter function public.admin_last_backup() rename to not_there_yet")
    page.reload()
    page.wait_for_selector("text=Waiting for you")
    check("without file 10 Home has no backup line", "backup" not in page.inner_text("#app").lower())
    tab("Settings")
    check("and the card says which file to run", "Run database/10-backup.sql" in page.inner_text("[data-menu=backup]"))
    with psycopg.connect(dbname=DB, autocommit=True) as c:
        c.execute("alter function public.not_there_yet() rename to admin_last_backup")
    page.reload()
    page.wait_for_selector("text=Download full backup")
    if os.environ.get("SHOTS"):
        page.screenshot(path="/tmp/shot-wide-more.png", full_page=True)
    page.click("[data-menu=lists] button")
    with page.expect_download() as dl:
        page.click("text=Download participants")
    csv = pathlib.Path(dl.value.path()).read_text(encoding="utf-8-sig")
    check("export has both people", "Arif Hasan" in csv and "Nadia Karim" in csv)
    with psycopg.connect(dbname=DB, autocommit=True) as c:
        c.execute("update app.profiles set name = 'Arif Changed' where name = 'Arif Hasan'")
    with page.expect_download() as dl:
        page.click("text=Download list")
    csv = pathlib.Path(dl.value.path()).read_text(encoding="utf-8-sig")
    check("list is fetched fresh at download", "Arif Changed" in csv)
    with psycopg.connect(dbname=DB, autocommit=True) as c:
        c.execute("update app.profiles set name = 'Arif Hasan' where name = 'Arif Changed'")
    page.wait_for_selector("#export-contest")
    with page.expect_download() as dl:
        page.click("text=Download code list")
    csv = pathlib.Path(dl.value.path()).read_text(encoding="utf-8-sig")
    check("the code list downloads", '"AMB07"' in csv and "Arif Hasan" in csv)

    tab("Ambassadors")
    page.click("text=Add a code")
    page.fill("[name=memberId]", nadia)
    page.fill("[name=uses]", "2")
    page.fill("[name=code]", "fix 9")
    page.click("text=Save code")
    fix = page.locator("[data-code=FIX9]")
    fix.wait_for(timeout=5000)
    check("admin adds an ambassador", "Nadia Karim" in fix.inner_text() and "00/02" in fix.inner_text())

    tab("Payments")
    page.click("button.chip:has-text('Confirmed')")
    pay_row("TRX00000002").locator("text=Manage").click()
    page.fill("[name=teamName]", "Renamed")
    page.fill("[name=amount]", "450")
    page.click("text=Save changes")
    check("admin renames a team", see("Team Renamed"))
    with psycopg.connect(dbname=DB) as c:
        check("admin fixes the amount sent", c.execute("select pay_amount, pay_to from app.entries where team_name = 'Renamed'").fetchone() == (450, "+8801711111111"))
    member = page.locator(f"[data-member={nadia}]")
    member.locator("button", has_text="Remove").click()
    member.locator("button", has_text="Press again").click()
    member.wait_for(state="detached", timeout=5000)
    check("admin removes a member", member.count() == 0)
    page.fill("[name=memberId]", nadia)
    page.click("text=Add member")
    check("admin adds a member", see("Nadia Karim"))
    page.click("button:has-text('Delete entry')")
    page.click("button:has-text('Press again to delete entry')")
    page.wait_for_selector(".organiser")
    check("admin deletes an entry", pay_row("TRX00000002").count() == 0)
    tab("People")
    page.locator(f"[data-person={nadia}]").click()
    page.fill("[name=studentId]", "99-99")
    page.click("text=Save changes")
    page.wait_for_function("document.querySelector('[name=studentId]').value === '9999'")
    check("admin fixes a student ID", True)
    page.click("text=Back to organiser page")
    page.wait_for_selector(".organiser")
    tab("Settings")
    open_access()
    page.fill("[name=staff]", "money")
    page.locator("[data-staff='money@x.com']").locator("button", has_text="Remove").click()
    page.locator("[data-staff='money@x.com']").locator("button", has_text="Press again").click()
    page.locator("[data-staff='money@x.com']").wait_for(state="detached", timeout=5000)
    check("admin removes the checker", True)

    tab("Ambassadors")
    fix = page.locator("[data-code=FIX9]")
    check("an unused code has all its places", "00/02" in fix.inner_text())
    fix.locator("text=Edit").click()
    page.fill("[aria-label='Places for FIX9']", "1")
    page.fill("[aria-label='Taka off for FIX9']", "70")
    fix.locator("button:text-is('Save')").click()
    page.locator("[data-code=FIX9]", has_text="00/01").wait_for(timeout=5000)
    check("admin changes the places and the discount of a code", see("৳70 off", "[data-code=FIX9]") and sql("select discount from app.ambassadors where code = 'FIX9'")[0] == 70)
    page.locator("[data-code=FIX9] >> text=Switch off").click()
    page.locator("[data-code=FIX9]", has_text="Switched off").wait_for(timeout=5000)
    page.locator("[data-code=FIX9] >> text=Switch on").click()
    page.locator("[data-code=FIX9] >> text=Switch off").wait_for(timeout=5000)
    check("admin switches a code off and on", True)

    # A club code: held by the president, no limit on places.
    page.click("text=Add a code")
    page.click(".add-code button.chip:has-text('Club')")
    with psycopg.connect(dbname=DB) as c:
        arif = c.execute("select app.code(number) from app.profiles where name = 'Arif Hasan'").fetchone()[0]
    page.fill("[name=memberId]", arif)
    page.fill("[name=club]", "ASCE, RUET")
    page.fill("[name=code]", "asce-r")
    page.click("text=Save code")
    club = page.locator("[data-code=ASCE-R]")
    club.wait_for(timeout=5000)
    check("admin adds a club code", "ASCE, RUET" in club.inner_text() and "0 used, no limit" in club.inner_text())

    # Closing and reopening a contest, and a seat limit.
    with psycopg.connect(dbname=DB, autocommit=True) as c:
        c.execute("update app.contests set seat_limit = 40 where id = 'quiz'")
    tab("Contests")
    page.click(".crow[data-card=quiz]")
    page.click("text=Refresh")
    quiz = page.locator("#app")
    quiz.locator("text=of 40 seats").wait_for(timeout=5000)
    check("a seat limit shows on the card", quiz.locator("meter").count() == 1)
    quiz.locator("button", has_text="Close").click()
    quiz.locator("button", has_text="Press again").click()
    quiz.locator(".status", has_text="Closed").wait_for(timeout=5000)
    with psycopg.connect(dbname=DB) as c:
        check("admin closes a contest", c.execute("select open from app.contests where id = 'quiz'").fetchone()[0] is False)
    switch("c@x.com")
    make_profile("Sakib Rahman", "01711000003", "2100003")
    open_contest("quiz")
    check("a closed contest says so", see("not open for registration"))
    switch("admin@x.com")
    page.wait_for_selector("#tab-organiser:visible")
    page.click("#tab-organiser")
    tab("Contests")
    page.click(".crow[data-card=quiz]")
    quiz.locator("button:text-matches('^(Reopen|Open registration)$')").click()
    quiz.locator("button", has_text="Close").wait_for(timeout=5000)
    with psycopg.connect(dbname=DB) as c:
        check("and reopens it", c.execute("select open from app.contests where id = 'quiz'").fetchone()[0] is True)
    page.click("button:text-is('Sign out')")
    check("sign out", see("Get your Celencia ID"))

    # a shared link: the code survives sign-in and fills the box
    page.goto(SITE + "?ref=fix9")
    page.wait_for_selector("text=Get your Celencia ID")
    page.goto(SITE)   # Google sends people back without the ?ref part
    page.click("#tab-participant")
    page.wait_for_selector("text=Continue with Google")
    sign_in("c@x.com")
    page.wait_for_selector(".pass")
    open_contest("solo")
    check("shared link fills in the code", page.input_value("[name=refCode]") == "FIX9")
    page.select_option("[name=info_year]", "1st")
    pay("TRX00000031")
    check("the discount is shown to the participant", see("Code FIX9: ৳70 off.") and sql("select pay_amount from app.entries where pay_trx = 'TRX00000031'")[0] == 130)

    switch("d@x.com")
    make_profile("Mitu Das", "01711000004", "2100004")
    open_contest("solo")
    page.select_option("[name=info_year]", "1st")
    pay("TRX00000032")
    check("a full code is refused", see("All places on this code are taken"))

    switch("b@x.com")
    page.wait_for_selector(".ambassador")
    card = page.inner_text(".ambassador")
    check("ambassador sees the code and counter", "FIX9" in card and "01/01" in card and "Sakib" not in card)
    check("ambassador gets a link to share", page.input_value("#share-link") == SITE + "?ref=FIX9")
    page.set_viewport_size({"width": 380, "height": 800})
    check("ambassador card fits a phone", page.evaluate("document.documentElement.scrollWidth <= innerWidth"))
    if os.environ.get("SHOTS"):
        page.screenshot(path="/tmp/amb-card.png", full_page=True)

    # the club president's card, and the organiser's view of who used the code
    page.set_viewport_size({"width": 1200, "height": 850})
    switch("d@x.com")
    page.wait_for_selector(".pass")
    open_contest("solo")
    page.select_option("[name=info_year]", "1st")
    page.fill("[name=refCode]", "asce-r")
    pay("TRX00000033")
    check("a club code is accepted", see("Code ASCE-R: ৳50 off."))
    switch("a@x.com")
    page.wait_for_selector(".ambassador")
    card = page.inner_text(".ambassador")
    check("the president sees the club code and count", "ASCE-R" in card and "1 registration so far" in card and "Mitu" not in card)
    switch("admin@x.com")
    page.wait_for_selector("#tab-organiser:visible")
    page.click("#tab-organiser")
    tab("Ambassadors")
    page.locator("[data-code=ASCE-R] >> text=Show list").click()
    check("the organiser sees who used it", see("Mitu Das", "[data-code=ASCE-R]"))

    # Paying late: the last place goes to someone else, so the difference is asked for.
    page.locator("[data-code=ASCE-R] >> text=Edit").click()
    page.fill("[aria-label='Places for ASCE-R']", "2")
    page.locator("[data-code=ASCE-R] >> button:text-is('Save')").click()
    page.locator("[data-code=ASCE-R]", has_text="01/02").wait_for(timeout=5000)
    switch("late@x.com")
    make_profile("Late Payer", "01711000077", "2100077")
    open_contest("quiz")
    page.fill("[name=refCode]", "asce-r")
    page.click("button:text-is('Check')")
    check("the code can be tried first", see("৳50 off. 1 place left.") and page.inner_text(".willpay") == "You will pay ৳50 ৳100")
    page.click("text=Continue to payment")
    page.wait_for_selector(".timer")
    check("the database holds the place", sql("select code, discount from app.holds") == ("ASCE-R", 50))
    page.click(".payend .cancel")
    page.click("text=Yes, cancel")
    page.wait_for_selector(".willpay")
    check("Cancel frees it in the database", sql("select count(*) from app.holds")[0] == 0)
    page.click("text=Continue to payment")
    page.wait_for_selector(".timer")
    sql("update app.holds set until = now() - interval '1 second'")
    sql("update app.ambassadors set token_limit = 1 where code = 'ASCE-R'")
    page.check("[name=paidTo][value='Nagad|+8801711111111']")
    page.fill("[name=sender]", "01711000077")
    page.fill("[name=trxId]", "LATETRX001")
    page.click("button:text-is('Register')")
    check("late with no place left: registered, and the difference is asked for", see("৳50 is left to pay") and sql("select owed, pay_to from app.entries where pay_trx = 'LATETRX001'") == (50, "+8801711111111"))
    page.check("[name=paidTo][value='bKash|+8801711111111']")
    page.fill("[name=sender]", "01711000077")
    page.fill("[name=trxId]", "LATETRX002")
    page.click("text=Send for checking")
    check("and saved as a second payment", see("LATETRX002") and sql("select owed, pay2 ->> 'amount' from app.entries where pay_trx = 'LATETRX001'") == (0, "50"))
    sql("delete from app.entries where pay_trx = 'LATETRX001'")
    switch("admin@x.com")
    page.wait_for_selector("#tab-organiser:visible")
    page.click("#tab-organiser")

    # A checker on a phone: search by transaction ID, confirm in place.
    tab("Settings")
    open_access()
    add_person()
    page.fill("[name=email]", "money@x.com")
    page.select_option("[name=role]", "payments")
    page.check("[data-contest=quiz]")
    page.click("text=Give access")
    check("admin adds the checker back", see("money@x.com"))
    with psycopg.connect(dbname=DB, autocommit=True) as c:
        c.execute("insert into app.entries (contest_id, leader, pay_method, pay_sender, pay_trx, pay_amount) "
                  "select 'quiz', p.number, 'bKash', '+8801711000001', 'BULK' || (1000 + p.number), 100 from app.profiles p "
                  "where not exists (select 1 from app.entries e where e.leader = p.number and e.contest_id = 'quiz')")
        c.execute("insert into app.profiles (email, name, phone, university, student_id, tshirt) "
                  "select 'bulk' || i || '@x.com', 'Bulk Person', '+88015' || (10000000 + i), name, 'B' || i, 'M' "
                  "from app.universities, generate_series(1, 40) i where name like '%(BUET)%'")
        c.execute("insert into app.entries (contest_id, leader, pay_method, pay_sender, pay_trx, pay_amount) "
                  "select 'quiz', p.number, 'bKash', '+8801711000001', 'MANY' || (1000 + p.number), 100 "
                  "from app.profiles p where p.email like 'bulk%'")
    page.set_viewport_size({"width": 380, "height": 800})
    switch("money@x.com")
    page.wait_for_selector("#tab-organiser:visible")
    page.click("#tab-organiser")
    check("checker sees 20 at a time", see("Page 1 of 3") and page.locator("li.payment").count() == 20)
    page.fill("[name=find]", "many")
    check("checker can search", see("Page 1 of 2"))
    page.fill("[name=find]", "")
    called.clear()
    first = page.locator("li.payment").first
    trx = first.locator("strong").inner_text()
    first.locator("text=Confirm").click()
    page.locator("li.payment").first.locator(".status", has_text="Confirmed").wait_for(timeout=5000)
    check("checker confirms in place", page.locator("li.payment").first.locator("strong").inner_text() == trx
          and called == ["set_payment_status"])
    check("checker screen fits a phone", page.evaluate("document.documentElement.scrollWidth <= innerWidth"))
    check("the checker's row names the job", page.locator("#orgband .short").inner_text() == "Payments" and page.evaluate("document.querySelector('#orgband').getBoundingClientRect().height") < 90)
    page.click("text=View the site")
    page.wait_for_selector(".top .bar:visible")
    check("the header stays on one line on a phone, with Admin and the ID side by side", page.evaluate("document.querySelector('.top .bar').getBoundingClientRect().height") < 90
          and page.locator("#tab-organiser").is_visible() and page.locator("#tab-participant .av").is_visible())
    # An organiser who makes an ID: the header knows them on the organiser page, even after a reload, before their pass is opened.
    page.click("#tab-participant")
    page.wait_for_selector("[name=name]")
    page.fill("[name=name]", "Mona Checker")
    page.fill("[name=phone]", "01911000077")
    page.fill("[name=university]", "Hill Tracts Test")
    page.click("text=Not listed? Type the full name")
    page.fill("[name=otherUni]", "Hill Tracts Test Universty")
    page.fill("[name=studentId]", "5600")
    page.select_option("[name=tshirt]", "S")
    page.click("text=Get my Celencia ID")
    page.wait_for_selector(".pass")
    page.click("#tab-organiser")
    page.wait_for_selector("#orgband .in")
    page.reload()
    page.wait_for_selector("#orgband .in")
    check("on the organiser page the header shows the organiser's own initial and ID", page.locator("#tab-participant .av").inner_text() == "M"
          and page.evaluate("document.querySelector('#tab-participant .idtext').textContent").startswith("CEL-"))
    if os.environ.get("SHOTS"):
        page.screenshot(path="/tmp/shot-checker.png")
        switch("admin@x.com")
        page.wait_for_selector("#tab-organiser:visible")
        page.wait_for_timeout(1000)   # the button shows a moment before it can be pressed
        for width, height, tag in [(1200, 850, "wide"), (380, 800, "phone")]:
            page.set_viewport_size({"width": width, "height": height})
            page.evaluate("document.querySelector('#tab-organiser').click()")   # hidden on a phone once in the panel
            page.wait_for_selector(".organiser")
            for name, file in [("Home", "home"), ("Payments", "pay"), ("People", "people"), ("Contests", "contests"),
                               ("Ambassadors", "codes"), ("Settings", "more")]:
                tab(name)
                if file == "codes":
                    page.locator("[data-code=ASCE-R] >> text=Show list").click() if page.locator("[data-code=ASCE-R] >> text=Show list").count() else None
                    page.click("text=Add a code") if page.locator("button:text-is('Add a code')").count() else None
                page.screenshot(path=f"/tmp/shot-{tag}-{file}.png", full_page=file != "pay")
                check(f"{tag} {file} has no sideways scroll", page.evaluate("document.documentElement.scrollWidth <= innerWidth"))

    # Event day receiving. The organiser gives roles and switches the QR on, a volunteer receives people.
    page.set_viewport_size({"width": 1200, "height": 850})
    # the entries inserted above skipped the website, which also records the leader as a member
    sql("insert into app.members select e.id, e.contest_id, e.leader, 'accepted' from app.entries e "
        "where e.contest_id = 'quiz' and not exists (select 1 from app.members m where m.entry_id = e.id) on conflict do nothing")
    sql("update app.entries set pay_status = 'verified' where contest_id = 'quiz'")
    person = sql("select app.code(p.number), p.email from app.profiles p where p.email like 'bulk%' order by p.number limit 1")
    other = sql("select app.code(p.number) from app.profiles p where p.email like 'bulk%' order by p.number offset 1 limit 1")[0]
    switch("admin@x.com")
    page.wait_for_selector("#tab-organiser:visible")
    page.click("#tab-organiser")
    tab("Settings")
    open_access()
    for email, role in [("vol@x.com", "volunteer"), ("desk@x.com", "helpdesk")]:
        add_person()
        page.fill("[name=email]", email)
        page.select_option("[name=role]", role)
        page.click("text=Give access")
        check("admin gives the role " + role, see(email))
    tab("Receiving")
    check("the organiser sees the live count", see("kits received") and page.locator(".station").count() == 10)
    page.click(".chip:has-text('Station split')")
    page.click("text=Propose a split")
    page.locator(".station .part").first.wait_for(timeout=5000)
    check("the split is saved", sql("select jsonb_array_length(station_plan) from app.settings")[0] > 0)
    page.click(".chip:has-text('Live count')")
    page.click("[aria-label='Show the QR on passes']")
    check("the QR is switched on", see("On. Every confirmed participant"))
    page.click("text=Lock size changes")
    check("sizes can be locked", see("Unlock size changes"))

    page.set_viewport_size({"width": 360, "height": 640})
    switch(person[1])
    page.wait_for_selector(".pass .kit svg")
    check("the participant sees the QR and their station", "Collect your kit at station" in page.inner_text(".pass .kitline") and "size locked" in page.inner_text(".pass .foot"))
    page.goto(SITE + "#/receive")
    check("and cannot reach the receiving page", see("no organiser access") and page.locator(".receive").count() == 0)

    switch("vol@x.com")
    page.wait_for_selector("#tab-organiser:visible")
    page.wait_for_selector("#tab-organiser:has-text('Receiving')")   # the button can be read before the role has loaded
    check("a volunteer's button says Receiving", page.inner_text("#tab-organiser") == "Receiving")
    page.click("#tab-organiser")
    page.wait_for_selector(".receive")
    check("the volunteer cannot pick the help desk", page.locator(".rbar option[value='0']").count() == 0)
    home_station = int(sql("select app.station_of(app.number_of(%s))", (person[0],))[0])
    page.select_option(".rbar select", str(home_station))
    left = lambda: int(page.inner_text(".rbar .counter b"))
    start = left()
    page.fill("[name=find]", person[0])
    page.click("button.match")
    check("the volunteer finds the person", see("OK to collect"))
    called.clear()
    page.click("text=Given")
    check("Given is saved in the database", see("Marked as given") and left() == start - 1
          and sql("select station, given_by from app.kits where profile = app.number_of(%s)", (person[0],)) == (home_station, "vol@x.com"))
    page.click("text=Undo (2 minutes)")
    check("undo takes it back", see("OK to collect") and sql("select count(*) from app.kits")[0] == 0 and left() == start)

    down[0] = True
    page.click("text=Given")
    check("with no signal the mark is kept on the phone", see("Marked as given") and see("No signal. 1 saved") and left() == start - 1
          and sql("select count(*) from app.kits")[0] == 0)
    page.click("text=Next person")
    page.fill("[name=find]", person[0])
    page.click("button.match")
    check("and the phone still knows they have been served", see("Already received"))
    page.click("text=Next person")
    down[0] = False
    page.evaluate("dispatchEvent(new Event('online'))")
    page.wait_for_function("() => !document.querySelector('.receive .offline')", timeout=15000)
    check("back in signal, the mark is sent", sql("select station from app.kits where profile = app.number_of(%s)", (person[0],)) == (home_station,))

    # someone else serves the next person while this phone still shows them as waiting
    page.fill("[name=find]", other)
    page.click("button.match")
    check("the second person is OK", see("OK to collect"))
    sql("insert into app.kits (profile, station, given_by, given_at) values (app.number_of(%s), 0, 'desk@x.com', now())", (other,))
    page.click("text=Given")
    check("a mark someone else made first is shown, not repeated", see("Already received") and see("the help desk")
          and sql("select given_by from app.kits where profile = app.number_of(%s)", (other,)) == ("desk@x.com",))
    page.click("text=Next person")
    page.reload()
    page.wait_for_selector(".receive")
    check("the receiving page survives a reload and remembers the station", page.input_value(".rbar select") == str(home_station))
    page.goto(SITE + "#/organiser")
    page.wait_for_selector(".receive")
    check("a volunteer who opens the organiser address only gets the scan screen", page.locator(".stations, .menucard").count() == 0)

    switch(person[1])
    page.wait_for_selector(".pass")
    check("the pass says the kit was collected", see("Kit collected at", ".pass"))
    page.click("text=Edit profile")
    check("the locked size is not offered", page.locator("[name=tshirt][type=hidden]").count() == 1 and see("Sizes are locked"))

    # The truss contest: the organiser sets it up, the desk accepts, a station tests, everyone watches.
    def type_in(selector, text):
        page.click(selector)
        page.keyboard.type(text, delay=30)

    def screen(path):
        page.goto(SITE + path)

    sql("insert into app.contests (id, name, type, min_members, max_members, fee, sort) values ('truss', 'Truss', 'team', 1, 3, 100, 90)")
    mates = [r[0] for r in [sql("select number from app.profiles where email like 'bulk%%' order by number offset %s limit 1", (i,)) for i in range(2, 14)]]
    for i, number in enumerate(mates):
        entry = sql("insert into app.entries (contest_id, leader, team_name, pay_method, pay_sender, pay_trx, pay_amount, pay_status) "
                    "values ('truss', %s, %s, 'bKash', '01900000000', %s, 100, 'verified') returning id",
                    (number, "Span %d" % (i + 1), "TRUSSLIVE%02d" % i))[0]
        sql("insert into app.members values (%s, 'truss', %s, 'accepted')", (entry, number))

    page.set_viewport_size({"width": 1200, "height": 850})
    switch("admin@x.com")
    page.wait_for_selector("#tab-organiser:visible")
    page.click("#tab-organiser")
    tab("Settings")
    open_access()
    for email, role in [("td@x.com", "truss_desk"), ("ts@x.com", "truss_station")]:
        add_person()
        page.fill("[name=email]", email)
        page.select_option("[name=role]", role)
        page.click("text=Give access")
        check("admin gives the role " + role, see(email))
    tab("Contests")
    page.click(".crow[data-card=truss]")
    page.click(".chip:has-text('Test queue')")
    page.select_option("select[aria-label='Truss contest']", "truss")
    page.click("text=Use this contest")
    page.click("button:has-text('Give truss IDs')")
    check("the organiser gives the truss IDs", see("12 of 12 confirmed teams have one") and sql("select count(*) from app.trusses")[0] == 12)
    member = sql("select p.email, t.number from app.trusses t join app.entries e on e.id = t.entry join app.profiles p on p.number = e.leader order by t.number limit 1")

    page.set_viewport_size({"width": 360, "height": 640})
    switch(member[0])
    check("the team sees its truss ID before the day", see("Bring it to truss receiving station", ".truss-card") and "T-001" in page.inner_text(".truss-card"))
    screen("#/truss/desk")
    check("a participant cannot open the desk", see("no organiser access") and page.locator(".receive").count() == 0)

    switch("td@x.com")
    page.wait_for_selector("#tab-organiser:has-text('Truss desk')")
    page.click("#tab-organiser")
    page.wait_for_selector("#truss-num")
    check("the desk role opens the truss desk", see("of 12 received", ".rbar"))
    for n in range(1, 8):
        type_in("#truss-num", "%03d" % n)
        page.wait_for_selector("#truss-weight")
        type_in("#truss-weight", str(200 + n))
        page.click("button:has-text('Accept and queue')")
        page.wait_for_selector("button:has-text('Next truss')")
        if n < 7:
            page.click("button:has-text('Next truss')")
    check("trusses are queued in turn", sql("select string_agg(station::text, '' order by number) from app.trusses where station is not null")[0] == "1234561"
          and see("2nd in line"))
    page.click("text=Undo (2 minutes)")
    check("the desk can undo", page.locator("#truss-weight").count() == 1 or see("Accept and queue"))
    check("and the database forgets it", sql("select count(*) from app.trusses where received_at is not null")[0] == 6)
    page.wait_for_selector("#truss-weight")
    type_in("#truss-weight", "207")
    page.keyboard.press("Enter")
    check("enter accepts", see("queued at station 1"))
    page.goto(SITE + "#/truss/station")
    check("the desk role cannot run a station", see("no organiser access"))
    page.goto(SITE + "#/receive")
    check("nor the kit screen", see("no organiser access"))

    switch("ts@x.com")
    page.wait_for_selector("#tab-organiser:has-text('Testing')")
    page.click("#tab-organiser")
    page.wait_for_selector(".tcode")
    check("a station sees its queue", page.inner_text(".tcode") == "T-001" and page.inner_text(".rbar .counter b") == "2")
    page.click("button:has-text('Call this team')")
    page.wait_for_selector("#truss-load")
    check("the call is saved", sql("select called_at is not null from app.trusses where number = 1")[0])
    # typing while the screen refreshes itself must not lose anything
    type_in("#truss-load", "4")
    sql("update app.trusses set station = 1, place = nextval('app.truss_place') where number = 2")   # something else on the screen changes
    page.wait_for_timeout(6000)
    page.keyboard.type("1.5", delay=200)
    check("a half typed result survives a refresh", page.input_value("#truss-load") == "41.5" and see("T-002", ".upnext")
          and page.evaluate("document.activeElement.id") == "truss-load")
    type_in("#truss-mm", "6.2")
    page.click("button:has-text('Save result')")
    check("the result is saved", see("Last: T-001 41.5 kg, 6.2 mm") and sql("select load_kg = 41.5 and deform_mm = 6.2 and tested_by = 'ts@x.com' from app.trusses where number = 1")[0])
    page.click("button:has-text('Fix (2 min)')")
    page.fill("#fix-load", "42")
    page.wait_for_timeout(6000)
    check("the fix box survives a refresh", page.input_value("#fix-load") == "42")
    page.click(".fixbox button:has-text('Save')")
    check("a slip is fixed", see("Last: T-001 42 kg"))
    head = page.inner_text(".tcode")
    page.click("button:has-text('Call this team')")
    page.click("button:has-text('Not here')")
    check("not here sends to the back", see(head, ".upnext") and see("missed 1×", ".upnext"))
    # the organiser moved the front truss while this screen was showing it
    head = page.inner_text(".tcode")
    sql("update app.trusses set station = 3 where number = %s", (int(head[2:]),))
    page.click("button:has-text('Call this team')")
    check("a changed queue is noticed", see("The queue changed", "#toast") or page.inner_text(".tcode") != head)
    page.select_option("select[aria-label=Station]", "4")
    page.wait_for_selector("button:has-text('Call this team')")
    page.click("button:has-text('Call this team')")
    page.wait_for_selector("#truss-load")
    ringing = int(page.inner_text(".tcode")[2:])

    # the big screen needs no sign-in
    page.set_viewport_size({"width": 1400, "height": 850})
    page.evaluate("localStorage.removeItem('fake-email')")
    page.goto(SITE + "#/board")
    page.reload()
    page.wait_for_selector(".bst")
    check("anyone can watch the big screen", page.locator(".bst").count() == 6 and see("Now calling", ".bgrid") and see("42 kg", ".bres"))
    leader = sql("select p.name from app.trusses t join app.entries e on e.id = t.entry join app.profiles p on p.number = e.leader where t.number = 2")[0]
    check("and it shows no person's name", leader not in page.inner_text(".tboard"))
    sql("update app.trusses set called_at = null where number = %s", (ringing,))
    page.wait_for_function("() => !document.querySelector('.bst .now.called')", timeout=8000)
    check("the big screen updates by itself", True)

    member = sql("select p.email from app.trusses t join app.entries e on e.id = t.entry join app.profiles p on p.number = e.leader where t.number = %s", (ringing,))[0]
    page.set_viewport_size({"width": 360, "height": 640})
    switch(member)
    check("the team sees its place", see("you are next", ".truss-card"))
    sql("update app.trusses set called_at = now() where number = %s", (ringing,))
    page.locator(".truss-card.loud").wait_for(timeout=20000)
    check("and is called to the station without reloading", see("Go to station 4 now", ".truss-card"))

    page.set_viewport_size({"width": 1200, "height": 850})
    switch("admin@x.com")
    page.wait_for_selector("#tab-organiser:visible")
    page.click("#tab-organiser")
    page.evaluate("() => { history.pushState({}, '', '#/organiser/truss'); window.dispatchEvent(new Event('popstate')); }")   # the old address
    page.wait_for_selector(".lanes")
    page.click(".lane >> nth=4 >> button.tchip >> nth=0")
    page.select_option("select[aria-label='Station to move to']", "6")
    page.wait_for_timeout(11000)
    check("the move box survives a refresh", page.input_value("select[aria-label='Station to move to']") == "6")
    page.click("button:has-text('As next up')")
    check("the organiser moves a truss", see("moved to station 6", "#toast") and sql("select count(*) from app.trusses where station = 6 and tested_at is null")[0] == 2)
    page.click(".lane >> nth=5 >> button:has-text('Close')")
    check("closing a station offers to share it out", see("would move"))
    page.click("button:has-text('Apply')")
    check("and the trusses are shared out", see("Carry these trusses") and sql("select count(*) from app.trusses where station = 6 and tested_at is null")[0] == 0)
    page.click("button:has-text('Pause results')")
    check("results can be paused", see("Show results again") and sql("select paused_at is not null from app.truss_setup")[0])
    page.click(".truss-tab button:has-text('Edit') >> nth=0")
    page.fill("input[aria-label='Load in kg']", "43")
    page.wait_for_timeout(11000)
    check("an edit survives a refresh", page.input_value("input[aria-label='Load in kg']") == "43")
    page.click(".truss-tab button:has-text('Save')")
    check("the organiser corrects a result", see("corrected", "#toast") and sql("select load_kg from app.trusses where number = 1")[0] == 43)
    for w, h in [(360, 640), (1200, 850)]:
        page.set_viewport_size({"width": w, "height": h})
        check("truss tab has no sideways scroll at %d" % w, page.evaluate("document.documentElement.scrollWidth <= innerWidth"))

    ################ History and Errors (17-history-errors.sql)
    page.set_viewport_size({"width": 1200, "height": 850})
    page.goto(SITE + "#/organiser/more")
    page.reload()
    page.wait_for_selector("[data-menu=history]")
    page.click("[data-menu=history] button")
    page.wait_for_selector("#history .hx-row")
    check("history lists the newest twenty changes", page.locator("#history .hx-row").count() == 20 and "Truss" in page.inner_text("#history .hx-row >> nth=0"))
    first = page.inner_text("#history .hx-row >> nth=0")
    page.click(".pager >> text=Next")
    page.wait_for_selector("text=Page 2")
    check("the next page is older", page.inner_text("#history .hx-row >> nth=0") != first)
    page.click(".pager >> text=Previous")
    page.wait_for_selector("text=Page 1")
    for name in ["Payments", "Profiles", "Teams", "Event day", "Site"]:
        page.click(f".chips >> text={name}")
        page.wait_for_selector("#history .hx-row")
        while page.locator(".pager button:has-text('Next'):enabled").count():   # every kind of change so far can be put in words
            n = page.inner_text(".pager span")
            page.click(".pager >> text=Next")
            page.wait_for_function("n => { const s = document.querySelector('.pager span'); return s && s.textContent !== n; }", arg=n)
        words = page.inner_text("#history")
        check("history shows " + name, "undefined" not in words and "[object" not in words and "null" not in words and page.locator("#history .broken").count() == 0)
    page.click(".chips >> text=Payments")
    page.wait_for_selector("#history >> text=Payment confirmed")
    page.select_option("#history-by", "staff")
    page.wait_for_selector("#history >> text=payment checker")
    check("history can show only what helpers did", page.locator("#history .hx-by:has-text('You (admin)')").count() == 0)
    page.select_option("#history-by", "")
    page.click(".chips >> text=Profiles")
    page.wait_for_selector("#history >> text=Made a profile")
    page.click("#history .hx-link >> nth=0")
    page.wait_for_selector("#history .hx-row")
    check("a row opens the person, with their own history", page.locator("#history .hx-row").count() <= 4 and page.locator("[name=studentId]").count() == 1)
    check("no error section for someone who hit none", page.locator("#person-errors").is_hidden())
    who = page.input_value("[name=email]")
    page.select_option("[name=tshirt]", "XXL" if page.input_value("[name=tshirt]") != "XXL" else "S")
    page.click("text=Save changes")
    page.wait_for_selector("#history >> text=Profile changed")
    check("a change shows at once, with the old and new value", "T-shirt size:" in page.inner_text("#history .hx-row >> nth=0") and "By You (admin)" in page.inner_text("#history .hx-row >> nth=0"))
    page.click("#history >> text=Show more") if page.locator("#history >> text=Show more").count() else None
    check("and the first one is there", see("Made a profile", "#history"))
    entry_id = sql("select id from app.entries where pay_status = 'verified' and team_name is not null order by id limit 1")[0]
    page.goto(SITE + "#/manage/entry/%d" % entry_id)
    page.reload()
    page.wait_for_selector("#history .hx-row")
    for _ in range(5):   # a truss that moved around a lot has more than one page
        if page.locator("#history >> text=Show more").count():
            page.click("#history >> text=Show more")
            page.wait_for_timeout(400)
    check("an entry has its history", see("Payment confirmed", "#history") or see("Registered team", "#history"))

    check("nothing has been reported as an error by normal use", sql("select count(*) from app.errors where title not like '%could not%' and title not like '%did not go%'")[0] == 0)
    sql("truncate app.errors, app.error_hits")
    # someone's page breaks, then the signal goes, then a server failure
    switch(who)
    page.wait_for_selector(".pass")
    page.evaluate("() => { Celenica.views.schedule = function () { throw new TypeError('x is null'); }; }")
    page.click("#menu >> text=Schedule")
    page.wait_for_selector(".broken")
    page.wait_for_function("() => !localStorage.getItem('celencia-errors')")
    check("a section that breaks is reported", tuple(sql("select title, page, times from app.errors")) == ("The schedule section did not show", "Schedule", 1))
    check("with the place in the files, and no address of the person", "TypeError" in sql("select detail from app.errors")[0] or "x is null" in sql("select detail from app.errors")[0])
    page.click("#menu >> text=Home")
    page.click("#menu >> text=Schedule")
    page.wait_for_timeout(300)
    check("once for each page load is enough", sql("select times from app.errors")[0] == 1)
    page.click("#tab-participant")
    page.wait_for_selector(".pass")
    down[0] = True
    page.click("text=Edit profile")
    page.click("text=Save")
    page.wait_for_selector("text=Could not reach the server")
    check("without signal it waits on the device", "could not be saved" in page.evaluate("localStorage.getItem('celencia-errors') || ''"))
    down[0] = False
    page.evaluate("window.dispatchEvent(new Event('online'))")
    page.wait_for_function("() => !localStorage.getItem('celencia-errors')")
    check("and is sent when the signal is back", sql("select count(*) from app.errors where title = 'The profile could not be saved'")[0] == 1)
    page.click("text=Save") if page.locator("form >> text=Save").count() else None
    page.evaluate("localStorage.removeItem('fake-email')")
    page.goto(SITE + "?error=access_denied&error_description=User+said+no")
    page.reload()
    page.wait_for_function("() => window.Celenica && document.querySelector('#toast.show')")
    page.wait_for_timeout(500)
    check("a failed sign-in is reported by a visitor", sql("select count(*) from app.errors where title = 'Sign in with Google failed'")[0] == 1)
    switch("admin@x.com")
    page.wait_for_selector("#tab-organiser:visible")
    page.click("#tab-organiser")
    check("Home says there are new errors", see("3 new errors"))
    page.click("button.todo:has-text('new errors')")
    page.wait_for_selector(".er")
    check("the Errors page lists them", page.locator(".er").count() == 3 and "New (3)" in page.inner_text(".chips"))
    page.click(".er:has-text('schedule section') >> text=See who")
    check("with who hit it", page.locator(".er-who .hx-link").count() == 1 and "x is null" in page.inner_text(".er-open pre"))
    text = page.evaluate("() => { let t; Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: (x) => { t = x; return Promise.resolve(); } } }); [...document.querySelectorAll('.er-open button')].find(b => b.textContent === 'Copy for Claude').click(); return t; }")
    name = sql("select name from app.profiles where email = %s", (who,))[0]
    check("the text for Claude says what broke and names nobody", "schedule section" in text and "x is null" in text and name not in text and "CEL-" not in text.replace("CELENCIA", ""))
    if os.environ.get("SHOTS"):
        page.screenshot(path="/tmp/shot-errors.png", full_page=True)
    page.click(".er:has-text('schedule section') >> text=Mark as fixed")
    page.wait_for_selector(".chips >> text=New (2)")
    page.click(".chips >> text=Fixed")
    check("fixed ones move to their own list", see("schedule section"))
    page.click(".er >> text=See who")
    page.click(".er-who .hx-link")
    page.wait_for_selector("#person-errors:visible")
    check("the person's page shows what they hit", "schedule section" in page.inner_text("#person-errors") and "Fixed." in page.inner_text("#person-errors"))
    for w, h in [(360, 640), (1200, 850)]:
        page.set_viewport_size({"width": w, "height": h})
        for where in ["more/history", "more/errors", "more"]:
            page.evaluate("w => { history.pushState({}, '', '#/organiser/' + w); window.dispatchEvent(new Event('popstate')); }", where)
            page.wait_for_selector({"more/history": ".hx-row", "more/errors": ".er", "more": ".menu-card"}[where])
            if os.environ.get("SHOTS"):
                page.screenshot(path="/tmp/shot-%s-%d.png" % (where.replace("/", "-"), w), full_page=True)
            check("%s has no sideways scroll at %d" % (where, w), page.evaluate("document.documentElement.scrollWidth <= innerWidth"))
    sql("alter function public.admin_history rename to not_there_yet")
    page.goto(SITE + "#/organiser/more/history")
    page.reload()
    page.wait_for_selector("text=Run database/17-history-errors.sql")
    check("before file 17 is run the screen says so", True)
    sql("alter function public.not_there_yet rename to admin_history")

    # The real contests and the ambassador call: a launch day, with 18-ambassador-call.sql as the organiser runs it.
    with psycopg.connect(dbname=DB, autocommit=True) as c:
        c.execute("truncate app.volunteers, app.files, app.holds, app.applications, app.error_hits, app.errors, app.trusses, app.kits, app.ambassadors, app.members, app.entries, app.profiles, app.audit_log restart identity")
        c.execute("delete from app.contests where id = 'truss'")   # made earlier by this test
        c.execute("delete from app.notices")
    subprocess.run(["psql", "-q", "-v", "ON_ERROR_STOP=1", "-d", DB, "-f", str(ROOT / "database/18-ambassador-call.sql"), "-f", str(ROOT / "database/19-ambassador-questions.sql"), "-f", str(ROOT / "database/20-payments.sql"), "-f", str(ROOT / "database/21-cancel-payment.sql"), "-f", str(ROOT / "database/22-contest-editor.sql"), "-f", str(ROOT / "database/23-files.sql"), "-f", str(ROOT / "database/21-cancel-payment.sql"), "-f", str(ROOT / "database/24-deadlines.sql"), "-f", str(ROOT / "database/25-volunteers.sql"), "-f", str(ROOT / "database/26-volunteer-kits.sql"), "-f", str(ROOT / "database/27-student-id.sql"), "-f", str(ROOT / "database/28-edit-profile.sql"), "-f", str(ROOT / "database/29-volunteer-managers.sql"), "-f", str(ROOT / "database/30-messenger-groups.sql")], check=True, capture_output=True)
    sql("update app.call_setup set opens_at = now() - interval '1 day', closes_at = now() + interval '5 days'")
    page.evaluate("localStorage.clear()")
    page.set_viewport_size({"width": 360, "height": 740})
    shots = os.environ.get("SHOTS")
    def snap(name):
        if shots:
            page.wait_for_timeout(300)
            page.screenshot(path="/tmp/call-%s.png" % name, full_page=True)
        check("no sideways scroll: " + name, page.evaluate("document.documentElement.scrollWidth <= innerWidth"))
    page.goto(SITE)
    page.wait_for_selector(".hero >> text=Become a campus ambassador")
    check("the home page has the call and no made-up dates", "Apply as a campus ambassador" in page.inner_text(".keydates") and "TBA" in page.inner_text(".keydates") and page.locator(".keydates > div").count() == 3)
    snap("home")
    page.click("#tabs >> text=Contests")
    check("eight contests, all TBA, with no fee", page.locator(".ccard").count() == 8 and page.locator(".ccard .status.tba").count() == 8 and "৳" not in page.inner_text("#contests-box"))
    snap("contests")
    page.click("[data-contest=truss]")
    text = page.inner_text("#app")
    check("a TBA contest shows its rule, its clashes and no form", "at all times" in text and "At the same time" in text and "Poster Paradox" in text and "Details coming soon" in text and page.locator("form").count() == 0)
    snap("truss")
    page.goto(SITE + "#/ambassador")
    page.reload()
    page.click("text=Sign in to apply")
    sign_in("cv@x.com")
    page.wait_for_selector("text=Make my ID >> nth=0")
    check("back from Google it returns to the call", page.evaluate("location.hash") == "#/ambassador")
    page.click("#app >> text=Make my ID")
    make_profile("Nusrat Jahan", "01711000999", "777")
    page.wait_for_selector("[name=department]")   # a new ID goes straight back to the form
    page.select_option("[name=department]", "Civil Engineering")
    page.select_option("[name=year]", "3rd")
    page.select_option("[name=role]", "Member")
    page.select_option("[name=reach]", "Under 50")
    page.select_option("[name=before]", "No")
    page.fill("[name=why]", "I can visit every class.")
    photo = {"name": "me.png", "mimeType": "image/png", "buffer": base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==")}
    page.set_input_files(".fb-pick", photo)
    page.wait_for_function("() => document.querySelector('.filefield .error').textContent")
    check("without a Drive it says so", "cannot be sent yet" in page.inner_text(".filefield"))
    sql("insert into app.drive (url, key) values ('https://script.google.com/macros/s/aaaaaaaaaaaaaaaaaaaaaaaa/exec', %s)", [os.environ.get("DRIVE_KEY", KEY)])
    page.click(".callform button[type=submit]")
    check("what is missing is said before sending", see("Paste the link") and see("name of your club"))
    page.fill("[name=facebook]", "facebook.com/nusrat")
    page.fill("[name=club]", "ASCE")
    page.click(".callform button[type=submit]")
    page.wait_for_function("() => [...document.querySelectorAll('.filefield .error')].some(x => x.textContent.includes('photo first'))")
    check("no application without a photo", sql("select count(*) from app.applications")[0] == 0)
    DRIVE_KEY["down"] = True
    page.set_input_files(".fb-pick", photo)
    page.wait_for_function("() => document.querySelector('.filefield .error').textContent.includes('Could not reach')", timeout=15000)
    check("a lost connection is said, and nothing counts as sent", sql("select count(*) from app.files where state = 'here'")[0] == 0)
    DRIVE_KEY["down"] = False
    page.set_input_files(".fb-pick", photo)
    page.wait_for_selector(".fb.sent")
    check("the photo is in the Drive, with a small picture for the admin", sql("select size, left(thumb, 22), state from app.files where state = 'here'") == (len(photo["buffer"]), "data:image/jpeg;base64", "here"))
    snap("apply")
    page.click(".callform button[type=submit]")
    check("an application is saved", see("Nothing more to do now") and sql("select answers ->> 'facebook' from app.applications")[0] == "https://facebook.com/nusrat")
    page.click("text=Change my answers")
    page.select_option("[name=reach]", "50 to 150")
    page.click("text=Save changes")
    check("and can be changed", see("50 to 150 students") and sql("select answers ->> 'reach' from app.applications")[0] == "50 to 150")
    snap("applied")

    switch("admin@x.com")
    page.wait_for_selector("#tab-organiser:visible")
    page.click("#tab-organiser")
    tab("Contests")
    page.wait_for_selector(".crow")
    snap("admin-contests")
    page.click(".crow[data-card=truss]")
    check("a TBA contest cannot be opened by mistake", page.locator("button:text-is('Reopen')").count() == 0)
    page.click(".chip:has-text('Test queue')")
    check("the queue is inside House of Trusses", see("Set up"))
    snap("admin-truss")
    page.click("button:text-is('All contests')")
    page.click(".crow[data-card=poster-paradox]")
    check("and in no other contest", page.locator(".chip:has-text('Test queue')").count() == 0)
    page.click(".chip:text-is('Files')")
    page.click("text=Use a Google Form instead")
    page.fill("[name=form_url]", "https://docs.google.com/forms/d/e/p/viewform?entry.1=CELID")
    page.click("text=Save link")
    page.wait_for_function("() => document.querySelector('#toast').textContent === 'Form link saved'")
    check("a contest's form link is saved", sql("select form_url from app.submissions where contest_id = 'poster-paradox'")[0].endswith("CELID"))
    # The contest editor, from TBA to open
    page.click(".chip:has-text('Details and form')")
    page.click("text=Add a question"); page.fill("[name=q0]", "Poster title")
    page.click("text=Add a question"); page.fill("[name=q1]", "Need a power socket?")
    page.locator(".ce-q").nth(1).locator("text=Choosing from a list").click()
    page.fill("[name=o1]", "Yes\nNo")
    page.click("text=Save and take off TBA")
    check("a contest needs a fee to come off TBA", "10 or more" in page.inner_text("[data-for=fee]"))
    page.fill("[name=fee]", "300")
    page.fill("[name=closes]", sql("select (now()::date + 2)::text")[0])
    snap("admin-editor")
    page.click("text=Save and take off TBA")
    page.wait_for_selector("button:text-is('Open registration')")
    check("the database has the new details", sql("select tba, open, fee, fields -> 1 -> 'options' from app.contests where id = 'poster-paradox'") == (False, False, 300, ["Yes", "No"]))
    page.click(".chip:has-text('Payment numbers')")
    page.select_option("[name=method]", "bKash"); page.fill("[name=number]", "01711111111"); page.click("text=Add number")
    page.wait_for_selector("[data-number]")
    page.click(".chip:has-text('Summary')")
    page.click("button:text-is('Open registration')")
    page.wait_for_selector(".contest-head .status.verified")
    check("and it is open", sql("select open from app.contests where id = 'poster-paradox'")[0])
    page.click(".chip:has-text('Details and form')")
    page.fill("[name=fee]", "350"); page.click("text=Save changes")
    page.wait_for_function("() => document.querySelector('.ce-bar').textContent.includes('Everything is saved')")
    check("an open contest can be changed", sql("select fee, open from app.contests where id = 'poster-paradox'") == (350, True))
    # The switch for codes
    tab("Ambassadors")
    page.click(".chip:has-text('Codes')")
    page.click(".cm:has-text('Money back later')")
    page.fill("[name=text]", "We will announce any money back after the event.")
    page.click("text=Switch to money back later")
    page.wait_for_selector(".cm.on em")
    check("codes are switched to money back later", sql("select code_mode, later_text from app.settings") == ("later", "We will announce any money back after the event."))
    snap("admin-switch")
    holder = sql("insert into app.profiles (email, name, phone, university, student_id, tshirt) select 'holder@x.com', 'Code Holder', '+8801899000002', university, 'HOLD-1', 'M' from app.profiles limit 1 returning number")[0]
    sql("insert into app.ambassadors (code, profile, token_limit) values ('LATER1', %s, 0) returning code", [holder])
    switch("later@x.com")
    make_profile("Later Person", "01899000001", "LATER-1")
    page.goto(SITE + "#/contest/poster-paradox"); page.reload()
    page.wait_for_selector("[name=refCode]")
    page.fill("[name=teamName]", "Late Birds"); page.fill("[name=info_q1]", "Bridges"); page.select_option("[name=info_q2]", "Yes")
    page.fill("[name=refCode]", "later1"); page.press("[name=refCode]", "Tab")
    page.wait_for_selector(".code-ok:visible")
    check("a full code is still accepted, with the admin's words and the full fee", "We will announce" in page.inner_text(".code-ok") and page.inner_text(".willpay") == "You will pay ৳350")
    page.click("text=Continue to payment")
    page.wait_for_selector(".paybox")
    check("no clock, the full fee, and the code is saved", page.locator(".timer").count() == 0 and page.inner_text(".payline .fee") == "৳350" and "Code LATER1 is saved" in page.inner_text(".signup"))
    snap("pay-later")
    page.locator("[name=paidTo]").first.check(force=True); page.fill("[name=sender]", "01899000001"); page.fill("[name=trxId]", "LATERTRX01")
    page.click(".payend button[type=submit]")
    page.wait_for_selector(".registered")
    check("registered, marked for later", sql("select pay_amount, later, owed, ref_code, info ->> 'q1' from app.entries where pay_trx = 'LATERTRX01'") == (350, True, 0, "LATER1", "Bridges") and see("Code LATER1 is saved"))
    switch("admin@x.com")
    page.goto(SITE + "#/organiser/contests/poster-paradox/edit"); page.reload()
    page.wait_for_selector(".ce")
    check("solo or team is locked now", "Locked" in page.inner_text(".ce-lock"))
    page.locator(".ce-q").first.locator("text=Stop asking").click()
    page.click("text=Save changes")
    page.wait_for_selector(".ce-sure")
    check("the page says what a change does to people already in", "1 entry already in this contest" in page.inner_text(".ce-sure"))
    page.click("text=Save anyway")
    page.wait_for_function("() => document.querySelector('.ce-bar').textContent.includes('Everything is saved')")
    check("a question is off and its answer kept", sql("select fields -> 0 ->> 'off' from app.contests where id = 'poster-paradox'")[0] == "true" and sql("select info ->> 'q1' from app.entries where pay_trx = 'LATERTRX01'")[0] == "Bridges")
    tab("Ambassadors")
    page.click(".chip:text-is('Page')")
    page.fill("[name=page_get]", "Event T-shirt")
    page.click("text=Save the page")
    page.wait_for_function("() => document.querySelector('#toast').textContent === 'Page saved'")
    check("the page's text is saved", sql("select page ->> 'get' from app.call_setup")[0] == "Event T-shirt")
    snap("admin-page")
    # The Drive under Settings, and a contest that asks for a file
    tab("Settings")
    page.click("[data-menu=drive] button")
    page.fill("[name=key]", "ffff" * 16); page.click("button:text-is('Save')")
    page.wait_for_function("() => document.querySelector('#toast').textContent.startsWith('Saved')")
    page.click("text=Check the connection")
    page.wait_for_function("() => document.querySelector('#app').textContent.includes('KEY is not the same')")
    check("a wrong key is noticed", True)
    page.fill("[name=key]", os.environ.get("DRIVE_KEY", KEY)); page.click("button:text-is('Save')")
    page.wait_for_function("() => !document.querySelector('[name=key]').value")
    page.click("text=Check the connection")
    page.wait_for_selector(".code-ok")
    check("the right one works, and is not sent back", "It works" in page.inner_text(".code-ok") and KEY not in page.content())
    snap("admin-drive")
    tab("Contests")
    page.click(".crow[data-card=concrete]")
    page.click(".chip:has-text('Details and form')")
    page.click("text=Add a question"); page.fill("[name=q0]", "Mix design")
    page.click(".ce-q >> text=Sending a file"); page.fill("[name=n0]", "One PDF"); page.fill("[name=fee]", "500")
    page.click("text=Save and take off TBA")
    page.locator("[data-for=closes]", has_text="Choose the last day").wait_for()
    page.evaluate("location.hash = '#/organiser/more/deadlines'")
    page.wait_for_selector("[name=day]")
    page.fill("[name=day]", "2099-01-20"); page.click("form >> text=Save")
    page.wait_for_function("document.querySelector('[name=day]').value === '2099-01-20'")
    check("the admin sets the hard deadline", sql("select final_day::text from app.settings")[0] == "2099-01-20" and see("TBA, no date yet"))
    snap("admin-deadlines")
    page.evaluate("location.hash = '#/organiser/contests/concrete/edit'")
    page.wait_for_selector("[name=closes]")
    page.fill("[name=closes]", "2099-02-01"); page.click("text=Save and take off TBA")
    page.locator("[data-for=closes]", has_text="after the hard deadline, 20 January 2099").wait_for()
    check("a contest's deadline cannot be after it", True)
    page.fill("[name=closes]", "2099-01-10"); page.click("text=Save and take off TBA")
    page.wait_for_selector("button:text-is('Open registration')")
    sql("insert into app.pay_numbers (contest_id, method, number) values ('concrete', 'bKash', '+8801711111111')")
    page.reload(); page.click("button:text-is('Open registration')")
    page.wait_for_selector(".contest-head .status.verified")
    switch("filer@x.com")
    make_profile("File Person", "01899000009", "FILE-1")
    page.goto(SITE + "#/contest/concrete"); page.reload()
    page.wait_for_selector("[name=teamName]")
    check("the page says what to prepare", see("Have this ready before you register") and see("Mix design (One PDF)"))
    page.fill("[name=teamName]", "Mixers")
    page.click("text=Continue to payment")
    page.wait_for_function("() => document.querySelector('.filefield .error').textContent")
    check("nobody pays before the file is sent", "Send this file first" in page.inner_text(".filefield"))
    pdf = lambda n: {"name": n, "mimeType": "application/pdf", "buffer": b"%PDF-1.4 " + n.encode()}
    page.set_input_files(".fb-pick", pdf("one.pdf")); page.wait_for_selector(".fb.sent")
    page.reload(); page.wait_for_selector(".fb.sent")
    check("the file is still there after a reload", "one.pdf" in page.inner_text(".fb.sent") and page.input_value("[name=teamName]") == "Mixers")
    snap("file-signup")
    page.click("text=Continue to payment"); page.wait_for_selector(".paybox")
    page.locator("[name=paidTo]").first.check(force=True); page.fill("[name=sender]", "01899000009"); page.fill("[name=trxId]", "FILETRX999")
    page.click(".payend button[type=submit]"); page.wait_for_selector(".registered")
    page.set_input_files(".registered .fb-pick", pdf("two.pdf"))
    page.wait_for_function("() => (document.querySelector('.registered .fb.sent') || {textContent: ''}).textContent.includes('two.pdf')")
    now = lambda: sql("select f.name, f.drive_name, f.drive_id from app.entries e join app.files f on f.id::text = e.info ->> 'q1' where e.pay_trx = 'FILETRX999'")
    check("it can be replaced before the payment is confirmed", now()[0] == "two.pdf" and re.match(r"CEL-\d{5} File Person, Mix design$", now()[1]) is not None)
    page.wait_for_timeout(300)
    if not os.environ.get("DRIVE"):
        check("the old one is in the trash, the new one is not", [v[3] for v in DRIVE.values() if v[0] == "Eco-Concrete"] == [True, False] and DRIVE[now()[2]][2].endswith(b"two.pdf"))
    snap("file-registered")
    sql("update app.entries set pay_status = 'verified' where pay_trx = 'FILETRX999'")
    page.reload(); page.wait_for_selector(".registered .gotfile")
    check("a confirmed payment locks it", see("Locked, because your payment is confirmed") and page.locator(".registered .fb-pick").count() == 0)
    switch("admin@x.com")
    page.goto(SITE + "#/organiser/contests/concrete/form"); page.reload()
    page.wait_for_selector("[data-file]")
    check("the admin sees the file, with links into the Drive", now()[2] in page.get_attribute("[data-file] a", "href") and "drive/folders/" in page.get_attribute("a:has-text('Open the folder')", "href") and "1 with a confirmed payment" in page.inner_text(".filelist"))
    snap("admin-files")
    page.click("[data-file] >> text=Manage")
    page.click("text=Unlock file"); page.wait_for_selector("text=Lock it again")
    snap("admin-unlock")
    switch("filer@x.com")
    page.goto(SITE + "#/contest/concrete"); page.reload()
    page.wait_for_selector(".registered .fb-pick", state="attached")
    check("the person can send it again, once", see("again, once"))
    page.set_input_files(".registered .fb-pick", pdf("three.pdf"))
    page.wait_for_selector(".registered .gotfile")
    check("and then it is locked again", now()[0] == "three.pdf" and page.locator(".registered .fb-pick").count() == 0)
    switch("admin@x.com")
    page.goto(SITE + "#/organiser"); page.reload()
    tab("Ambassadors")
    page.click(".chip:has-text('Applications')")
    page.click(".applicant >> button:text-is('Select')")
    page.wait_for_selector(".applicant .status.verified")
    check("an applicant is selected", sql("select choice from app.applications")[0] == "yes")
    check("with the photo beside the name", page.get_attribute(".applicant .ap-photo", "src").startswith("data:image/jpeg") and "drive.google.com/file" in page.get_attribute(".applicant a:has-text('Photo in Drive')", "href"))
    snap("admin-applications")
    tab("Settings")
    open_access()
    snap("admin-access")

    switch("cv@x.com")
    page.click(".call")
    check("nobody is asked for a photo yet, and the new text shows", see("Event T-shirt"))
    sql("update app.call_setup set closes_at = now() - interval '1 minute'")
    switch("admin@x.com")
    page.wait_for_selector("#tab-organiser:visible")
    page.click("#tab-organiser")
    tab("Ambassadors")
    sql("insert into app.files (profile, place, field, name, drive_name, state, size, drive_id, folder_id) select number, 'call', 'photo', 'x.jpg', 'x', 'here', 10, 'left-over', 'f' from app.profiles where email = 'filer@x.com'")
    DRIVE["left-over"] = ["Ambassador photos", "x", b"", False]
    page.reload(); page.wait_for_selector("text=Publish the results")
    page.click("text=Publish the results")
    page.click("text=Press again to publish")
    check("the results are published", see("Results are published") and sql("select count(*) from app.ambassadors where code = 'NUSRAT-BUET'")[0] == 1)
    page.click("text=Delete 1 photo"); page.click("text=Press again to delete")
    page.wait_for_function("() => !document.querySelector('#app').textContent.includes('were not selected: ')")
    check("photos of people who were not selected are deleted, the others stay", sql("select count(*) from app.files where place = 'call' and state = 'here'")[0] == 1 and (os.environ.get("DRIVE") or DRIVE["left-over"][3]))
    page.goto(SITE + "#/organiser/more/history")
    page.reload()
    page.wait_for_selector(".hx-row")
    said = page.inner_text("#history")
    page.click("button:text-is('Next')")
    page.wait_for_function("t => document.querySelector('#history').innerText !== t && document.querySelector('.hx-row')", arg=said)
    said += page.inner_text("#history")
    check("and says a file was sent, not its number", "Sent a new file\n" in said and "File unlocked" in said and "File locked" not in said)
    check("history says it in words", "Published the ambassador results" in said and "Applied as campus ambassador" in said)
    switch("cv@x.com")
    page.click(".call")
    check("the person is told", see("You are selected as a campus ambassador"))
    snap("selected")
    page.click("#tabs >> text=Schedule")
    snap("schedule")
    page.click(".chip:has-text('Buses')")
    snap("buses")
    page.set_viewport_size({"width": 1200, "height": 850})
    page.click("#menu >> text=Schedule")
    snap("buses-wide")
    page.click("#menu >> text=Contests")
    snap("contests-wide")

    # Volunteers, from an empty list to the group link on My pass.
    page.set_viewport_size({"width": 360, "height": 740})
    page.goto(SITE + "#/volunteer")
    page.reload()
    check("the volunteer form starts closed", see("Applications are closed"))
    def admin_volunteers():
        switch("admin@x.com")
        page.wait_for_selector("#tab-organiser:visible")
        page.goto(SITE + "#/organiser/people")
        page.reload()
        page.click(".chip:text-is('Volunteers')")
        page.wait_for_selector("[data-event]")
    admin_volunteers()
    page.click("button:text-is('Open the form')")
    page.click("button:text-is('Put up the notice')")
    check("the notice goes up once, as important", see("The notice is on the front page") and page.locator("button:text-is('Put up the notice')").count() == 0 and sql("select important from app.notices")[0])
    page.evaluate("localStorage.removeItem('fake-email')")
    page.goto(SITE)
    page.reload()
    page.wait_for_selector("#banner >> text=Volunteers wanted")
    snap("vol-home")
    page.click("#banner button")
    snap("vol-notice")
    page.click(".notice a.button")
    check("the notice opens the form in the same tab", see("Sign in to apply") and page.evaluate("location.hash") == "#/volunteer" and len(page.context.pages) == 1)
    page.click("text=Sign in to apply")
    sign_in("vol1@x.com")
    page.wait_for_selector("text=Make my ID >> nth=0")
    check("back from Google it returns to the form", page.evaluate("location.hash") == "#/volunteer")
    page.click("#app >> text=Make my ID")
    make_profile("Tahsin Karim", "01711000771", "202304072")
    page.wait_for_selector(".wants")
    check("a new ID goes straight to the form, with the batch filled in", page.evaluate("location.hash") == "#/volunteer" and page.input_value("[name=batch]") == "23")
    check("nine events, one choice", page.locator(".wants input[type=radio]").count() == 9)
    page.click(".callform button[type=submit]")
    check("what is missing is said", see("Choose your section") and see("Paste the link") and see("Choose one event"))
    page.select_option("[name=section]", "B")
    page.fill("[name=facebook]", "https://www.facebook.com/tahsin.karim.123")
    page.click(".opts label:has-text('Sports')")
    check("no warning for other events", not page.locator(".opts .volwarn").is_visible() and see("No time for any contest"))
    page.click(".opts label:has-text('House of Trusses')")
    check("trusses warn that it takes the whole day", page.locator(".opts .volwarn").is_visible() and see("free the entire day"))
    snap("vol-form")
    page.set_viewport_size({"width": 1200, "height": 850})
    snap("vol-form-wide")
    page.set_viewport_size({"width": 360, "height": 740})
    page.click(".callform button[type=submit]")
    check("a volunteer application is saved", see("Your application is in") and see("House of Trusses") and sql("select section, event from app.volunteers") == ("B", 4))
    page.click("text=Change my answers")
    page.select_option("[name=section]", "C")
    page.click("text=Save changes")
    check("and can be changed", see("Change my answers") and sql("select section, event from app.volunteers") == ("C", 4))
    page.click("text=Open my pass")
    check("the warning stays on the pass", see("free the entire day"))
    check("the pass says applied, with no group link", see("if you are selected") and page.locator(".volcard a").count() == 0)

    switch("vol2@x.com")
    make_profile("Sadia Islam", "01711000772", "2305072")
    page.wait_for_selector(".pass")
    check("no volunteer card for others", page.locator(".volcard").count() == 0)
    page.goto(SITE + "#/volunteer")
    page.reload()
    check("another department is told why", see("Only for BUET Civil students") and page.locator(".wants").count() == 0)
    snap("vol-other")
    check("with someone to message instead of a second account", page.get_attribute(".callform .helpnote a", "href").startswith("https://m.me/"))
    page.click("text=Edit my student ID")
    page.wait_for_selector(".editprofile")
    snap("edit-profile")
    page.fill("[name=studentId]", "202304072")
    page.click("text=Save changes")
    check("an ID in use is refused, however it is written", see("already registered"))
    page.fill("[name=studentId]", "2304073")
    page.click("text=Save changes")
    page.wait_for_selector(".wants")
    check("a corrected ID goes straight back to the form, which is now open to them", page.evaluate("location.hash") == "#/volunteer" and sql("select student_id from app.profiles where email = 'vol2@x.com'")[0] == "2304073")
    page.click("#tab-participant")
    page.wait_for_selector(".pass button.edit")
    spot = page.locator(".pass button.edit").bounding_box()
    check("the edit button is on the first screen of a phone", spot["y"] + spot["height"] < 740 - 56)
    snap("pass-edit")
    page.click(".pass button.edit")
    page.fill("[name=university]", "KUET")
    page.click("text=Save changes")
    page.wait_for_selector(".editprofile [data-for=form]:not(:empty), .pass")
    check("the university can be corrected too", "(KUET)" in sql("select university from app.profiles where email = 'vol2@x.com'")[0] and page.locator(".pass").count() == 1)

    sql("insert into app.volunteers (profile, batch, section, facebook, event) select number, '21', 'A', 'https://facebook.com/x' || number, 4 from app.profiles where email <> 'vol1@x.com'")
    others = sql("select count(*) from app.volunteers")[0] - 1
    admin_volunteers()
    snap("vol-admin")
    page.click("[data-event='4']")
    page.wait_for_selector("[data-volunteer]")
    check("an event has its own address", page.evaluate("location.hash") == "#/organiser/people/volunteers/4")
    page.fill("[name=link]", "https://evil.com/x")
    page.click("text=Save link")
    check("only a group link is taken", see("Paste the invite link of the Messenger group"))
    page.select_option("[name=vol_batch]", "23")
    check("the batch narrows the list", page.locator("[data-volunteer]").count() == 1)
    page.click("[data-volunteer] [aria-pressed=false]")
    page.wait_for_selector("[data-volunteer] [aria-pressed=true]")
    check("selecting does not lose what is being typed", page.input_value("[name=link]") == "https://evil.com/x" and sql("select count(*) from app.volunteers where selected")[0] == 1)
    page.fill("[name=link]", "https://m.me/j/trusses-x/?send_source=gc%3Acopy_invite_link_c")
    page.click("text=Save link")
    page.wait_for_function("() => document.querySelector('#toast').textContent.includes('saved')")
    check("a group link is saved", sql("select link from app.vol_events where id = 4")[0] == "https://m.me/j/trusses-x/?send_source=gc%3Acopy_invite_link_c")
    page.select_option("[name=vol_batch]", "")
    snap("vol-event")
    if others > 1:
        page.click("text=/Select all below/")
        page.wait_for_function("() => !document.querySelector('[data-volunteer] [aria-pressed=false]')")
        check("everyone below is selected with one tap", sql("select bool_and(selected) from app.volunteers")[0])
    page.set_viewport_size({"width": 1200, "height": 850})
    snap("vol-event-wide")
    page.click("text=All events")
    check("the list shows it", see("Link added"))
    page.goto(SITE + "#/organiser")
    page.wait_for_selector(".people-money")
    n = sql("select count(*) from app.volunteers where selected")[0]
    check("selected volunteers count as confirmed", str(n) + " are volunteers" in page.inner_text(".people-money") and int(page.inner_text(".people-money b >> nth=0")) >= n)
    snap("vol-count")
    page.goto(SITE + "#/organiser/more/history")
    page.reload()
    page.wait_for_selector(".hx-row")
    said = page.inner_text("#history")
    check("history says it in words", "elected as a volunteer" in said and "Volunteer group link changed" in said)
    switch("vol1@x.com")
    page.wait_for_selector(".volcard a")
    check("the button says Messenger", see("Join the Messenger group"))
    check("a selected volunteer gets the group link on the pass", page.get_attribute(".volcard a", "href") == "https://m.me/j/trusses-x/?send_source=gc%3Acopy_invite_link_c")
    snap("vol-pass-wide")
    page.set_viewport_size({"width": 360, "height": 740})
    snap("vol-pass")
    page.click(".pass button.edit")
    check("a selected volunteer's ID is locked, with the reason", see("because you are a selected volunteer") and page.locator("[name=studentId]").count() == 0)
    snap("edit-locked")
    page.fill("[name=name]", "Tahsin A Karim")
    page.click("text=Save changes")
    page.wait_for_selector(".pass")
    check("the rest can still be changed", "Tahsin A Karim" in page.inner_text(".pass"))
    page.goto(SITE + "#/volunteer")
    page.reload()
    check("and can no longer change the event", see("You are selected") and page.locator("text=Change my answers").count() == 0)

    # A volunteer manager: only their events, only the volunteers.
    sql("update app.volunteers set selected = false where profile <> (select number from app.profiles where email = 'vol1@x.com')")
    sql("update app.volunteers set event = 9 where profile = (select max(profile) from app.volunteers where not selected)")
    switch("admin@x.com")
    page.wait_for_selector("#tab-organiser:visible")
    page.goto(SITE + "#/organiser/more/access")
    page.reload()
    page.click("text=Add a person")
    page.fill("[name=email]", "lead@x.com")
    page.select_option("[name=role]", "vol_manager")
    check("a manager's boxes are the events", page.locator("[data-event]:visible").count() == 9 and page.locator("[data-contest]:visible").count() == 0)
    page.click("text=Give access")
    check("a manager needs an event", see("Choose at least one event"))
    page.check("input[data-event='4']"); page.check("input[data-event='5']")
    snap("manager-add")
    page.click("text=Give access")
    check("the manager is added with their events", see("Volunteer manager: House of Trusses, Paper Tower Challenge"))
    switch("lead@x.com")
    page.wait_for_selector("#tab-organiser:visible")
    check("the button names the job", page.inner_text("#tab-organiser") == "Volunteers")
    page.click("#tab-organiser")
    page.wait_for_selector("button.crow")
    text = page.inner_text("body")
    check("a manager sees two events and nothing of the admin", page.locator("button.crow").count() == 2 and page.locator("nav.tabs").count() == 0 and not any(w in text for w in ["Close the form", "notice is", "Download", "Payments", "Settings"]))
    snap("manager-home")
    page.click("button.crow[data-event='4']")
    page.wait_for_selector("[data-volunteer]")
    check("no email addresses", "@x.com" not in page.inner_text("#app"))
    before = sql("select count(*) from app.volunteers where selected")[0]
    page.click("[data-volunteer] [aria-pressed=false] >> nth=0")
    page.wait_for_function("() => document.querySelector('#toast').textContent.includes('selected')")
    check("a manager can select", sql("select count(*) from app.volunteers where selected")[0] == before + 1)
    snap("manager-event")
    page.reload()
    page.wait_for_selector("[data-volunteer]")
    check("reloading stays on the event", page.evaluate("location.hash") == "#/organiser/people/volunteers/4")
    page.goto(SITE + "#/organiser/people/volunteers/9")
    page.reload()
    page.wait_for_selector("button.crow")
    check("another event's address shows only their own list", page.locator("button.crow").count() == 2 and "Sports" not in page.inner_text("#app"))
    for address in ["#/organiser/pay", "#/organiser/more/access", "#/manage/person/CEL-00001"]:
        page.goto(SITE + address)
        page.reload()
        page.wait_for_selector("button.crow")
    check("the admin's addresses lead to the volunteers", see("Look at each person"))
    sql("update app.staff set contests = '{5}' where email = 'lead@x.com'")
    page.goto(SITE + "#/organiser")
    page.reload()
    page.wait_for_selector("text=Messenger group >> nth=0")
    check("with one event it opens at once", see("Paper Tower Challenge") and page.locator("text=All events").count() == 0)

    # Inside another app's browser: say so before Google refuses.
    for ua, words, android in [("Mozilla/5.0 (Linux; Android 14; SM-A145F; wv) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/490.0;]", "Open this page in your browser first", True),
                               ("Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Mobile/22B83 [FBAN/FBIOS;FBAV/490.0;]", "Open this page in Safari first", False)]:
        page.add_init_script("Object.defineProperty(navigator, 'userAgent', { configurable: true, get: function () { return %r; } })" % ua)
        page.evaluate("localStorage.removeItem('fake-email'); localStorage.setItem('celenica2-ref', 'ABC50')")
        page.goto(SITE + "#/volunteer")
        page.reload()
        page.click("text=Sign in to apply")
        check("inside Facebook the sign-in page warns: " + words, see(words) and see("Try Google sign-in here anyway"))
        if android:
            href = page.get_attribute(".warnbox a.button", "href")
            check("the browser link names no browser, and keeps the page and the code", href.startswith("intent://") and "?ref=ABC50#/volunteer#Intent;scheme=http;action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;end" in href and "package" not in href)
        snap("inside-" + ("android" if android else "iphone"))
    page.add_init_script("Object.defineProperty(navigator, 'userAgent', { configurable: true, get: function () { return 'Mozilla/5.0 Chrome/131.0'; } })")
    page.evaluate("localStorage.removeItem('celenica2-ref')")

    page.goto(SITE + "?demo")
    page.click("#tab-participant")
    check("?demo still opens the demo", see("Or open a sample account"))
    check("no script errors", not errors)
    browser.close()
subprocess.run(["dropdb", DB], check=True)
