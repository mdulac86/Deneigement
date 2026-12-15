import datetime as dt
import importlib.util
from pathlib import Path
import unittest
from zoneinfo import ZoneInfo

spec = importlib.util.spec_from_file_location('plan', Path(__file__).parents[1] / 'scripts/plan.py')
p = importlib.util.module_from_spec(spec); spec.loader.exec_module(p)
TZ = ZoneInfo('America/Toronto')


def series(start, rates, spread=0.0, n=3):
    """rates : cm/h à partir de start (datetime local)."""
    return [{'time': start + dt.timedelta(hours=i), 'snow_cm': r, 'lo': max(0, r - spread), 'hi': r + spread, 'n': n}
            for i, r in enumerate(rates)]


def at(day, h, m=0):
    return dt.datetime(2026, 11, day, h, m, tzinfo=TZ)


class PlanTests(unittest.TestCase):
    def setUp(self):
        self.cfg = p.load_config()
        self.cfg['seuil_cm'] = 5  # les tests de logique gardent 5 cm; le seuil réel (2 cm) est testé à part
        self.now = at(10, 12)  # mardi midi

    def plan(self, hours):
        return p.build_plan(hours, self.cfg, self.now)

    def test_real_threshold_is_2cm_like_the_school_log(self):
        # 29 nov. 2025 : 2,6 cm prévus la nuit -> l'équipe est sortie à 3 h. Avec le vrai réglage (2 cm), sortie.
        cfg = p.load_config()
        self.assertEqual(cfg['seuil_cm'], 2)
        q = p.build_plan(series(at(10, 22), [0.5, 0.6, 0.6, 0.5, 0.4]), cfg, self.now)[0]
        self.assertEqual(q['statut'], 'sortie')
        self.assertEqual(q['echeance'], at(11, 7, 45).isoformat())
        q = p.build_plan(series(at(10, 22), [0.3, 0.3, 0.3]), cfg, self.now)
        self.assertTrue(not q or q[0]['statut'] == 'sous_seuil')

    def test_duration_rule(self):
        self.assertEqual(p.duration_h(6, self.cfg), 4)
        self.assertEqual(p.duration_h(10, self.cfg), 4)
        self.assertEqual(p.duration_h(15, self.cfg), 5.5)
        self.assertEqual(p.duration_h(20, self.cfg), 5.5)
        self.assertEqual(p.duration_h(25, self.cfg), 7)

    def test_early_storm_leaves_for_745(self):
        # Mercredi : 2 cm/h de 22 h à 1 h -> 6 cm, 4 h de tournée pour 7 h 45 -> départ 3 h 30.
        q = self.plan(series(at(10, 22), [2, 2, 2]))[0]
        self.assertEqual(q['statut'], 'sortie')
        self.assertEqual(q['mode'], 'matin')
        self.assertEqual(q['echeance'], at(11, 7, 45).isoformat())
        self.assertEqual(q['depart'], at(11, 3, 30).isoformat())
        self.assertIsNone(q['final'])

    def test_late_threshold_goes_at_five(self):
        # 5 cm atteints vers 4 h 30 -> départ 5 h, tournée finie 9 h (retard noté).
        q = self.plan(series(at(11, 0), [0.5, 0.5, 1, 1, 2, 2, 1]))[0]
        self.assertEqual(q['depart'], at(11, 5).isoformat())
        self.assertTrue(any('après l’échéance' in n for n in q['notes']))

    def test_final_after_breakfast_or_nine(self):
        # 5 cm à 1 h, puis 0,4 cm/h jusqu'à 7 h -> départ 3 h 30, final 9 h.
        q = self.plan(series(at(10, 23), [2.5, 2.5] + [0.4] * 6))[0]
        self.assertEqual(q['depart'], at(11, 3, 30).isoformat())
        self.assertEqual(q['final']['heure'], at(11, 9).isoformat())
        self.assertEqual(q['final']['type'], 'nettoyage_final')
        # Fin à 8 h -> on attend 9 h.
        q = self.plan(series(at(10, 23), [2.5, 2.5] + [0.4] * 7))[0]
        self.assertEqual(q['final']['heure'], at(11, 9).isoformat())
        # Fin à 10 h -> nettoyage à la fin.
        q = self.plan(series(at(10, 23), [2.5, 2.5] + [0.4] * 9))[0]
        self.assertEqual(q['final']['heure'], at(11, 10).isoformat())
        # Beaucoup de neige après le départ -> 2e tournée.
        q = self.plan(series(at(10, 23), [2.5, 2.5] + [1.5] * 6))[0]
        self.assertEqual(q['final']['type'], 'deuxieme_tournee')

    def test_crew_still_out_pushes_final(self):
        # 1 cm/h de 23 h à 7 h : 5 cm à 4 h, tournée jusqu'à 8 h -> final 9 h.
        q = self.plan(series(at(10, 23), [1] * 8))[0]
        self.assertEqual(q['depart'], at(11, 4).isoformat())
        self.assertEqual(q['final']['heure'], at(11, 9).isoformat())

    def test_big_storm_leaves_earlier(self):
        # 15 cm -> 5,5 h -> départ 2 h pour 7 h 45.
        q = self.plan(series(at(10, 21), [1.5] * 10))[0]
        self.assertEqual(q['duree_h'], 5.5)
        self.assertEqual(q['depart'], at(11, 2).isoformat())

    def test_weekend_deadline_and_note(self):
        # Samedi 14 nov. : 2 cm/h de 0 h à 4 h -> échéance 7 h 45, 4 h -> départ 3 h 30.
        q = self.plan(series(at(14, 0), [2] * 4))[0]
        self.assertTrue(q['fin_de_semaine'])
        self.assertEqual(q['echeance'], at(14, 7, 45).isoformat())
        self.assertEqual(q['depart'], at(14, 3, 30).isoformat())
        self.assertTrue(any('acte de présence' in n for n in q['notes']))

    def test_light_daytime_snow_waits_for_next_morning(self):
        # 1 cm/h de 13 h à 21 h : 5 cm vers 18 h, 3,5 cm à 16 h 30 -> lendemain matin, propre pour 7 h 45.
        q = self.plan(series(at(10, 13), [1] * 8))[0]
        self.assertEqual(q['mode'], 'matin')
        self.assertEqual(q['echeance'], at(11, 7, 45).isoformat())
        self.assertEqual(q['depart'], at(11, 3, 30).isoformat())

    def test_heavy_daytime_snow_evening_run_then_morning(self):
        # 2 cm/h de 8 h à 16 h : 16 cm -> passage rapide à 16 h 30, reprise le lendemain matin.
        q = self.plan(series(at(11, 8), [2] * 8))[0]
        self.assertEqual(q['mode'], 'soir')
        self.assertEqual(q['depart'], at(11, 16, 30).isoformat())
        self.assertEqual(q['final']['type'], 'reprise_matin')
        self.assertEqual(q['final']['heure'], at(12, 3, 30).isoformat())

    def test_below_threshold_and_possible(self):
        q = self.plan(series(at(10, 22), [0.5] * 6))[0]
        self.assertEqual(q['statut'], 'sous_seuil')
        q = self.plan(series(at(10, 22), [0.6] * 6, spread=0.4))[0]
        self.assertEqual(q['statut'], 'possible')

    def test_one_model_alone_is_not_possible(self):
        # Médiane ≈ 0, un seul modèle à 6 cm : sous le seuil, avec une note.
        hours = [{'time': at(10, 22) + dt.timedelta(hours=i), 'snow_cm': 0.0, 'lo': 0.0, 'hi': 1.0, 'n': 3,
                  'models': {'ifs': 1.0, 'aifs': 0.0, 'mm': 0.0}} for i in range(6)]
        q = self.plan(hours)[0]
        self.assertEqual(q['statut'], 'sous_seuil')
        self.assertTrue(any('IFS' in n for n in q['notes']))
        # Deux modèles à 6 cm : possible.
        for h in hours:
            h['models']['aifs'] = 1.0
        self.assertEqual(self.plan(hours)[0]['statut'], 'possible')

    def test_short_break_keeps_one_event(self):
        rates = [2, 2, 0, 0, 0, 2, 2]
        self.assertEqual(len(p.events(series(at(10, 22), rates), self.cfg)), 1)
        rates = [2, 2, 0, 0, 0, 0, 0, 2, 2]
        self.assertEqual(len(p.events(series(at(10, 22), rates), self.cfg)), 2)

    def test_small_snowfalls_add_up(self):
        # Trois chutes de 2 cm (mardi soir, mercredi soir, jeudi soir) : 5 cm atteints jeudi soir.
        hours = series(at(10, 20), [1, 1]) + series(at(11, 20), [1, 1]) + series(at(12, 20), [1, 1])
        out = self.plan(hours)
        self.assertEqual([p['statut'] for p in out], ['sous_seuil', 'sous_seuil', 'sortie'])
        self.assertEqual(out[1]['au_sol_apres_cm'], 4)
        self.assertEqual(out[2]['deja_au_sol_cm'], 4)
        self.assertEqual(out[2]['seuil_atteint'], at(12, 21).isoformat())
        self.assertTrue(any('déjà accumulés' in n for n in out[2]['notes']))

    def test_carry_from_previous_days_and_melt_reset(self):
        q = p.build_plan(series(at(10, 22), [1.5, 1.5]), self.cfg, self.now, carry=2.5)[0]
        self.assertEqual(q['statut'], 'sortie')  # 2,5 + 3 cm
        hours = series(at(10, 20), [1, 1]) + series(at(12, 20), [1, 1, 1])
        out = p.build_plan(hours, self.cfg, self.now, melt_days=['2026-11-11'])
        self.assertEqual(out[-1]['statut'], 'sous_seuil')  # redoux mercredi : on repart de zéro

    def test_carry_from_records(self):
        r = lambda d, s, rain=0, tx=-5: {'date': f'2026-12-{d:02d}', 'snow_cm': s, 'rain_mm': rain, 'tmax': tx}
        self.assertEqual(p.carry_from_records([r(1, 2), r(2, 0), r(3, 0), r(4, 0), r(5, 1.5)], self.cfg), 3.5)
        self.assertEqual(p.carry_from_records([r(1, 2), r(2, 0, tx=6), r(3, 1)], self.cfg), 1)
        self.assertEqual(p.carry_from_records([r(1, 3), r(2, 3), r(3, 1)], self.cfg), 1)

    def test_hourly_consensus_median_and_missing(self):
        s = [{'id': 'a', 'hours': [{'time': '2026-11-11T05:00:00Z', 'snow_cm': 1}]},
             {'id': 'b', 'hours': [{'time': '2026-11-11T05:00:00Z', 'snow_cm': 3}]},
             {'id': 'c', 'hours': [{'time': '2026-11-11T05:00:00Z', 'snow_cm': None}]}]
        h = p.hourly_consensus(s, TZ)[0]
        self.assertEqual((h['snow_cm'], h['lo'], h['hi'], h['n']), (2, 1, 3, 2))
        self.assertEqual(h['time'], at(11, 0))


class CanonicalSeriesTests(unittest.TestCase):
    """Une seule série horaire (hourly_precip) : le total du plan est sa somme sur l'épisode."""
    def models(self):
        z = lambda i: (dt.datetime(2026, 12, 16, 12, tzinfo=TZ) + dt.timedelta(hours=i)).astimezone(dt.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
        rates = {'aifs': [0, .5, 1, 2, 2, 1, .5, 0, 0], 'ifs': [0, .3, 1.2, 1.5, 1.5, 1, .4, 0, 0], 'nbm': [0, .6, 1, 1.8, 2, 1, .5, 0, 0],
                 'hrdps': [0, 2, 6, 12, 12, 8, 3, 0, 0]}  # HRDPS isolé : très au-dessus des autres
        out = []
        for k, r in rates.items():
            hrs = [{'time': z(i), 'snow_cm': v, 'precip_mm': v if v else (0.4 if i == 0 else 0.0)} for i, v in enumerate(r)]
            out.append({'id': k, 'hours': hrs})
        return out

    def test_plan_total_is_sum_of_published_series_over_episode(self):
        cfg, now = p.load_config(), dt.datetime(2026, 12, 15, 12, tzinfo=TZ)
        w = {'aifs': .94, 'ifs': .72, 'nbm': 1.0, 'hrdps': .45}
        hours = p.hourly_consensus(self.models(), TZ, w)
        plan = p.build_plan(hours, cfg, now)[0]
        serie = p.precip_series(p.mask_series(hours, cfg, now), p.hourly_rain(self.models(), TZ, w))
        a, b = (dt.datetime.fromisoformat(x) for x in plan['total_fenetre'])
        total = sum(h['snow_cm'] for h in serie if a <= dt.datetime.fromisoformat(h['time'].replace('Z', '+00:00')) < b)
        lo = sum(h['snow_lo'] for h in serie if a <= dt.datetime.fromisoformat(h['time'].replace('Z', '+00:00')) < b)
        hi = sum(h['snow_hi'] for h in serie if a <= dt.datetime.fromisoformat(h['time'].replace('Z', '+00:00')) < b)
        self.assertAlmostEqual(plan['total_cm'], total, delta=0.051)
        self.assertAlmostEqual(plan['fourchette_cm'][0], lo, delta=0.051)
        self.assertAlmostEqual(plan['fourchette_cm'][1], hi, delta=0.051)  # même masque du modèle isolé
        self.assertIn('hrdps', plan['isoles'])
        self.assertGreater(plan['total_cm'], 5)

    def test_series_format_and_rain_rule(self):
        w = {'aifs': 1, 'ifs': 1, 'nbm': 1, 'hrdps': 1}
        rain = p.hourly_rain(self.models(), TZ, w)
        first = rain[dt.datetime(2026, 12, 16, 12, tzinfo=TZ)]
        self.assertEqual(first['rain_mm'], 0.4)  # pas de neige à cette heure : tout est liquide
        self.assertEqual(first['rain_n'], 4)
        self.assertEqual(first['rain_h_mm'], 0.4)
        snowy = rain[dt.datetime(2026, 12, 16, 15, tzinfo=TZ)]  # tous les modèles donnent de la neige : 0 pluie
        self.assertEqual(snowy['rain_mm'], 0.0)
        hours = p.hourly_consensus(self.models(), TZ, w)
        row = p.precip_series(hours, rain)[0]
        self.assertEqual(row['time'], '2026-12-16T17:00:00Z')
        self.assertEqual(set(row), {'time', 'snow_cm', 'snow_lo', 'snow_hi', 'n', 'rain_mm', 'rain_lo', 'rain_hi', 'rain_n', 'rain_h_mm'})


class ProbabilityTests(unittest.TestCase):
    """Vendredi 27 nov. 2026 : pluie, un seul modèle (RDPS) à 14 cm, ensemble 4 %, NBM 0 % -> pas de « possible »."""
    def setUp(self):
        self.cfg = p.load_config()
        start = dt.datetime(2026, 11, 27, 3, tzinfo=TZ)
        others = {'aifs': 0.0, 'ifs': 0.0, 'hrdps': 0.0, 'gfs': 0.0, 'hrrr': 0.0, 'met': 0.0}
        self.hours = [{'time': start + dt.timedelta(hours=i), 'snow_cm': 0.0, 'lo': 0.0, 'hi': 2.8, 'n': 7,
                       'models': {**others, 'rdps': 2.8}} for i in range(5)]
        self.w = {'nbm': 1.0, 'aifs': 0.94, 'ifs': 0.72, 'met': 0.72, 'hrrr': 0.68, 'hrdps': 0.45, 'rdps': 0.45, 'gfs': 0.24}
        self.ens = [{'date': '2026-11-27', 'prob_2cm': 4, 'prob_5cm': 2}]
        self.nbm = [{'debut': '2026-11-27T06:00:00Z', 'fin': '2026-11-27T12:00:00Z', 'p_2_5cm': 0}]

    def test_lone_model_gives_low_probability_and_no_flag(self):
        plan = {'debut': '2026-11-27T03:00:00-05:00', 'fin': '2026-11-27T08:00:00-05:00', 'statut': 'possible',
                'total_cm': 0.0, 'notes': ['Le seuil de 2 cm n’est atteint que par le modèle le plus enneigé.']}
        pct, detail = p.probability(plan, self.hours, self.w, self.ens, self.nbm, self.cfg)
        self.assertLess(pct, 10)
        self.assertEqual(set(detail), {'modeles', 'ensemble', 'nbm'})
        p.apply_probability([{**plan, 'probabilite': pct}], self.cfg)
        out = p.apply_probability([dict(plan, probabilite=pct)], self.cfg)[0]
        self.assertEqual(out['statut'], 'sous_seuil')
        self.assertTrue(any('Probabilité de sortie' in x for x in out['notes']))

    def test_real_snow_gives_high_probability(self):
        hours = [{**h, 'models': {k: 1.0 for k in h['models']}} for h in self.hours]
        plan = {'debut': '2026-11-27T03:00:00-05:00', 'fin': '2026-11-27T08:00:00-05:00'}
        pct, _ = p.probability(plan, hours, self.w, [{'date': '2026-11-27', 'prob_2cm': 85}],
                               [{**self.nbm[0], 'p_2_5cm': 70}], self.cfg)
        self.assertGreaterEqual(pct, 80)
        keep = p.apply_probability([dict(plan, statut='possible', probabilite=45, total_cm=1.5, notes=[])], self.cfg)[0]
        self.assertEqual(keep['statut'], 'possible')


if __name__ == '__main__':
    unittest.main()
