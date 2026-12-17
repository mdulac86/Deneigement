"""Journal des opérations : ce qui a vraiment été fait (épandage, sortie de déneigement) et le verglas observé.

- Le robot archive chaque passage les sorties et épandages qu'il annonce (« prévus »), pour qu'on puisse
  les confirmer après coup même quand ils ne sont plus dans les prévisions.
- Les confirmations de l’app sont transmises via GitHub par le compte propriétaire et appliquées
  par scripts/journal_github.py. Les anciens messages ntfy ne sont plus utilisés en production.
- Mon hiver compte les épandages confirmés, et ajoute les jours de verglas confirmés à ceux que la
  station laisse deviner (pluie + gel), car la station ne mesure pas la pluie verglaçante.
Fonctions pures, testées dans tests/test_operations.py.
"""
import datetime as dt
import json
import re
import urllib.request

TOPIC = 'https://ntfy.sh/dulac-deneigement-operations-6ba217'
TYPES = {'epandage', 'sortie', 'verglas'}
ACTIONS = {'confirme', 'refuse', 'annule'}
DATE = re.compile(r'^\d{4}-\d{2}-\d{2}$')
KEEP_DAYS = 400


def poll(get=None):
    """Messages des 13 dernières heures, dans l'ordre d'arrivée."""
    if get is None:
        def get(url):
            with urllib.request.urlopen(url, timeout=30) as r:
                return r.read().decode()
    out = []
    for line in get(TOPIC + '/json?poll=1&since=13h').splitlines():
        try:
            m = json.loads(line)
            body = json.loads(m.get('message', ''))
        except ValueError:
            continue
        if isinstance(body, dict):
            body['_recu'] = m.get('time')
            out.append(body)
    return out


def valid(m):
    return (m.get('action') in ACTIONS and m.get('type') in TYPES and isinstance(m.get('date'), str)
            and bool(DATE.match(m['date'])))


def merge(log, msgs, now):
    """Applique les confirmations reçues. Clé : « date:type » (une opération de chaque type par jour)."""
    conf, ref = log.setdefault('confirmes', {}), log.setdefault('refuses', {})
    for m in sorted((m for m in msgs if valid(m)), key=lambda m: m.get('_recu') or 0):
        key = f"{m['date']}:{m['type']}"
        if m['action'] == 'confirme':
            ref.pop(key, None)
            conf[key] = {'date': m['date'], 'type': m['type'], 'produit': str(m.get('produit') or '')[:40] or None,
                         'note': str(m.get('note') or '')[:80] or None,
                         'le': dt.datetime.fromtimestamp(m['_recu'], dt.timezone.utc).isoformat() if m.get('_recu') else now.isoformat()}
        elif m['action'] == 'refuse':
            conf.pop(key, None)
            ref[key] = {'date': m['date'], 'type': m['type']}
        else:
            conf.pop(key, None)
            ref.pop(key, None)
    return log


def archive(log, weather, tz):
    """Garde les sorties et épandages annoncés (dernière version de chaque jour) pour les confirmer plus tard."""
    prev = log.setdefault('prevus', {})
    for it in weather.get('epandage') or []:
        d = dt.datetime.fromisoformat(it['depart']).astimezone(tz)
        prev[f'{d.date()}:epandage'] = {'date': str(d.date()), 'type': 'epandage', 'heure': it['depart'], 'produit': it.get('produit'),
                                        'raison': it.get('raison'), 'probabilite': it.get('probabilite'), 'verglas': it.get('type') == 'verglas'}
    for p in weather.get('plan') or []:
        if p.get('statut') not in ('sortie', 'possible') or not p.get('depart'):
            continue
        d = dt.datetime.fromisoformat(p['depart']).astimezone(tz)
        prev[f'{d.date()}:sortie'] = {'date': str(d.date()), 'type': 'sortie', 'heure': p['depart'], 'statut': p['statut'],
                                      'cm': p.get('fourchette_cm'), 'probabilite': p.get('probabilite')}
    return log


def prune(log, today):
    cut = str(today - dt.timedelta(days=KEEP_DAYS))
    for part in ('prevus', 'confirmes', 'refuses'):
        log[part] = {k: v for k, v in (log.get(part) or {}).items() if v['date'] >= cut}
    for part in ('recus', 'actions_github'):
        if part in log:
            log[part] = {k: v for k, v in (log.get(part) or {}).items() if v['date'] >= cut}
    return log


def run(path, weather, now, tz, get=None):
    try:
        log = json.loads(path.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        log = {}
    # Ancien transport (injecté seulement dans les tests ou lors d'un import explicite).
    if get is not None:
        try:
            merge(log, poll(get), now)
        except Exception as e:
            print('opérations (ntfy) :', e)
    archive(log, weather, tz)
    prune(log, now.astimezone(tz).date())
    log['mis_a_jour'] = now.isoformat()
    path.write_text(json.dumps(log, ensure_ascii=False, indent=1, sort_keys=True), encoding='utf-8')
    return log
