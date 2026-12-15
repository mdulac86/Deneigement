"""Contrôle manuel (hors unittest) : les chiffres de neige et de pluie affichés par chaque section de l'app
viennent de la même série horaire. Sert le dépôt sur localhost, bloque tout le reste, et imprime les totaux
du jour de tempête pour data/weather.json.

Si data/weather.json vient d'un ancien robot (sans hourly_precip), la série est recalculée ici, sans réseau,
avec les fonctions de scripts/plan.py sur les modèles enregistrés; data/ n'est jamais modifié (la page reçoit
la copie recalculée par interception de la requête).

Usage : python3 tests/check_totals_browser.py [AAAA-MM-JJ de la tempête] [instant simulé ISO, ex. 2026-12-15T12:40:00Z]
"""
import datetime as dt
import functools
import http.server
import json
import pathlib
import re
import sys
import threading
from zoneinfo import ZoneInfo

from playwright.sync_api import sync_playwright

root = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root / 'scripts'))
import plan as pl  # noqa: E402

TZ = ZoneInfo('America/Toronto')
data = json.loads((root / 'data' / 'weather.json').read_text(encoding='utf-8'))
if not data.get('hourly_precip'):
    now = dt.datetime.fromisoformat(data['updated_at']).astimezone(TZ)
    ok = [m for m in data['models'] if m['status'] == 'ok']
    cfg = pl.load_config()
    w = {m['id']: m['confiance']['poids'] for m in ok}
    wr = {m['id']: m['confiance_pluie']['poids'] for m in ok if m.get('confiance_pluie')}
    hours = pl.hourly_consensus(ok, TZ, w)
    fresh = pl.build_plan(hours, cfg, now)
    data['hourly_precip'] = pl.precip_series(pl.mask_series(hours, cfg, now), pl.hourly_rain(ok, TZ, wr))
    for old in data['plan']:
        for new in fresh:
            if new['debut'] == old['debut']:
                old['total_fenetre'] = new['total_fenetre']
    print('(série recalculée localement depuis les modèles enregistrés)')
storm = sys.argv[1] if len(sys.argv) > 1 else (data['plan'][0]['debut'][:10] if data.get('plan') else None)
fixed = sys.argv[2] if len(sys.argv) > 2 else data['updated_at']
plan = next((x for x in data['plan'] if x['debut'].startswith(storm)), None)

server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(root)))
server.RequestHandlerClass.log_message = lambda *a, **k: None
threading.Thread(target=server.serve_forever, daemon=True).start()
base = f'http://127.0.0.1:{server.server_port}/'
d0 = dt.date.fromisoformat(storm)
day_lbl = lambda d: re.compile(rf'\b{d.day}\b')


def route(r):
    u = r.request.url
    if not u.startswith(base):
        return r.abort()
    if u.split('?')[0].endswith('data/weather.json'):
        return r.fulfill(status=200, content_type='application/json', body=json.dumps(data))
    return r.continue_()


with sync_playwright() as p:
    b = p.chromium.launch()
    page = b.new_page(viewport={'width': 1100, 'height': 900}, service_workers='block')
    page.clock.set_fixed_time(fixed)
    page.route('**/*', route)
    page.goto(base, wait_until='domcontentloaded')
    page.locator('#q-plan .q-figs strong').first.wait_for(timeout=15000)
    page.wait_for_timeout(500)
    txt = lambda sel: [t.strip() for t in page.locator(sel).all_inner_texts()]
    print('Instant simulé :', fixed, '· tempête du', storm)
    print('Plan (carte Aperçu)    :', txt('#q-plan .q-figs > div:first-child')[0].replace('\n', ' | '))
    page.evaluate("document.querySelectorAll('[data-group]').forEach(g=>g.hidden=false)")
    print('Plan (détail)          :', [t for t in txt('#plan .plan-facts li') if t.startswith('Neige de l')])
    s72 = txt('.sum72 dl > div')
    print('Résumé 72 h            :', [t.replace('\n', ' | ') for t in s72 if 'Neige' in t or 'Pluie' in t][:2])
    boxes = {}
    for el in page.locator('#q-days .q-day').all():
        lab = el.locator('b').first.inner_text()
        qs = [q.strip() for q in el.locator('.q-qty').all_inner_texts()]
        boxes[lab] = qs
    print('Blocs jour/nuit (5 j)  :', boxes)
    print('Chantiers, pluie/jour  :', [' '.join(r.split('\n')[:1] + [c for c in r.split('\t') if 'mm' in c][:1]) for r in txt('#chantier-rows tr')][:4])
    rows = page.evaluate("hourlyPrecip().map(h=>({t:h.time,s:h.snow,r:h.rain}))")
    a, z = (dt.datetime.fromisoformat(x) for x in plan['total_fenetre']) if plan else (None, None)
    day = [r for r in rows if r['s'] is not None and a is not None and a <= dt.datetime.fromisoformat(r['t'].replace('Z', '+00:00')) < z]
    hourly = round(sum(r['s'] for r in day), 1)
    print('Heure par heure        : somme neige sur la fenêtre du plan =', hourly, 'cm')
    # Mêmes sections relues dans la série brute : chaque chiffre affiché doit être la somme de sa fenêtre.
    ref = page.evaluate("""([w0,w1,d])=>{const key=t=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Toronto'}).format(t),H=3600e3;
      const loc=(day,h)=>Date.parse(day+'T'+String(h).padStart(2,'0')+':00:00-05:00');
      const nx=new Date(Date.parse(d+'T12:00:00-05:00')+86400e3).toISOString().slice(0,10);
      const now=Math.floor(Date.now()/H)*H,r72=sumWin(now,now+72*H),box=sumWin(loc(d,6),loc(nx,6)),jour=sumWin(loc(d,6),loc(d,18)),nuit=sumWin(loc(d,18),loc(nx,6)),jr=sumWin(loc(d,0),loc(nx,0));
      return {plan:planCm(state.plan[0]),planLbl:planLbl(state.plan[0]),win:sumWin(Date.parse(w0),Date.parse(w1)).sn,
        s72:r72.sn,s72Lbl:winLbl(now,now+72*H),r72:r72.rn,jour:jour.sn,nuit:nuit.sn,box:box.sn,dayRain:jr.rn}}""", [*plan['total_fenetre'], storm])
    print('Série, mêmes fenêtres  :', {k: (round(v, 2) if isinstance(v, float) else v) for k, v in ref.items()})
    cm = lambda t: float(re.search(r'([\d,]+)\s*cm', t).group(1).replace(',', '.'))
    shown = {'carte plan': cm(txt('#q-plan .q-figs > div:first-child')[0]),
             'plan détail': cm([t for t in txt('#plan .plan-facts li') if t.startswith('Neige de l')][0]),
             '72 h': cm([t for t in s72 if 'Neige' in t][0]),
             'jour+nuit': sum(cm(q) for q in boxes[next(k for k in boxes if re.search(rf'\b{d0.day}\b', k))] if 'cm' in q)}
    print('Neige affichée (cm)    :', shown)
    assert abs(shown['carte plan'] - plan['total_cm']) < 0.051 and shown['carte plan'] == shown['plan détail']
    assert abs(ref['win'] - plan['total_cm']) < 0.051, 'plan.total_cm != somme de la série'
    assert abs(shown['72 h'] - ref['s72']) < 0.051 and abs(shown['jour+nuit'] - ref['box']) < 0.11
    assert abs(hourly - plan['total_cm']) < 0.051
    print('OK : plan = heure par heure = somme de la série; 72 h et jour+nuit = leurs fenêtres. Fenêtres différentes :',
          f"plan {ref['planLbl']} · 72 h {ref['s72Lbl']} · jour+nuit {d0.day} 6 h → 6 h")
    b.close()
