"""新旧实现对拍：3.11 加载 .pyc（旧），3.10 加载 .py（新），同输入比输出。

用未登录/无网关配置下的确定性输入；有效 token 由测试私钥 + signing_keys 注入生成，
两边共用同一把私钥，所以能覆盖 api_url / join_api_url 的正向路径。
"""
from __future__ import annotations

import base64
import json
import os
import sys
import time

TOOLS = r"<repo>\tools"
if TOOLS not in sys.path:
    sys.path.insert(0, TOOLS)

import trusted_gateway_config as t  # noqa: E402

try:
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
except ImportError:  # 3.10 上没有 cryptography 也允许跑（只用被拒路径）
    Ed25519PrivateKey = None

KID = "difftest-kid"
if Ed25519PrivateKey is not None:
    _priv = Ed25519PrivateKey.generate()
    _pub = _priv.public_key().public_bytes(
        serialization.Encoding.Raw, serialization.PublicFormat.Raw
    )
    KEYS = {KID: base64.urlsafe_b64encode(_pub).rstrip(b"=").decode()}
else:  # pragma: no cover
    _priv = None
    KEYS = {"x": "y"}


def b64(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


def make_token(**over):
    now = int(time.time())
    header = {"alg": "EdDSA", "typ": "MODEX-CLIENT-CONFIG", "kid": KID}
    claims = {
        "schema_version": 1,
        "purpose": "modex-client-config",
        "iss": "modex-license-v2",
        "aud": "modex-client-config",
        "edition": "intl",
        "gateway_profile": "intl-prod",
        "revision": 7,
        "iat": now,
        "nbf": now,
        "exp": now + 3600,
        "api_base_url": "https://api.example.org",
        "api_key_url": "https://api.example.org/key",
        "activation_url": "https://api.example.org/act",
    }
    claims.update(over)
    eh = b64(json.dumps(header, separators=(",", ":")).encode())
    ep = b64(json.dumps(claims, separators=(",", ":")).encode())
    sig = b64(_priv.sign((eh + "." + ep).encode()))
    return eh + "." + ep + "." + sig


VALID = make_token() if _priv is not None else "a.b.c"


def call(fn, *args, **kwargs):
    try:
        return ("ok", repr(fn(*args, **kwargs)))
    except BaseException as exc:  # noqa: BLE001
        return ("raise", type(exc).__name__, str(exc))


def suite():
    cases = []
    for base in [
        "http://127.0.0.1:8756", "http://127.0.0.2:8756", "http://localhost:8756",
        "http://LOCALHOST:8756", "http://[::1]:8756", "http://[::ffff:8.8.8.8]:8756",
        "http://evil.com", "https://10.0.0.1", "http://127.0.0.1.evil.com",
        "http://localhost.evil.com", "127.0.0.1:8756", "ftp://127.0.0.1:8756",
        "http://user:pw@127.0.0.1:8756", "http://u@127.0.0.1:8756",
        "http://127.0.0.1:8756?x=1", "http://127.0.0.1:8756#f", "",
        "http://127.0.0.1", "http://127.0.0.1:1/api/v1", "  ",
        "http://0.0.0.0:1", "http://2130706433:1", "http://0x7f000001:1",
    ]:
        cases.append(("backend_loopback_url", (base, "/v1/chat/completions")))
    for p in ["/v1/chat/completions", "v1/chat/completions", "", "/", "/v1/../x",
              "//evil.com/x", "/a b", "/v1/images/generations"]:
        cases.append(("backend_loopback_url", ("http://127.0.0.1:8756", p)))

    for base in ["https://api.example.org", "https://api.example.org/v1",
                 "https://api.example.org/v1/", "http://127.0.0.1:8756",
                 "", "  ", "https://api.example.org?x=1", "https://10.0.0.1",
                 "https://api.example.org/a?token=x", "https://API.Example.org"]:
        for p in ["/v1/chat/completions", "/other", "/v1/a b", "/v1//x"]:
            cases.append(("join_api_url", (base, p)))

    for cred in ["mxtp_" + "a" * 45, "mxcp_" + "b" * 45, "short", "mxtp_" + "a" * 20,
                 "mxtp_" + "a" * 39, "mxtp_" + "a" * 81, "MXTp_" + "a" * 45, ""]:
        for port in ["8756", "0", "65536", "abc", "", " 8", "0042"]:
            cases.append(("local_model_proxy_url", ("/v1/chat/completions", cred, port)))

    for tok in ["", "a.b", "a.b.c", "a.b.c.d", None, 123, "YQ==.e30.x",
                "not base64!!.e30.x", VALID]:
        cases.append(("verify_signed_config", (tok,)))

    for path in ["/v1/chat/completions", "/v1/images/generations"]:
        for snap in [None, {"signed_config": VALID}, {"signed_config": ""}, {}]:
            cases.append(("api_url", (path, snap)))
    return cases


ENV_SETS = [
    {},
    {"MODEX_SIGNED_GATEWAY_CONFIG": VALID},
    {"MODEX_LOCAL_MODEL_PROXY_PORT": "8756"},
    {"MODEX_SIGNED_GATEWAY_CONFIG": "a.b.c"},
]

BASE_ENV = ("MODEX_SIGNED_GATEWAY_CONFIG", "MODEX_LOCAL_MODEL_PROXY_PORT",
            "MODEX_SIGNED_GATEWAY_CACHE")


def main():
    results = []
    for envset in ENV_SETS:
        for key in BASE_ENV:
            os.environ.pop(key, None)
        os.environ.update(envset)
        if "local_model_proxy_url" in dir(t):
            pass
        for name, args in suite():
            if name == "local_model_proxy_url":
                path, cred, port = args
                os.environ["MODEX_LOCAL_MODEL_PROXY_PORT"] = port
                out = call(t.local_model_proxy_url, path, cred)
            else:
                out = call(getattr(t, name), *args)
            results.append((tuple(sorted(envset.items())), name, repr(args), out))
    os.environ.pop("MODEX_LOCAL_MODEL_PROXY_PORT", None)
    for key in BASE_ENV:
        os.environ.pop(key, None)

    payload = {
        "module": t.__file__,
        "python": sys.version.split()[0],
        "keys": sorted(KEYS),
        "results": results,
    }
    out_path = sys.argv[1]
    with open(out_path, "w", encoding="utf-8") as fh:
        json.dump(payload, fh, ensure_ascii=False, indent=1)
    print(f"wrote {out_path}: {len(results)} cases, module={t.__file__}")


if __name__ == "__main__":
    main()
