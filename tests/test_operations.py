import datetime as dt
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
from zoneinfo import ZoneInfo

spec = importlib.util.spec_from_file_location('operations', Path(__file__).parents[1] / 'scripts/operations.py')
o = importlib.util.module_from_spec(spec); spec.loader.exec_module(o)
TZ = ZoneInfo('America/Toronto')
NOW = dt.datetime(2026, 11, 30, 15, tzinfo=dt.timezone.utc)


def feed(*bodies):
    lines = [json.dumps({'time': 1764500000 + i, 'message': json.dumps(b)}) for i, b in enumerate(bodies)]
    lines.append(json.dumps({'time': 1764500100, 'message': 'pas du json'}))
    return lambda url: '\n'.join(lines)


class OperationsTests(unittest.TestCase):
    def test_confirm_refuse_and_cancel(self):
        log = o.merge({}, o.poll(feed(
            {'action': 'confirme', 'type': 'epandage', 'date': '2026-11-27', 'produit': 'Sel mélangé au calcium'},
            {'action': 'confirme', 'type': 'verglas', 'date': '2026-11-27'},
            {'action': 'confirme', 'type': 'sortie', 'date': '2026-11-28'},
            {'action': 'refuse', 'type': 'sortie', 'date': '2026-11-28'},
            {'action': 'confirme', 'type': 'piscine', 'date': '2026-11-28'},
            {'action': 'confirme', 'type': 'sortie', 'date': '28 nov'})), NOW)
        self.assertEqual(set(log['confirmes']), {'2026-11-27:epandage', '2026-11-27:verglas'})
        self.assertEqual(set(log['refuses']), {'2026-11-28:sortie'})
        self.assertEqual(log['confirmes']['2026-11-27:epandage']['produit'], 'Sel mélangé au calcium')
        o.merge(log, o.poll(feed({'action': 'annule', 'type': 'verglas', 'date': '2026-11-27'})), NOW)
        self.assertNotIn('2026-11-27:verglas', log['confirmes'])

    def test_flags_are_archived_by_local_day(self):
        w = {'epandage': [{'type': 'verglas', 'depart': '2026-11-27T05:30:00-05:00', 'produit': 'Sel', 'probabilite': 78}],
             'plan': [{'statut': 'sous_seuil', 'depart': '2026-11-28T04:00:00-05:00'},
                      {'statut': 'sortie', 'depart': '2026-12-01T03:30:00+00:00', 'fourchette_cm': [3, 6]}]}
        log = o.archive({}, w, TZ)
        self.assertEqual(set(log['prevus']), {'2026-11-27:epandage', '2026-11-30:sortie'})  # 3 h 30 UTC = 22 h 30 la veille
        self.assertTrue(log['prevus']['2026-11-27:epandage']['verglas'])

    def test_run_survives_mailbox_failure_and_prunes(self):
        def broken(url):
            raise OSError('hors ligne')
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / 'operations.json'
            p.write_text(json.dumps({'confirmes': {'2024-01-01:sortie': {'date': '2024-01-01', 'type': 'sortie'},
                                                   '2026-11-27:verglas': {'date': '2026-11-27', 'type': 'verglas'}}}))
            log = o.run(p, {}, NOW, TZ, broken)
            self.assertEqual(set(log['confirmes']), {'2026-11-27:verglas'})
            self.assertTrue(json.loads(p.read_text())['mis_a_jour'])


if __name__ == '__main__':
    unittest.main()
