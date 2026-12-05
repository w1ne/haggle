"""Set up Pariti's phone number at Daily (daily.co). Standard library only.

Reads DAILY_API_KEY and DAILY_PHONE_NUMBER from the environment or voice/.env. Changes need --yes;
without it the script only prints what it would send.

    python3 daily_setup.py show                     # our numbers and the domain's dial-in config
    python3 daily_setup.py available [REGION]       # numbers for sale, e.g. CA, NY
    python3 daily_setup.py buy [+1NUMBER] --yes     # buy one (a random California number if none given)
    python3 daily_setup.py dialin URL --yes         # calls to DAILY_PHONE_NUMBER go to URL (the server's /daily/dialin)

Dial-in URLs: dev https://pariti-dev.162-19-181-210.sslip.io/daily/dialin,
production https://pariti.162-19-181-210.sslip.io/daily/dialin.
"""

import base64
import hashlib
import hmac
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

API = os.environ.get("DAILY_API_URL", "https://api.daily.co/v1")


def load_env():
    env_file = Path(__file__).resolve().parent.parent / ".env"
    if env_file.exists():
        for line in env_file.read_text().splitlines():
            if "=" in line and not line.lstrip().startswith("#"):
                k, v = line.split("=", 1)
                v = v.split(" #")[0].strip().strip('"').strip("'")
                os.environ.setdefault(k.strip(), v)


def dialin_secret(api_key: str) -> str:
    """The webhook signing secret; voice/daily.ts dialinSecret derives the same one on the server."""
    if os.environ.get("DAILY_DIALIN_HMAC"):
        return os.environ["DAILY_DIALIN_HMAC"]
    return base64.b64encode(hmac.new(api_key.encode(), b"pariti-pinless-dialin", hashlib.sha256).digest()).decode()


def call(method: str, path: str, body=None):
    req = urllib.request.Request(
        f"{API}{path}",
        method=method,
        data=json.dumps(body).encode() if body is not None else None,
        headers={"Authorization": f"Bearer {os.environ['DAILY_API_KEY']}", "Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        sys.exit(f"Daily answered {e.code}: {e.read().decode()[:500]}")


def hide(configs: list) -> list:
    """Dial-in configs without their signing secret."""
    return [{**c, "config": {**c.get("config", {}), "hmac": "(hidden)"}} for c in configs]


def dialin_request(configs: list, number: str, url: str, secret: str) -> tuple[str, str, dict]:
    """The call that points number's pinless dial-in at url: update its config if it has one, else create one."""
    body = {"type": "pinless_dialin", "phone_number": number, "room_creation_api": url, "name_prefix": "pariti", "hmac": secret}
    mine = next((c for c in configs if c.get("config", {}).get("phone_number") == number), None)
    if mine:  # an update takes the same fields without "type"
        return "PUT", f"/domain-dialin-config/{mine['id']}", {k: v for k, v in body.items() if k != "type"}
    return "POST", "/domain-dialin-config", body


def main(args: list[str]):
    load_env()
    if not os.environ.get("DAILY_API_KEY"):
        sys.exit("DAILY_API_KEY is not set (environment or voice/.env).")
    yes = "--yes" in args
    args = [a for a in args if a != "--yes"]
    cmd = args[0] if args else "show"
    number = os.environ.get("DAILY_PHONE_NUMBER", "")

    if cmd == "show":
        print("purchased:", json.dumps(call("GET", "/purchased-phone-numbers").get("data", []), indent=2))
        print("dial-in:", json.dumps(hide(call("GET", "/domain-dialin-config").get("data", [])), indent=2))
    elif cmd == "available":
        q = f"?region={urllib.parse.quote(args[1])}" if len(args) > 1 else ""
        print(json.dumps(call("GET", f"/list-available-numbers{q}"), indent=2))
    elif cmd == "buy":
        body = {"number": args[1]} if len(args) > 1 else {}
        if not yes:
            print("would POST /buy-phone-number", json.dumps(body), "(add --yes to buy; it costs money)")
            return
        out = call("POST", "/buy-phone-number", body)
        print(json.dumps(out, indent=2))
        print(f"Put DAILY_PHONE_NUMBER={out.get('number')} into voice/.env on the server.")
    elif cmd == "dialin":
        if len(args) < 2 or not args[1].startswith("https://"):
            sys.exit("usage: daily_setup.py dialin https://HOST/daily/dialin [--yes]")
        if not number:
            sys.exit("DAILY_PHONE_NUMBER is not set.")
        configs = call("GET", "/domain-dialin-config").get("data", [])
        method, path, body = dialin_request(configs, number, args[1], dialin_secret(os.environ["DAILY_API_KEY"]))
        if not yes:
            print(f"would {method} {path}", json.dumps({**body, "hmac": "(hidden)"}, indent=2), "(add --yes)")
            return
        print("dial-in:", json.dumps(hide([call(method, path, body)]), indent=2))
    else:
        sys.exit(__doc__)


if __name__ == "__main__":
    main(sys.argv[1:])
