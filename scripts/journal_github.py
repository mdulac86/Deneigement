"""Importe les confirmations envoyées par le propriétaire dans une issue GitHub.
Aucun secret n'est exposé au site statique. Le jeton Actions reste côté serveur.
"""
import copy
import datetime as dt
import json
import os
from pathlib import Path
import re
import urllib.parse
import urllib.request
from zoneinfo import ZoneInfo

import operations

TITLE = "Journal déneigement (app)"
TZ = ZoneInfo("America/Toronto")
ID = re.compile(r"[A-Za-z0-9-]{12,80}")


def from_owner(issue, owner):
    user = issue.get("user") or {}
    return ("pull_request" not in issue and issue.get("title") == TITLE
            and str(user.get("login", "")).lower() == owner.lower()
            and issue.get("author_association") == "OWNER")


def read_batch(issue, now):
    body = issue.get("body")
    if not isinstance(body, str) or len(body) > 20000:
        raise ValueError("contenu invalide")
    batch = json.loads(body)
    if not isinstance(batch, dict) or batch.get("version") != 1:
        raise ValueError("version invalide")
    items = batch.get("operations")
    if not isinstance(items, list) or not 1 <= len(items) <= 10:
        raise ValueError("lot invalide")
    today = now.astimezone(TZ).date()
    cut = today - dt.timedelta(days=operations.KEEP_DAYS)
    ids, keys, clean = set(), set(), []
    for m in items:
        if not isinstance(m, dict) or not operations.valid(m):
            raise ValueError("opération invalide")
        identifier = m.get("id")
        if not isinstance(identifier, str) or not ID.fullmatch(identifier):
            raise ValueError("identifiant invalide")
        date = dt.date.fromisoformat(m["date"])
        if not cut <= date <= today:
            raise ValueError("date hors saison")
        product = m.get("produit")
        if product is not None and (not isinstance(product, str) or len(product) > 40):
            raise ValueError("produit invalide")
        key = m["date"] + ":" + m["type"]
        if identifier in ids or key in keys:
            raise ValueError("doublon dans le lot")
        ids.add(identifier)
        keys.add(key)
        clean.append({k: m.get(k) for k in ("id", "date", "type", "action", "produit")})
    return clean


def apply_issue(log, issue, owner, now):
    """Valide tout le lot avant l'écriture; un reçu rend les répétitions idempotentes."""
    if not from_owner(issue, owner):
        return log, False
    try:
        items = read_batch(issue, now)
        created = dt.datetime.fromisoformat(issue["created_at"].replace("Z", "+00:00"))
        number = int(issue["number"])
        if created.tzinfo is None or number <= 0:
            raise ValueError("métadonnées invalides")
        order = [int(created.timestamp() * 1000), number]
        result = copy.deepcopy(log)
        receipts = result.setdefault("recus", {})
        latest = result.setdefault("actions_github", {})
        for m in items:
            key = m["date"] + ":" + m["type"]
            receipt = {k: m[k] for k in ("date", "type", "action", "produit")}
            previous = receipts.get(m["id"])
            if previous is not None:
                if previous != receipt:
                    raise ValueError("identifiant réutilisé")
                continue
            if order > latest.get(key, {}).get("ordre", [-1, -1]):
                operations.merge(result, [{**m, "_recu": int(created.timestamp())}], now)
                latest[key] = {"date": m["date"], "ordre": order}
            receipts[m["id"]] = receipt
        result["mis_a_jour"] = now.isoformat()
        return operations.prune(result, now.astimezone(TZ).date()), True
    except (ValueError, TypeError, KeyError, AttributeError, OverflowError):
        return log, False


def open_issues(repo, owner, token):
    for page in range(1, 101):
        query = urllib.parse.urlencode({"state": "open", "creator": owner, "per_page": 100, "page": page})
        url = f"https://api.github.com/repos/{repo}/issues?{query}"
        request = urllib.request.Request(url, headers={
            "Authorization": "Bearer " + token,
            "Accept": "application/vnd.github+json",
            "User-Agent": "Deneigement-journal",
            "X-GitHub-Api-Version": "2022-11-28",
        })
        with urllib.request.urlopen(request, timeout=30) as response:
            rows = json.load(response)
        yield from (i for i in rows if from_owner(i, owner))
        if len(rows) < 100:
            return
    raise RuntimeError("pagination des confirmations incomplète")


def main():
    repo = os.environ["GITHUB_REPOSITORY"]
    owner = os.environ["GITHUB_REPOSITORY_OWNER"]
    token = os.environ["GH_TOKEN"]
    path = Path("data/operations.json")
    now = dt.datetime.now(dt.timezone.utc)
    log = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
    issues = {i["number"]: i for i in open_issues(repo, owner, token)}
    # L'événement est aussi utilisé si GitHub n'a pas encore indexé l'issue ouverte.
    if os.environ.get("GITHUB_EVENT_NAME") == "issues":
        event = json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_text())
        issue = event.get("issue") or {}
        if from_owner(issue, owner) and event.get("sender", {}).get("login", "").lower() == owner.lower():
            issues.setdefault(issue["number"], issue)
    accepted = []
    for issue in sorted(issues.values(), key=lambda i: (i["created_at"], i["number"])):
        log, ok = apply_issue(log, issue, owner, now)
        if ok:
            accepted.append(issue["number"])
        else:
            print("Lot non valide, issue laissée ouverte :", issue["number"])
    if accepted:
        tmp = path.with_suffix(".tmp")
        tmp.write_text(json.dumps(log, ensure_ascii=False, indent=1, sort_keys=True), encoding="utf-8")
        tmp.replace(path)
    with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as out:
        out.write("ids=" + " ".join(map(str, accepted)) + "\n")
    print("Lots valides :", len(accepted))


if __name__ == "__main__":
    main()
