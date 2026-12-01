#!/usr/bin/env python3
"""Post Lucky's community texts to Reddit through the official API.

Stdlib only. Your Reddit password never touches this script: `login` opens
Reddit in your browser, you sign in and approve, and a refresh token is
saved in ~/.config/lucky-reddit/ (mode 600).

Usage:
  python3 reddit_post.py login            # once
  python3 reddit_post.py check            # rules, flair and requirements per sub, posts nothing
  python3 reddit_post.py next             # posts the next pending post (asks y/N first)
  python3 reddit_post.py next --yes       # same, no prompt (for cron/launchd)
  python3 reddit_post.py status           # what was posted and when

Config: ~/.config/lucky-reddit/config.json
  {"client_id": "...", "username": "your_reddit_user"}
The app is an "installed app" at https://www.reddit.com/prefs/apps with
redirect uri http://localhost:8765/callback (no secret).

Posts come from posts.json next to this file. One post per run, at least
`min_hours_between_posts` apart, never the same id twice: posting the same
link to several subs on the same day is what Reddit's spam filter catches.
"""
from __future__ import annotations

import base64
import fcntl
import http.client
import http.server
import json
import os
import secrets
import ssl
import sys
import threading
import time
import urllib.parse
import webbrowser
from pathlib import Path

HERE = Path(__file__).resolve().parent
CONF_DIR = Path(os.environ.get("LUCKY_REDDIT_DIR", Path.home() / ".config" / "lucky-reddit"))
CONFIG = CONF_DIR / "config.json"
TOKEN = CONF_DIR / "token.json"
STATE = CONF_DIR / "posted.json"
POSTS = Path(os.environ.get("LUCKY_REDDIT_POSTS", HERE / "posts.json"))
REDIRECT = "http://localhost:8765/callback"
SCOPES = "submit identity read flair"


def load(path: Path, default):
    try:
        return json.loads(path.read_text())
    except FileNotFoundError:
        return default


def save(path: Path, data) -> None:
    CONF_DIR.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    # Created 0600 from the start: the refresh token is never world-readable.
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    os.fchmod(fd, 0o600)
    with os.fdopen(fd, "w") as file:
        file.write(json.dumps(data, ensure_ascii=False, indent=2))
    tmp.replace(path)


def config() -> dict:
    cfg = load(CONFIG, None)
    if not cfg or not cfg.get("client_id") or not cfg.get("username"):
        sys.exit(f"Crie {CONFIG} com client_id e username (veja o README/LEIAME desta pasta).")
    return cfg


def user_agent(cfg: dict) -> str:
    return f"script:lucky-promo:v1 (by /u/{cfg['username']})"


def https(host: str, method: str, path: str, body: bytes | None, headers: dict) -> tuple[int, bytes]:
    """HTTPS only, to a fixed Reddit host: no scheme or host comes from data."""
    if host not in ("www.reddit.com", "oauth.reddit.com") or not path.startswith("/"):
        raise ValueError(f"host ou caminho inesperado: {host}{path}")
    # Explicit context: certificate and hostname checks on, whatever the Python default.
    conn = http.client.HTTPSConnection(host, timeout=20, context=ssl.create_default_context())
    try:
        if body is not None:
            headers = {**headers, "Content-Type": "application/x-www-form-urlencoded"}
        conn.request(method, path, body=body, headers=headers)
        resp = conn.getresponse()
        return resp.status, resp.read()
    finally:
        conn.close()


def token_request(cfg: dict, fields: dict) -> dict:
    basic = base64.b64encode(f"{cfg['client_id']}:".encode()).decode()
    status, raw = https(
        "www.reddit.com", "POST", "/api/v1/access_token",
        urllib.parse.urlencode(fields).encode(),
        {"Authorization": "Basic " + basic, "User-Agent": user_agent(cfg)},
    )
    if status >= 400:
        sys.exit(f"Reddit respondeu {status} no token: {raw.decode(errors='replace')[:300]}")
    data = json.loads(raw)
    if "error" in data:
        sys.exit(f"Reddit recusou o token: {data['error']}")
    return data


def login() -> None:
    cfg = config()
    state = secrets.token_urlsafe(16)
    got: dict = {}

    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self):  # noqa: N802
            q = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query)
            got.update({k: v[0] for k, v in q.items()})
            self.send_response(200)
            self.send_header("Content-Type", "text/plain; charset=utf-8")
            self.end_headers()
            self.wfile.write("Pronto, pode fechar esta aba.".encode())

        def log_message(self, *args):
            pass

    server = http.server.HTTPServer(("127.0.0.1", 8765), Handler)
    thread = threading.Thread(target=server.handle_request, daemon=True)
    thread.start()
    url = "https://www.reddit.com/api/v1/authorize?" + urllib.parse.urlencode({
        "client_id": cfg["client_id"], "response_type": "code", "state": state,
        "redirect_uri": REDIRECT, "duration": "permanent", "scope": SCOPES,
    })
    print("Abrindo o Reddit no navegador. Entre na sua conta e clique em Allow.")
    print(f"Se o navegador não abrir, cole este link nele:\n{url}")
    webbrowser.open(url)
    thread.join(timeout=300)
    server.server_close()
    if got.get("state") != state or "code" not in got:
        sys.exit(f"Login não concluído: {got.get('error', 'sem resposta em 5 min')}")
    data = token_request(cfg, {"grant_type": "authorization_code", "code": got["code"], "redirect_uri": REDIRECT})
    # Checked before saving: a token for the wrong account is never stored.
    _access.update(token=data["access_token"], exp=time.time() + data.get("expires_in", 3600))
    me = api(cfg, "GET", "/api/v1/me")
    if str(me.get("name", "")).casefold() != cfg["username"].casefold():
        sys.exit(f"Conta errada: entrou como u/{me.get('name')}, o config espera u/{cfg['username']}.")
    save(TOKEN, {"refresh_token": data["refresh_token"]})
    print(f"Login feito como u/{me.get('name')}.")


_access: dict = {}


def access_token(cfg: dict) -> str:
    if _access.get("exp", 0) > time.time() + 60:
        return _access["token"]
    saved = load(TOKEN, None)
    if not saved:
        sys.exit("Rode primeiro: python3 reddit_post.py login")
    data = token_request(cfg, {"grant_type": "refresh_token", "refresh_token": saved["refresh_token"]})
    _access.update(token=data["access_token"], exp=time.time() + data.get("expires_in", 3600))
    return _access["token"]


def api(cfg: dict, method: str, path: str, fields: dict | None = None) -> dict:
    body = urllib.parse.urlencode(fields).encode() if fields else None
    status, raw = https(
        "oauth.reddit.com", method, path, body,
        {"Authorization": "bearer " + access_token(cfg), "User-Agent": user_agent(cfg)},
    )
    if status >= 400:
        sys.exit(f"Reddit respondeu {status} em {path}: {raw.decode(errors='replace')[:300]}")
    return json.loads(raw or b"{}")


def posts_file() -> dict:
    data = load(POSTS, None)
    if not data or not data.get("posts"):
        sys.exit(f"Sem posts em {POSTS}")
    return data


def requirements(cfg: dict, sub: str) -> dict:
    return api(cfg, "GET", f"/api/v1/{sub}/post_requirements")


def problems(post: dict, req: dict) -> list[str]:
    out = []
    title, text = post["title"], post["text"]
    if req.get("body_restriction_policy") == "notAllowed" and text:
        out.append("o sub não aceita texto no corpo")
    if req.get("title_text_max_length") and len(title) > req["title_text_max_length"]:
        out.append(f"título passa de {req['title_text_max_length']} caracteres")
    if req.get("title_text_min_length") and len(title) < req["title_text_min_length"]:
        out.append(f"título abaixo de {req['title_text_min_length']} caracteres")
    if req.get("body_text_min_length") and len(text) < req["body_text_min_length"]:
        out.append(f"texto abaixo de {req['body_text_min_length']} caracteres")
    if req.get("body_restriction_policy") == "required" and not text:
        out.append("o sub exige texto no corpo")
    for word in req.get("title_required_strings") or []:
        if word.lower() not in title.lower():
            out.append(f"título precisa conter: {word}")
    for word in req.get("body_required_strings") or []:
        if word.lower() not in text.lower():
            out.append(f"texto precisa conter: {word}")
    # Regexes use the sub's own syntax; rather than guess a match, stop and
    # ask for a manual check.
    for key in ("title_regexes", "body_regexes"):
        if req.get(key):
            out.append(f"o sub tem padrões em {key}: confira à mão e poste pelo navegador")
    if req.get("body_text_max_length") and len(text) > req["body_text_max_length"]:
        out.append(f"texto passa de {req['body_text_max_length']} caracteres")
    for word in req.get("title_blacklisted_strings") or []:
        if word.lower() in title.lower():
            out.append(f"título tem termo proibido: {word}")
    for word in req.get("body_blacklisted_strings") or []:
        if word.lower() in text.lower():
            out.append(f"texto tem termo proibido: {word}")
    for domain in req.get("domain_blacklist") or []:
        if domain.lower() in text.lower():
            out.append(f"texto tem domínio proibido: {domain}")
    if req.get("is_flair_required") and not post.get("flair_id"):
        out.append("o sub exige flair: escolha um flair_id no posts.json (o check lista as opções)")
    return out


def check() -> None:
    cfg = config()
    for post in posts_file()["posts"]:
        sub = post["subreddit"]
        print(f"\n=== r/{sub} ({post['id']})")
        req = requirements(cfg, sub)
        found = problems(post, req)
        print("OK pelas regras automáticas" if not found else "PROBLEMAS: " + "; ".join(found))
        if req.get("is_flair_required") or post.get("flair_id"):
            flairs = api(cfg, "GET", f"/r/{sub}/api/link_flair_v2")
            for f in flairs if isinstance(flairs, list) else []:
                print(f"  flair: {f.get('text')!r} id={f.get('id')}")
        rules = api(cfg, "GET", f"/r/{sub}/about/rules")
        for rule in rules.get("rules", []):
            print(f"  regra: {rule.get('short_name')}")
    print("\nAs regras escritas acima não são checadas pelo script: leia as de divulgação.")


def status() -> None:
    done = load(STATE, {})
    for post in posts_file()["posts"]:
        entry = done.get(post["id"])
        when = time.strftime("%d/%m %H:%M", time.localtime(entry["at"])) if entry else "pendente"
        url = entry.get("url", "") if entry else ""
        print(f"r/{post['subreddit']:<14} {when:<12} {url}")


def next_post(assume_yes: bool) -> None:
    # One run at a time: a second run waits for none, it just stops.
    CONF_DIR.mkdir(parents=True, exist_ok=True)
    lock = open(CONF_DIR / "run.lock", "w")
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        print("Outra execução já está rodando.")
        return
    started = time.time()
    cfg = config()
    data = posts_file()
    done = load(STATE, {})
    stuck = [k for k, e in done.items() if not e.get("url")]
    if stuck:
        sys.exit(
            f"O post {stuck[0]} foi enviado mas a resposta não chegou. Confira no seu perfil do Reddit "
            f"e, se ele saiu, cole o link em {STATE}; se não saiu, apague a entrada dele."
        )
    gap = float(data.get("min_hours_between_posts", 24)) * 3600
    last = max((e["at"] for e in done.values()), default=0)
    if time.time() - last < gap:
        wait = (gap - (time.time() - last)) / 3600
        print(f"Último post foi há pouco. Próximo em {wait:.1f} h.")
        return
    pending = [p for p in data["posts"] if p["id"] not in done]
    if not pending:
        print("Todos os posts já foram publicados.")
        return
    post = pending[0]
    found = problems(post, requirements(cfg, post["subreddit"]))
    if found:
        sys.exit(f"r/{post['subreddit']} não postado: " + "; ".join(found))
    print(f"r/{post['subreddit']}\n\n{post['title']}\n\n{post['text']}\n")
    if not assume_yes and input("Publicar? [y/N] ").strip().lower() != "y":
        print("Nada publicado.")
        return
    fields = {"sr": post["subreddit"], "kind": "self", "title": post["title"],
              "text": post["text"], "api_type": "json", "sendreplies": "true"}
    if post.get("flair_id"):
        fields["flair_id"] = post["flair_id"]
    # Claimed before sending: a crash after Reddit accepts never reposts it.
    # Stamped at the start of the minute the run began: a daily cron at a fixed
    # minute then always finds exactly 24 h, never a few seconds less.
    done[post["id"]] = {"at": started - started % 60, "url": ""}
    save(STATE, done)
    resp = api(cfg, "POST", "/api/submit", fields).get("json", {})
    if resp.get("errors"):
        del done[post["id"]]
        save(STATE, done)
        sys.exit(f"Reddit recusou: {resp['errors']}")
    url = resp.get("data", {}).get("url", "")
    done[post["id"]]["url"] = url
    save(STATE, done)
    print(f"Publicado: {url}")


def main(argv: list[str]) -> None:
    cmd = argv[1] if len(argv) > 1 else ""
    if cmd == "login":
        login()
    elif cmd == "check":
        check()
    elif cmd == "status":
        status()
    elif cmd == "next":
        next_post("--yes" in argv)
    else:
        print(__doc__)


if __name__ == "__main__":
    main(sys.argv)
