"""Screenshots der laufenden Seite (Playwright). Aufruf: python3 scripts/screenshots.py [base_url]"""
import sys, pathlib
from playwright.sync_api import sync_playwright
base = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8077"
out = pathlib.Path("/workspace/anime-finder-shots"); out.mkdir(exist_ok=True)
def search(page, q):
    page.fill("#q", q); page.press("#q", "Enter"); page.wait_for_timeout(1800)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    d = b.new_context(viewport={"width": 1280, "height": 900}, locale="de-DE")
    pg = d.new_page(); pg.goto(base); pg.wait_for_timeout(1200)
    pg.screenshot(path=out / "01-start-desktop.png")
    search(pg, "One Piece"); pg.screenshot(path=out / "02-suche-one-piece.png", full_page=True)
    search(pg, "Black Clover"); pg.screenshot(path=out / "03-suche-black-clover-pluto.png", full_page=True)
    search(pg, "Beyblade X")
    pg.click("text=Hier ansehen"); pg.wait_for_timeout(3500)
    pg.screenshot(path=out / "04-suche-beyblade-youtube-embed.png", full_page=True)
    search(pg, "Demon Slayer"); pg.screenshot(path=out / "05-suche-demon-slayer-kein-gratis.png", full_page=True)
    search(pg, "Spy x Family"); pg.screenshot(path=out / "06-suche-spy-x-family-kein-gratis.png", full_page=True)
    pg.click(".tab[data-view=browse]"); pg.wait_for_timeout(1500)
    pg.screenshot(path=out / "07-stoebern-desktop.png", full_page=True)
    pg.check("#bunsure"); pg.wait_for_timeout(800); pg.screenshot(path=out / "08-stoebern-mit-unsicheren.png", full_page=True)
    pg.select_option("#bprov", "pluto"); pg.wait_for_timeout(500); pg.screenshot(path=out / "09-stoebern-filter-pluto.png")
    pg.click(".tile >> nth=0"); pg.wait_for_timeout(800); pg.screenshot(path=out / "10-stoebern-detail-dialog.png")
    m = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True, locale="de-DE")
    mp = m.new_page(); mp.goto(base); mp.wait_for_timeout(1000)
    mp.screenshot(path=out / "11-mobil-start.png")
    search(mp, "One Piece"); mp.screenshot(path=out / "12-mobil-suche-one-piece.png", full_page=True)
    mp.click(".tab[data-view=browse]"); mp.wait_for_timeout(1500); mp.screenshot(path=out / "13-mobil-stoebern.png")
    b.close()
print("fertig", sorted(x.name for x in out.iterdir()))
