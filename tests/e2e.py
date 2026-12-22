# Full click-through in a real browser. Needs: pip install playwright && playwright install chromium
# Run from the demo folder with: python tests/e2e.py
import json
import os
import re
from pathlib import Path
from playwright.sync_api import sync_playwright

URL = (Path(__file__).resolve().parent.parent / "index.html").as_uri()

def check(label, ok):
    print(("ok   " if ok else "FAIL ") + label)
    if not ok:
        raise SystemExit(1)

with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page(viewport={"width": 1200, "height": 850})
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: m.type == "error" and errors.append(m.text))
    page.goto(URL)

    # The home page, before anyone signs in: banner, dates, sponsors, questions. No sign-in box and no contest list here.
    check("home page shows the banner and the ID card", page.locator(".hero").count() == 1 and "CEL-" in page.inner_text(".idcard .code"))
    check("the banner shows the days to the event", page.locator(".idcard .days").count() == 1)
    check("home page has no sign-in box, only a button", page.locator("[name=email]").count() == 0 and page.locator("#tab-participant").inner_text() == "Sign in")
    check("home page lists no contests, only a button to them", page.locator(".ccard").count() == 0 and page.locator(".hero >> text=See the contests").count() == 1)
    check("home page shows the dates to remember", page.locator(".keydates > div").count() == 4)
    check("home page shows sponsors and partners", page.locator(".sponsors > *").count() == 4)
    check("common questions open and close", page.locator(".faq p").count() == 0)
    page.click(".faq button >> nth=1")
    check("a question opens its answer", page.locator(".faq p").count() == 1 and "one ID" in page.inner_text(".faq p"))
    page.click(".faq button >> nth=1")
    check("and closes again", page.locator(".faq p").count() == 0)
    check("the latest notice shows under the banner", "Latest notice:" in page.inner_text("button.latest"))
    check("the footer has the contact lines", "Questions:" in page.inner_text("#site-foot") and "Facebook" in page.inner_text("#site-foot"))
    check("the menu has four items", page.locator("#menu button").count() == 4 and page.locator("#menu button[aria-current=page]").inner_text() == "Home")

    # Every public page works without signing in.
    page.click("#menu >> text=Contests")
    page.wait_for_selector("h1:has-text('Contests')")
    check("the Contests page lists the contests", page.locator(".ccard").count() == 6 and page.evaluate("location.hash") == "#/contests")
    check("signed out it is one list", page.locator("#contests-box h2").count() == 0 and page.locator("#contests-box h1").inner_text() == "Contests")
    page.click("#contests-box .chip:has-text('Team')")
    check("the Team filter keeps only team contests", page.locator("#contests-box .ccard").count() == 3)
    page.click("#contests-box .chip:has-text('All')")
    page.click("#menu >> text=Schedule")
    page.wait_for_selector("h1:has-text('Schedule and venue')")
    rows = page.locator(".day > div .time").all_inner_texts()
    check("the schedule lists the day in time order", rows[0] == "TBA" and rows[-1] == "TBA" and rows[1:-1] == sorted(rows[1:-1], key=lambda t: (int(t.split(":")[0]) % 12 + (12 if "PM" in t else 0), t)))
    check("the schedule shows the venue and a map link", "BUET, Dhaka" in page.inner_text(".venue") and page.locator(".venue a.button").count() == 1)
    page.click("#menu >> text=Notices")
    page.wait_for_selector("h1:has-text('Notices')")
    check("the Notices page shows the sample notice", page.locator(".notice").count() == 1)
    page.click("#menu >> text=Home")
    page.click(".hero >> text=See the contests")
    page.wait_for_selector("h1:has-text('Contests')")
    page.click("[data-contest=solo]")
    page.wait_for_selector(".cols")
    check("a contest can be read without signing in", "Solo Challenge" in page.inner_text("h1.title") and "Rules" in page.inner_text("main"))
    check("and asks for sign-in to register", page.locator("button:has-text('Sign in to register')").count() == 1 and page.locator("[name=trxId]").count() == 0)
    top, low = [page.locator(".contest-page .cols > *").nth(i).bounding_box() for i in (0, 1)]
    check("the contest details and registration are one above the other, same width", low["y"] >= top["y"] + top["height"] and abs(top["width"] - low["width"]) < 2)
    page.click("button:has-text('Sign in to register')")
    page.wait_for_selector("[name=email]")
    check("the sign-in button opens the sign-in page", page.evaluate("location.hash") == "#/signin")

    def sign_in(email):
        if page.locator("[name=email]").count() == 0:
            page.click("#tab-participant")
        page.fill("[name=email]", email)
        page.click("text=Continue")

    # The page changes on the address event, so wait for the new screen before checking it.
    def contests():
        page.click(("#menu" if page.locator("#menu").is_visible() else "#tabs") + " >> text=Contests")
        page.wait_for_selector("#contests-box")

    def next_step():
        page.click("text=Check and continue to pay")
        page.wait_for_selector("[name=trxId]")

    def open_contest(contest):
        if page.locator(f"[data-contest={contest}]").count() == 0:
            contests()
        page.click(f"[data-contest={contest}]")
        page.wait_for_selector(".cols")

    def back():
        page.click("#tab-participant")
        page.wait_for_selector(".pass")

    def headline():
        return page.locator(".headline b").all_inner_texts()

    def tab(name):
        page.click(f"nav.tabs button:has-text('{name}')")

    def pay_row(trx):
        return page.locator(f".pay-row[data-trx={trx}]")

    def no_sideways_scroll():
        return page.evaluate("document.documentElement.scrollWidth <= innerWidth")

    with page.context.expect_page() as popup:
        page.click("main >> text=how we use your details")
    note = popup.value
    note.wait_for_load_state()
    check("the privacy note opens in its own tab", "Ambassadors and clubs" in note.inner_text("main"))
    note.set_viewport_size({"width": 380, "height": 800})
    note.screenshot(path="/tmp/privacy-phone.png", full_page=True)
    check("the privacy note fits a phone", note.evaluate("document.documentElement.scrollWidth <= innerWidth"))
    note.close()
    sign_in("new@example.com")
    check("signed in with no ID yet, the button says Make my ID, filled because that page is open", "Make my ID" in page.inner_text("#tab-participant") and page.locator("#tab-participant[aria-current=page]").count() == 1)
    page.fill("[name=name]", "Demo <img src=x onerror=alert(1)>")
    page.fill("[name=phone]", "+880 1700-000001")
    page.fill("[name=university]", "buet")
    check("typing a short form finds the university", page.locator(".choices button", has_text="Bangladesh University of Engineering").count() == 1)
    page.click(".choices button:has-text('Bangladesh University of Engineering')")
    page.fill("[name=studentId]", "2100001")
    page.select_option("[name=tshirt]", "L")
    page.click("text=Get my Celencia ID")
    check("duplicate phone and student ID are blocked", page.locator(".error:not(:empty)").count() == 2)
    page.fill("[name=phone]", "01800000000")
    page.fill("[name=studentId]", "2199999")
    page.click("text=Get my Celencia ID")
    check("profile gets an ID", page.inner_text(".pass .code") == "CEL-0007")
    check("the button now shows the ID with the person's initial", page.locator("#tab-participant .idtext").inner_text() == "CEL-0007" and page.locator("#tab-participant .av").inner_text() == "D")
    check("My pass lists no contests", page.locator("[data-contest]").count() == 0)
    check("someone in no contest is offered to choose", page.locator(".choose button").inner_text() == "Choose your contests" and page.locator(".todo").count() == 0 and page.locator(".dot").count() == 0)
    page.click(".choose button")
    page.wait_for_selector("#contests-box")
    check("which opens the Contests page, one list while they are in none", page.locator(".ccard").count() == 6 and page.locator("#contests-box h2").count() == 0 and "Anyone can read" not in page.inner_text("main"))
    check("away from the pass it is an outline", page.locator("#tab-participant[aria-current]").count() == 0 and page.locator("#tab-participant.signin").count() == 0)
    page.click("#tab-participant")
    page.wait_for_selector(".pass")

    check("no payment form on the profile", page.locator("[name=trxId]").count() == 0)

    page.click("text=Edit profile")
    page.fill("[name=phone]", "01700000002")
    page.click("text=Save changes")
    check("edit cannot take another person's phone", page.locator(".error:not(:empty)").count() == 1)
    page.fill("[name=phone]", "01800000000")
    page.select_option("[name=tshirt]", "XL")
    page.click("text=Save changes")
    check("profile edit is saved", "T-shirt XL" in page.inner_text(".pass"))

    open_contest("team")
    check("contest page has details", page.locator("text=Rules").count() == 1)
    page.go_back()
    page.wait_for_selector("#contests-box")
    check("back button returns to the contests", page.locator("#contests-box").count() == 1)
    open_contest("team")
    page.fill("[name=teamName]", "Demo Team")
    page.fill("[name=member1]", "CEL-0005")
    next_step()
    page.check("[name=method][value=Nagad]")
    page.fill("[name=sender]", "01800000000")
    page.fill("[name=trxId]", "NEWTRX0001")
    page.reload()   # as when the phone drops the page while the bKash app is open; the demo also signs out
    page.click("#tab-participant")
    sign_in("new@example.com") if page.locator("[name=email]").count() else None
    open_contest("team")
    check("what was typed survives leaving the page", page.input_value("[name=trxId]") == "NEWTRX0001" and page.is_checked("[name=method][value=Nagad]"))
    page.click("text=Back to details")
    check("and so do the details", page.input_value("[name=teamName]") == "Demo Team" and page.input_value("[name=member1]") == "CEL-0005")
    next_step()
    page.click("button[type=submit]")
    check("team is registered", page.locator("text=Team Demo Team").count() == 1)
    row = page.locator("[data-member=CEL-0005]")
    row.locator("text=Withdraw").click()
    row.locator("text=Press again to withdraw").click()
    check("an invite can be withdrawn", page.locator("[data-member=CEL-0005]").count() == 0)
    page.fill("[name=memberId]", "5")
    page.click("text=Send invite")
    page.fill("[name=memberId]", "6")
    page.click("text=Send invite")
    check("second teammate can be invited", page.locator("li", has_text="CEL-0006").count() == 1)
    contests()
    check("a registered contest moves to Your contests",
          page.locator("#contests-box h1").inner_text() == "Your contests" and page.locator("#contests-box h2").inner_text() == "Other contests"
          and page.locator(".cgrid").first.locator("[data-contest]").count() == 1 and page.locator(".ccard").first.get_attribute("data-contest") == "team")
    back()
    check("a pending payment needs nothing from them", page.locator(".todo").count() == 0 and page.locator(".choose").count() == 0 and page.locator(".dot").count() == 0)

    open_contest("cad")
    page.click("button[type=submit]")
    check("required contest question is enforced", "needed for this contest" in page.inner_text("#app"))
    back()

    page.click("text=Sign out")
    sign_in("arif.second@example.com")
    page.wait_for_selector(".pass")
    check("an invite shows on My pass, with a dot on Contests", "1 team invite" in page.inner_text(".todo") and page.locator("#menu button:has-text('Contests') .dot").count() == 1)
    contests()
    check("and on the Contests page", page.locator("[data-contest=team] .status.invited").count() == 1)
    back()
    page.click(".todo [data-todo=team]")
    page.wait_for_selector(".cols")
    page.click("text=Join team")
    check("invite can be accepted", page.locator("text=Team Demo Team").count() == 1)
    check("and the dot goes", page.locator(".dot").count() == 0)
    back()
    check("and so does the box", page.locator(".todo").count() == 0)

    page.click("#tab-organiser")
    check("unique headcount and money", headline() == ["3", "6", "৳700"])
    check("nine sections", page.locator("nav.tabs button").count() == 9)
    check("the admin panel has a band, and only Admin is filled in",
          page.inner_text("#tab-organiser") == "Admin" and "Admin panel" in page.inner_text("#orgband") and page.locator("#tab-organiser[aria-current=page]").count() == 1 and page.locator("#tab-participant[aria-current]").count() == 0)
    check("the ID button shows the signed-in person's ID", page.locator("#tab-participant .idtext").inner_text().startswith("CEL-") and page.locator("#tab-participant .av").count() == 1)
    tab("Notices")
    check("the preview starts with a placeholder", "Your heading shows here" in page.inner_text(".compose .preview"))
    page.fill("[name=heading]", "Registration closes tonight")
    page.fill("[name=body]", "Last chance. Start at https://example.com/start\nOr use [the form](https://example.com/form)")
    page.check("[name=important]")
    check("the preview follows what is typed, in yellow, with links", "Registration closes tonight" in page.inner_text(".compose .preview .notice h2") and page.locator(".compose .preview .notice.important").count() == 1
          and page.locator(".compose .preview .nbody a").count() == 2 and page.locator(".compose .preview .nbody a >> nth=1").inner_text() == "the form")
    check("the counters follow too", "27 of 80" in page.inner_text(".compose form") and "of 600 characters" in page.inner_text(".compose form"))
    page.click("button:has-text('Publish')")
    page.wait_for_selector(".noticerow >> text=Registration closes tonight")
    check("a published notice is listed with its Important mark and a short cut of its details", page.locator(".noticerow .status.important").count() == 1 and "Or use the form" in page.locator(".noticerow", has_text="Registration closes").inner_text())
    page.fill("[name=heading]", " ")
    page.fill("[name=body]", "Details but no heading")
    page.click("button:has-text('Publish')")
    check("a notice with no heading is refused", "Write a heading" in page.inner_text("[data-for=heading]"))
    page.click("#tab-participant")
    page.wait_for_selector("#banner button")
    check("an important notice is a yellow banner on every page, with Read more", "Registration closes tonight" in page.inner_text("#banner") and "Important" in page.inner_text("#banner") and "Read more" in page.inner_text("#banner"))
    check("the filled button is the pass, and the Organiser button is an outline", page.locator("#tab-participant[aria-current=page]").count() == 1 and page.locator("#tab-organiser[aria-current]").count() == 0 and page.locator("#orgband button").count() == 0)
    page.click("#menu >> text=Home")
    check("it is not repeated as the latest notice", "rulebooks" in page.inner_text("button.latest").lower() or "Rulebooks" in page.inner_text("button.latest"))
    page.click("#banner button")
    page.wait_for_selector("h1:has-text('Notices')")
    check("the Notices page shows it in yellow, newest first", page.locator(".notice.important").count() == 1 and "Registration closes" in page.locator(".notice").first.inner_text())
    links = page.locator(".notice.important .nbody a")
    check("its details have clickable links that open in a new tab", links.count() == 2 and links.nth(0).get_attribute("href") == "https://example.com/start"
          and links.nth(1).get_attribute("href") == "https://example.com/form" and links.nth(1).get_attribute("target") == "_blank" and "noopener" in links.nth(1).get_attribute("rel"))
    check("the older notice's link works too", page.locator(".notice:not(.important) .nbody a").count() == 1)
    page.click("#tab-organiser")
    tab("Notices")
    page.locator(".noticerow", has_text="Registration closes tonight").locator("button").click()
    page.locator(".noticerow", has_text="Registration closes tonight").locator("button").click()
    page.wait_for_selector("#banner button", state="detached")
    check("a removed notice is gone", page.locator(".noticerow", has_text="Registration closes tonight").count() == 0 and page.locator("#banner button").count() == 0)
    tab("Payments")
    pay_row("NEWTRX0001").locator("text=Reject").click()
    check("a checked payment stays in place with undo", pay_row("NEWTRX0001").locator("text=Undo").count() == 1)
    tab("Home")
    check("rejected payment leaves the count", headline() == ["3", "4", "৳700"])
    tab("Lists and settings")
    check("lists and settings starts as cards", page.locator(".menu-card").count() == 3 and page.locator("#export-contest").count() == 0)
    boxes = [page.locator(".menu-card").nth(i).bounding_box() for i in range(3)]
    gaps = [round(page.locator(".menu-card").nth(i).bounding_box()["y"] + page.locator(".menu-card").nth(i).bounding_box()["height"]
                  - (lambda b: b["y"] + b["height"])(page.locator(".menu-card").nth(i).locator("button").bounding_box())) for i in range(3)]
    check("the cards are the same height, with each button at the bottom", len({round(b["height"]) for b in boxes}) == 1 and len(set(gaps)) == 1)
    check("the card says there is no backup yet", "No backup yet" in page.inner_text("[data-menu=backup]"))
    tab("Home")
    with page.expect_download() as download:
        page.click("button.todo:has-text('No backup yet')")
    backup = json.loads(Path(download.value.path()).read_text(encoding="utf-8"))
    check("backup downloads from Home", backup["format"] == "celenica-demo-backup" and len(backup["users"]) > 1)
    check("the file name carries the date", re.fullmatch(r"celencia-backup-\d{4}-\d\d-\d\d-\d{4}\.json", download.value.suggested_filename))
    page.wait_for_selector("text=Last backup today")
    check("the reminder turns into a note", page.locator("button.todo:has-text('backup')").count() == 0)
    tab("Lists and settings")
    check("the card shows the last backup", "Last backup today" in page.inner_text("[data-menu=backup]"))
    with page.expect_download():
        page.click("text=Download full backup")
    page.click("[data-menu=lists] button")
    with page.expect_download() as download:
        page.click("text=Download participants")
    check("CSV downloads", "CEL-0007" in Path(download.value.path()).read_text(encoding="utf-8-sig"))
    page.select_option("#export-contest", "team")
    page.check(".ticks input[value=phone]")
    with page.expect_download() as download:
        page.click("text=Download list")
    lines = Path(download.value.path()).read_text(encoding="utf-8-sig").splitlines()
    check("list has the chosen columns", '"Phone"' in lines[0] and '"Email"' not in lines[0] and len(lines) > 1)
    page.reload()
    check("reload stays on the same section", page.locator("#export-contest").count() == 1)
    page.click("text=Back to Lists and settings")
    page.wait_for_selector(".menu-card")
    check("back returns to the cards", page.locator("#export-contest").count() == 0)
    page.click("#tab-organiser")
    check("data survives a reload", headline() == ["3", "4", "৳700"])

    page.set_viewport_size({"width": 390, "height": 800})
    page.click("text=View the site")   # on a phone the panel's own row replaces the header
    page.click("#tab-participant")
    page.click("text=CEL-0002")
    check("no sideways scroll on a phone", page.evaluate("document.documentElement.scrollWidth <= innerWidth"))

    # Participant changes an answer
    open_contest("solo")
    page.click("text=Edit answers")
    page.select_option("[name=info_year]", "3rd")
    page.click("text=Save answers")
    check("answer can be edited", "Year of study: 3rd" in page.inner_text("#app"))
    page.go_back()
    page.wait_for_selector("#contests-box")

    # Organiser fixes a confirmed team, then a profile
    page.set_viewport_size({"width": 1200, "height": 850})
    page.click("#tab-organiser")
    tab("Payments")
    page.click("button.chip:has-text('Confirmed')")
    pay_row("DEMO0000T1").locator("text=Manage").click()
    page.fill("[name=teamName]", "Renamed Team")
    page.click("text=Save changes")
    check("organiser can rename a team", "Team Renamed Team" in page.inner_text("#app"))
    member = page.locator("[data-member=CEL-0003]")
    member.locator("button", has_text="Remove").click()
    check("removing asks first", member.count() == 1)
    member.locator("button", has_text="Press again").click()
    check("member is removed", page.locator("[data-member=CEL-0003]").count() == 0)
    page.fill("[name=memberId]", "3")
    page.click("text=Add member")
    check("member is added back", page.locator("[data-member=CEL-0003]").count() == 1)
    page.go_back()
    page.wait_for_selector(".organiser")
    check("back returns to the confirmed payments", pay_row("DEMO0000T1").count() == 1)

    page.click("[name=find]")
    page.keyboard.type("01700000002")
    check("search finds a person by phone", page.locator("[data-person]").count() == 1)
    check("typing keeps the cursor in the box", page.evaluate("document.activeElement.name") == "find")
    page.locator("[data-person=CEL-0002]").click()
    page.fill("[name=studentId]", "DU-9999")
    page.click("text=Save changes")
    check("organiser can fix a student ID", page.input_value("[name=studentId]") == "DU9999")
    page.click("text=Back to organiser page")
    page.wait_for_selector(".organiser")
    page.fill("[name=find]", "demo0000b1")
    check("search finds a payment by TrxID", pay_row("DEMO0000B1").count() == 1)
    page.fill("[name=find]", "nothing like this")
    check("an empty search says so", "Nothing matches" in page.inner_text("#app"))

    # Contests: close and reopen
    page.fill("[name=find]", "")
    tab("Contests")
    quiz = page.locator("[data-card=quiz]")
    quiz.locator("button", has_text="Close").click()
    check("closing asks first", quiz.locator(".status", has_text="Open").count() == 1 and quiz.locator(".status", has_text="Closed").count() == 0)
    quiz.locator("button", has_text="Press again").click()
    check("a contest can be closed", quiz.locator(".status", has_text="Closed").count() == 1)
    page.click("#tab-participant")
    open_contest("quiz")
    check("participants see it is closed", "not open for registration" in page.inner_text("#app"))
    back()
    page.click("#tab-organiser")
    tab("Contests")
    quiz.locator("text=Reopen").click()
    check("and reopened", quiz.locator(".status", has_text="Open").count() == 1 and quiz.locator(".status", has_text="Closed").count() == 0)
    with page.expect_download() as download:
        page.locator("[data-card=team] >> text=Download list").click()
    check("a contest card downloads its list", "Arif Hasan" in Path(download.value.path()).read_text(encoding="utf-8-sig"))

    # Ambassador and club codes
    tab("Ambassadors and clubs")
    check("sample has one of each", page.locator(".code-row").count() == 2)
    page.click("button.chip:has-text('Clubs')")
    check("clubs can be shown alone", page.locator(".code-row").count() == 1)
    page.click("text=Add a code")
    page.click(".add-code button.chip:has-text('Club')")
    page.fill("[name=memberId]", "2")
    page.click("text=Save code")
    check("a club code asks for the club", "Enter the club" in page.inner_text(".add-code"))
    page.fill("[name=club]", "ACI, KUET")
    page.fill("[name=code]", "aci kuet")
    page.click("text=Save code")
    added = page.locator("[data-code=ACIKUET]")
    check("a club code is added with no limit", "used, no limit" in added.inner_text() and "ACI, KUET" in added.inner_text())
    demo = page.locator("[data-code=CLUB-DEMO]")
    demo.locator("text=Show list").click()
    check("the list shows who used it", "Mitu Das" in demo.inner_text() and "Used the code" in demo.inner_text())
    with page.expect_download() as download:
        demo.locator("text=Download this list").click()
    text = Path(download.value.path()).read_text(encoding="utf-8-sig")
    check("one code's list has only its lines", '"CLUB-DEMO"' in text and '"DEMO50"' not in text)

    # Many payments: a page at a time
    page.evaluate("""() => {
      const s = JSON.parse(localStorage.getItem('celenica2-demo'));
      const base = s.regs[0];
      for (let i = 0; i < 45; i++) s.regs.push(Object.assign({}, base, { id: 1000 + i, refCode: '', hasToken: false,
        payment: Object.assign({}, base.payment, { status: 'pending', trxId: 'BULK' + String(1000 + i) }) }));
      localStorage.setItem('celenica2-demo', JSON.stringify(s));
    }""")
    page.reload()
    page.click("#tab-organiser")
    before = page.locator("nav.tabs button", has_text="Payments").inner_text()
    tab("Payments")
    check("20 payments on a page", page.locator(".pay-row").count() == 20 and "Page 1 of 3" in page.inner_text(".pager"))
    page.click(".pager >> text=Next")
    check("next page", "Page 2 of 3" in page.inner_text(".pager"))
    first = page.locator(".pay-row").first.get_attribute("data-trx")
    page.locator(".pay-row").first.locator("text=Confirm").click()
    check("confirming does not shift the rows", page.locator(".pay-row").first.get_attribute("data-trx") == first)
    after = page.locator("nav.tabs button", has_text="Payments").inner_text()
    check("the waiting count drops by one", int(before.split("(")[1][:-1]) - 1 == int(after.split("(")[1][:-1]))

    page.set_viewport_size({"width": 390, "height": 800})
    for name in ["Home", "Payments", "People", "Contests", "Ambassadors and clubs", "Lists and settings"]:
        tab(name)
        check("no sideways scroll on a phone: " + name, no_sideways_scroll())
    tab("Ambassadors and clubs")
    page.locator("[data-code=CLUB-DEMO] >> text=Edit").click()
    page.locator("[data-code=CLUB-DEMO] >> text=Show list").click() if page.locator("[data-code=CLUB-DEMO] >> text=Show list").count() else None
    check("an open code fits a phone", no_sideways_scroll())
    check("no script errors", not errors)

    # Event day receiving: split, QR on the pass, the volunteer's page.
    shot = lambda name: os.environ.get("SHOTS") and page.screenshot(path=f"/tmp/shot-{name}.png")
    page.set_viewport_size({"width": 1200, "height": 850})
    page.click("#tab-organiser")
    tab("Receiving")
    check("the Receiving tab counts nobody collected yet", headline()[0] == "0" and int(headline()[1]) > 0)
    due = int(headline()[1])
    page.click(".chip:has-text('Station split')")
    page.click("text=Propose a split")
    check("a split is proposed", page.locator(".station .part").count() > 0)
    first = page.locator(".station .part select").first
    first.select_option("7")
    check("a university can be moved to another station", page.locator(".station").nth(6).locator(".part").count() >= 1)
    shot("split")
    page.click(".chip:has-text('Live count')")
    page.click("[aria-label='Show the QR on passes']")
    check("the setting says it is on", "On. Every confirmed" in page.inner_text(".receiving-tab"))
    shot("live")
    page.click("#tab-participant")
    sign_in("arif@example.com") if page.locator(".pass").count() == 0 else None
    page.wait_for_selector(".pass .kit svg")
    arif = page.inner_text(".pass .code")
    check("a confirmed participant sees a QR and a station", "Collect your kit at station" in page.inner_text(".pass .kitline"))
    read = page.evaluate("""() => new Promise(done => {
        const svg = document.querySelector('.pass .kit svg').cloneNode(true);
        svg.setAttribute('width', 400); svg.setAttribute('height', 400);
        const img = new Image();
        img.onload = () => { const c = document.createElement('canvas'); c.width = c.height = 400; const x = c.getContext('2d');
          x.fillStyle = '#fff'; x.fillRect(0, 0, 400, 400); x.drawImage(img, 0, 0, 400, 400);
          const d = x.getImageData(0, 0, 400, 400); const found = jsQR(d.data, 400, 400); done(found && found.data); };
        img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(svg));
    })""")
    check("the QR reads back as the CEL ID", read == arif)
    shot("pass")

    page.set_viewport_size({"width": 360, "height": 640})
    page.click("#tab-organiser")
    tab("Receiving")
    page.click("text=Open the scan screen")
    page.wait_for_selector(".receive")
    fits = lambda: page.evaluate("() => { const p = document.querySelector('.rpane'); return p.scrollHeight <= p.clientHeight && document.documentElement.scrollHeight <= innerHeight && document.documentElement.scrollWidth <= innerWidth; }")
    check("the scan screen has no header or footer and fits a small phone", not page.locator(".top").is_visible() and not page.locator("#site-foot").is_visible() and fits())
    shot("scan")
    page.select_option(".rbar select", "1")
    left = lambda: int(page.inner_text(".rbar .counter b"))
    page.select_option(".rbar select", "0")
    check("the help desk counts everything left", left() == due)
    page.fill("[name=find]", arif)
    page.click("button.match")
    check("finding a person shows OK, the size and no scrolling", "OK to collect" in page.inner_text(".st") and page.locator(".size b").inner_text() in ["S", "M", "L", "XL", "XXL"] and fits())
    shot("ok")
    page.click("text=Given")
    check("Given marks it and the counter drops", "Marked as given" in page.inner_text(".st") and left() == due - 1 and fits())
    shot("given")
    page.click("text=Next person")
    page.fill("[name=find]", arif)
    page.click("button.match")
    check("a second try says it was already received", "Already received" in page.inner_text(".st") and page.locator("text=Given").count() == 0 and fits())
    shot("again")
    page.click("text=Next person")
    page.fill("[name=find]", "zzzz")
    check("a search with no match says so", "Nobody matches" in page.inner_text(".rpane"))
    page.fill("[name=find]", "")
    check("and nothing on the scan screen needs scrolling afterwards", fits())
    page.click(".rbar >> text=Exit")
    page.wait_for_selector(".receiving-tab")
    check("Exit goes back to the Receiving tab", headline()[0] == "1" and page.locator("#orgband .short").is_visible())
    check("the Receiving tab has no sideways scroll on a phone", no_sideways_scroll())
    page.wait_for_timeout(200)
    row = page.evaluate("""() => { const nav = document.querySelector('nav.tabs'), n = nav.getBoundingClientRect(),
        tops = [...nav.children].map(b => b.offsetTop), on = nav.querySelector('[aria-current]').getBoundingClientRect();
        return { lines: new Set(tops).size, shown: on.left >= n.left - 1 && on.right <= n.right + 1,
          more: document.querySelector('.tabwrap').className, slides: nav.scrollWidth > nav.clientWidth }; }""")
    check("on a phone the sections are one row that slides", row["lines"] == 1 and row["slides"])
    check("the open section is in view, with a fade where there is more", row["shown"] and "more-left" in row["more"] and "more-right" in row["more"])
    page.evaluate("() => { document.querySelector('nav.tabs').scrollLeft = 9999; }")
    page.wait_for_timeout(100)
    check("at the end of the row the right fade goes", "more-right" not in page.locator(".tabwrap").get_attribute("class"))
    apart = lambda: page.evaluate("() => { const [a, b] = [...document.querySelectorAll('.setting button')].map(x => x.getBoundingClientRect()); return b.top - a.bottom; }")
    check("the two setting buttons do not touch on a phone", apart() > 12)
    page.set_viewport_size({"width": 1200, "height": 850})
    check("or on a computer, where the sections are still one plain row", apart() > 12 and page.evaluate("() => { const n = document.querySelector('nav.tabs'); return n.scrollWidth <= n.clientWidth; }"))
    page.set_viewport_size({"width": 360, "height": 640})
    shot("live-phone")
    page.set_viewport_size({"width": 1200, "height": 850})
    page.reload()   # signs the demo out again

    # One broken part must not blank the page.
    page.set_viewport_size({"width": 1200, "height": 850})
    page.click("#tab-participant")
    sign_in("arif@example.com")   # the reload above signed the demo out
    page.evaluate("() => { Celenica.views.profilePanel = () => { throw new Error('test break'); }; }")
    page.click("#tab-organiser")
    page.click("#tab-participant")
    check("pass still shows when another part breaks", page.locator(".pass").count() == 1)
    check("broken part says so", page.locator(".broken").count() > 0)

    # A rejected payment, in fresh demo data, and the shape of My pass on a computer and a phone.
    errors_before = len(errors)
    page = browser.new_context(viewport={"width": 1200, "height": 850}).new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(URL)
    sign_in("lead@example.com")
    page.fill("[name=name]", "Lead Person")
    page.fill("[name=phone]", "01855000001")
    page.fill("[name=university]", "buet")
    page.click(".choices button:has-text('Bangladesh University of Engineering')")
    page.fill("[name=studentId]", "2155501")
    page.select_option("[name=tshirt]", "M")
    page.click("text=Get my Celencia ID")
    page.wait_for_selector(".pass")
    box = lambda sel: page.locator(sel).bounding_box()

    def shape(name):
        shot(name)
        p, d = box(".pass"), box(".passlower .details")
        ok = no_sideways_scroll() and abs(p["width"] - d["width"]) < 2 and p["y"] < d["y"]
        if page.locator(".passpage > .todo").count():   # alerts sit above the pass
            ok = ok and box(".passpage > .todo")["y"] < p["y"]
        if page.locator(".passpage > .choose").count():   # the nudge sits below it
            ok = ok and box(".passpage > .choose")["y"] > p["y"]
        return ok

    check("on a computer the pass is as wide as what is under it, above the nudge", shape("new-wide"))
    check("with no QR yet the ID sits to the right of the name", box(".pass .code")["x"] > box(".pass .who")["x"] + box(".pass .who")["width"] - 1)
    for w in (900, 761):
        page.set_viewport_size({"width": w, "height": 800})
        check(f"and at {w} wide", shape(f"new-{w}"))
    page.set_viewport_size({"width": 360, "height": 740})
    check("on a phone the pass still comes before the nudge", shape("new-phone"))
    page.set_viewport_size({"width": 1200, "height": 850})

    open_contest("team")
    page.fill("[name=teamName]", "Late Payers")
    page.fill("[name=member1]", "CEL-0006")
    next_step()
    page.check("[name=method][value=bKash]")
    page.fill("[name=sender]", "01855000001")
    page.fill("[name=trxId]", "REJECTME01")
    page.click("button[type=submit]")
    page.wait_for_selector("text=Team Late Payers")
    page.click("#tab-organiser")
    tab("Payments")
    pay_row("REJECTME01").locator("button:text-is('Reject')").click()
    page.click("#tab-participant")
    page.wait_for_selector(".pass")
    check("the leader is told about a rejected payment", "1 payment rejected" in page.inner_text(".todo") and page.locator("#menu .dot").count() == 1
          and "needs your attention" in page.get_attribute("#menu button:has-text('Contests')", "aria-label"))
    shot("rejected-wide")
    page.set_viewport_size({"width": 360, "height": 740})
    page.evaluate("Celenica.ui.toast('A message long enough to need two whole lines on a phone screen')")
    clear = page.evaluate("() => { const t = document.getElementById('toast').getBoundingClientRect(), n = document.getElementById('tabs').getBoundingClientRect(); return t.bottom <= n.top; }")
    check("pop-up messages sit above the phone's tabs", clear)
    check("My pass is one of the phone's tabs", page.locator("#tabs button[aria-current=page]").inner_text() == "My pass" and page.locator("#menu >> text=My pass").count() == 0)
    check("the dot is on the phone's tab too", page.locator("#tabs .dot").is_visible() and no_sideways_scroll())
    shot("rejected-phone")
    page.click(".todo [data-todo=team]")
    page.wait_for_selector("text=Send payment details again")
    check("tapping it opens the contest, where it can be sent again", "Team Challenge" in page.inner_text("h1.title"))
    page.click("#tab-participant")
    page.wait_for_selector(".pass")
    page.click("text=Sign out")
    sign_in("arif.second@example.com")
    page.wait_for_selector(".pass")
    check("a teammate with an unanswered invite is told about the invite", "1 team invite" in page.inner_text(".todo"))
    page.click(".todo [data-todo=team]")
    page.click("text=Join team")
    page.click("#tab-participant")
    page.wait_for_selector(".pass")
    check("but not about the leader's rejected payment", page.locator(".todo").count() == 0 and page.locator(".dot").count() == 0 and page.locator(".choose").count() == 0)
    check("no script errors on these screens", len(errors) == errors_before)
    browser.close()
