#!/usr/bin/env python3
"""Black-box API checks against an isolated native binary; no Muse credentials."""
import argparse
import json
from pathlib import Path
import signal
import subprocess
import tempfile
import urllib.error
import urllib.request


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--binary", default="target/release/muse-studio-mac")
    args = parser.parse_args()
    executable = str(Path(args.binary).resolve())
    checks = []
    with tempfile.TemporaryDirectory(prefix="muse-api-test-") as directory:
        root = Path(directory)
        process = subprocess.Popen(
            [executable, "--headless", "--data-dir", directory, "--port", "0"],
            stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
        )
        try:
            line = process.stdout.readline()
            if not line:
                raise RuntimeError(process.stderr.read())
            config = json.loads(line)
            base = config["base_url"]
            admin = config["admin_token"]
            key = config["api_key"]

            def request(path, method="GET", body=None, token=admin, headers=None):
                data = json.dumps(body).encode() if body is not None else None
                h = {"Authorization": "Bearer " + token}
                if data is not None:
                    h["Content-Type"] = "application/json"
                h.update(headers or {})
                req = urllib.request.Request(
                    path if path.startswith("http:") else base + path,
                    data=data, headers=h, method=method,
                )
                try:
                    with urllib.request.urlopen(req, timeout=10) as response:
                        raw = response.read()
                        out = json.loads(raw) if response.headers.get_content_type() == "application/json" else raw
                        return response.status, out, response.headers
                except urllib.error.HTTPError as error:
                    return error.code, error.read(), error.headers

            def check(name, condition):
                assert condition, name
                checks.append(name)

            status = request("/admin/status")[1]
            check("native server status", status["ok"] and status["base_url"] == base)
            check("default shared concurrency is two", status["max_concurrency"] == 2)
            check("models require authentication", request("/v1/models", token="")[0] == 401)
            check("API key can list models", request("/v1/models", token=key)[0] == 200)
            check("API key cannot read admin accounts", request("/admin/accounts", token=key)[0] == 401)
            check("malicious origin rejected", request("/v1/models", token=key, headers={"Origin":"https://evil.example"})[0] == 403)
            status, out, _ = request("/admin/accounts", "POST", {"name":"Disposable fixture", "cookies":{"hatch_sess":"not-a-real-token", "hatch_vml":"fixture"}})
            account_id = out["account"]["id"]
            check("cookie import", status == 200 and out["account"]["has_session"])
            check("account list redacts cookie values", "not-a-real-token" not in json.dumps(request("/admin/accounts")[1]))
            check("toggle account", request(f"/admin/accounts/{account_id}/toggle", "POST", {})[1]["status"] == "disabled")
            check("delete account", request(f"/admin/accounts/{account_id}", "DELETE")[1]["ok"])
            rows = [{"id":"row_fixture", "mode":"image", "prompt":"fixture only", "status":"idle"}]
            check("save batch rows", request("/admin/batch-rows", "POST", {"rows":rows})[0] == 200)
            check("load batch rows", request("/admin/batch-rows")[1]["rows"] == rows)
            check("reject non-object request", request("/v1/images/generations", "POST", [])[0] == 400)
            check("reject empty generation prompt", request("/admin/generate", "POST", {"prompt":""})[0] == 400)
            check("missing account fails without launching Chrome", request("/admin/generate", "POST", {"prompt":"fixture", "async":True})[0] == 400)
            check("unknown job returns 404", request("/admin/generate/job/missing")[0] == 404)
            fixture = b"\x89PNG\r\n\x1a\nfixture bytes"
            (root / "media" / "fixture.png").write_bytes(fixture)
            media = request("/admin/media")[1]["media"][0]
            url = media["url"]
            check("signed media URL", url.startswith(base + "/v1/media/") and "signature=" in url)
            check("signed media reads without API key", request(url, token="")[1] == fixture)
            code, data, _ = request(url, token="", headers={"Range":"bytes=0-7"})
            check("media supports video seek/ranges", code == 206 and data == fixture[:8])
            check("unsigned media rejected", request("/v1/media/fixture.png", token="")[0] == 401)
            code, data, _ = request("/admin/extension.zip")
            check("cookie extension downloads", code == 200 and data.startswith(b"PK"))
            check("invalid settings rejected", request("/admin/settings", "POST", {"maxConcurrency":0})[0] == 400)
            check("set concurrency", request("/admin/settings", "POST", {"maxConcurrency":1})[1]["settings"]["maxConcurrency"] == 1)
            new_key = request("/admin/apikey/rotate", "POST", {})[1]["apiKey"]
            check("API key rotation invalidates old key", request("/v1/models", token=key)[0] == 401 and request("/v1/models", token=new_key)[0] == 200)
            check("plaintext storage stays owner-only", (root / "settings.json").stat().st_mode & 0o777 == 0o600)
            check("private data directory", root.stat().st_mode & 0o777 == 0o700)
        finally:
            process.send_signal(signal.SIGINT)
            try:
                process.communicate(timeout=15)
            except subprocess.TimeoutExpired:
                process.kill()
                process.communicate()
        assert process.returncode == 0, "Native server did not shut down cleanly"
        check("clean shutdown", True)
    print(json.dumps({"ok":True,"count":len(checks),"checks":checks}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
