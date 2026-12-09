"""Run separately from unittest; verifies navigation during scroll and orientation changes."""
import functools
import http.server
import pathlib
import threading
from playwright.sync_api import sync_playwright

root = pathlib.Path(__file__).resolve().parents[1]
server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(root)))
threading.Thread(target=server.serve_forever, daemon=True).start()
url = f"http://127.0.0.1:{server.server_port}/"
try:
    with sync_playwright() as p:
        for engine in (p.webkit, p.chromium):
            browser = engine.launch()
            page = browser.new_page(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True, service_workers="block")
            page.goto(url, wait_until="domcontentloaded")
            page.locator("#nav-more").wait_for()
            page.evaluate("document.body.style.minHeight='3000px'")
            for w, h in [(390, 844), (844, 390), (320, 568)]:
                page.set_viewport_size({"width": w, "height": h})
                for y in (0, 1000, 2000, 0):
                    page.evaluate("(y)=>window.scrollTo(0,y)", y)
                    page.wait_for_timeout(100)
                    box = page.locator("#nav").bounding_box()
                    assert box and abs(box["y"]+box["height"]-h)<3, (engine.name,w,h,y,box)
                page.locator("#nav-more").click()
                assert page.locator("#nav-more").get_attribute("aria-expanded")=="true"
                page.keyboard.press("Escape")
                assert page.locator("#nav-more").get_attribute("aria-expanded")=="false"
            browser.close()
finally:
    server.shutdown()
