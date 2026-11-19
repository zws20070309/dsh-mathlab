"""tools/trusted_gateway_config.py 的单元测试（标准库 unittest，不要 pytest）。

跑法：
    python -m unittest discover -s test/python -p "test_trusted_gateway_config.py" -v

覆盖点：
  * 4 个对外的函数（verified_tls_context / local_model_proxy_url / api_url /
    backend_loopback_url）的正常与边界用例；
  * 8 种非 loopback 输入全部被拒（None），这是安全边界，不是形式；
  * verified_tls_context 调用前后 os.environ 完全一致（它不许改环境变量）；
  * 纯 Python Ed25519 验签与 cryptography 的对照（有效签名通过、篡改签名被拒）；
  * 无网络：本模块不发起任何请求（静态断言 + 运行时无 socket 连接）。
"""
from __future__ import annotations

import base64
import importlib.util
import os
import socket
import ssl
import sys
import tempfile
import time
import unittest
from pathlib import Path

TOOLS = Path(__file__).resolve().parents[2] / "tools"
MODULE_PATH = TOOLS / "trusted_gateway_config.py"
PYC_PATH = TOOLS / "trusted_gateway_config.pyc"

if str(TOOLS) not in sys.path:
    sys.path.insert(0, str(TOOLS))

import trusted_gateway_config as tgc  # noqa: E402

# 8 种必须被拒的非 loopback / 畸形 base —— 顺序无关，全部断言返回 None
NON_LOOPBACK_BASES = [
    "http://evil.com",                  # 普通外网域名
    "https://10.0.0.1",                 # 私网 IP + 错 scheme
    "http://127.0.0.1.evil.com",        # 前缀伪装成 loopback 的外网域名
    "http://[::ffff:8.8.8.8]",          # IPv4-mapped IPv6 外网地址
    "http://192.168.1.10:8756",         # 局域网 IP
    "http://[::1]:8756",                # 真 IPv6 loopback：原实现也不接受（只认 127.0.0.1/localhost）
    "http://example.com@127.0.0.1:8756",  # userinfo 混淆
    "http://0.0.0.0:8756",              # 通配地址
]

ACCEPTED_LOOPBACK_BASES = [
    "http://127.0.0.1:8756",
    "http://localhost:8756",
    "http://127.0.0.1",
]


def _b64(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


def _ed25519_pair():
    """测试用固定密钥；cryptography 缺失时返回 None（相关用例跳过）。"""
    if importlib.util.find_spec("cryptography") is None:
        return None
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

    priv = Ed25519PrivateKey.from_private_bytes(bytes(range(32)))
    pub = priv.public_key().public_bytes(
        serialization.Encoding.Raw, serialization.PublicFormat.Raw
    )
    return priv, pub


class SignedToken:
    """用测试私钥拼一个结构合法的签名配置 token。"""

    kid = "unittest-kid"

    def __init__(self, priv, pub):
        self.priv = priv
        self.pub = pub

    @property
    def signing_keys(self):
        return {self.kid: _b64(self.pub)}

    def token(self, now=None, **over):
        import json

        now = int(time.time()) if now is None else now
        header = {"alg": "EdDSA", "typ": "MODEX-CLIENT-CONFIG", "kid": self.kid}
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
        eh = _b64(json.dumps(header, separators=(",", ":")).encode())
        ep = _b64(json.dumps(claims, separators=(",", ":")).encode())
        return eh + "." + ep + "." + _b64(self.priv.sign((eh + "." + ep).encode()))


class TempEnv:
    """保存/恢复指定环境变量，避免用例之间互相污染。"""

    KEYS = (
        "MODEX_SIGNED_GATEWAY_CONFIG",
        "MODEX_SIGNED_GATEWAY_CACHE",
        "MODEX_LOCAL_MODEL_PROXY_PORT",
        "SSL_CERT_FILE",
        "SSL_CERT_DIR",
    )

    def __enter__(self):
        self.saved = {k: os.environ.get(k) for k in self.KEYS}
        for k in self.KEYS:
            os.environ.pop(k, None)
        return self

    def __exit__(self, *exc):
        for k, v in self.saved.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
        return False


class TestBackendLoopbackUrl(unittest.TestCase):
    def test_rejects_eight_non_loopback_inputs(self):
        """安全边界：8 种非 loopback / 畸形 base 必须全部返回 None。"""
        for base in NON_LOOPBACK_BASES:
            with self.subTest(base=base):
                self.assertIsNone(
                    tgc.backend_loopback_url(base, "/v1/chat/completions"),
                    f"{base!r} 不是 loopback，必须返回 None",
                )

    def test_accepts_loopback(self):
        for base in ACCEPTED_LOOPBACK_BASES:
            with self.subTest(base=base):
                url = tgc.backend_loopback_url(base, "/v1/chat/completions")
                self.assertIsNotNone(url)
                self.assertTrue(url.startswith("http://"))
                self.assertIn("/chat/completions", url)

    def test_strips_v1_prefix(self):
        self.assertEqual(
            tgc.backend_loopback_url("http://127.0.0.1:8756", "/v1/chat/completions"),
            "http://127.0.0.1:8756/chat/completions",
        )

    def test_keeps_base_path(self):
        self.assertEqual(
            tgc.backend_loopback_url("http://127.0.0.1:1/api/v1", "/v1/chat/completions"),
            "http://127.0.0.1:1/api/v1/chat/completions",
        )

    def test_malformed_inputs_return_none(self):
        for base in ["", None, 123, "127.0.0.1:8756", "ftp://127.0.0.1:1",
                     "http://127.0.0.1:1?x=1", "http://127.0.0.1:1#f"]:
            with self.subTest(base=base):
                self.assertIsNone(tgc.backend_loopback_url(base, "/v1/chat/completions"))

    def test_malformed_paths_return_none(self):
        for path in ["", "/", "//evil.com/x", "/a b", "/%2e%2e/x"]:
            with self.subTest(path=path):
                self.assertIsNone(tgc.backend_loopback_url("http://127.0.0.1:1", path))


class TestVerifiedTlsContext(unittest.TestCase):
    def test_returns_ssl_context(self):
        ctx = tgc.verified_tls_context()
        self.assertIsInstance(ctx, ssl.SSLContext)
        self.assertEqual(ctx.verify_mode, ssl.CERT_REQUIRED)
        self.assertTrue(ctx.check_hostname)
        self.assertGreaterEqual(ctx.minimum_version, ssl.TLSVersion.TLSv1_2)

    def test_does_not_modify_environ(self):
        """不许临时改 os.environ：并发请求/子进程会看到被改过的值。"""
        with TempEnv():
            os.environ["SSL_CERT_FILE"] = str(TOOLS / "does-not-exist.pem")
            os.environ["SSL_CERT_DIR"] = str(TOOLS)
            before = dict(os.environ)
            snapshot = dict(os.environ)
            tgc.verified_tls_context()
            after = dict(os.environ)
        self.assertEqual(before, after, "verified_tls_context 修改了 os.environ")
        self.assertEqual(snapshot, after)

    def test_returns_fresh_context_each_call(self):
        self.assertIsNot(tgc.verified_tls_context(), tgc.verified_tls_context())

    def test_ignores_env_supplied_roots(self):
        """SSL_CERT_FILE 指向一个不存在的文件时也不能让 TLS context 构造失败。"""
        with TempEnv():
            os.environ["SSL_CERT_FILE"] = str(TOOLS / "nope.pem")
            os.environ["SSL_CERT_DIR"] = str(TOOLS / "nope-dir")
            ctx = tgc.verified_tls_context()
        self.assertIsInstance(ctx, ssl.SSLContext)


class TestLocalModelProxyUrl(unittest.TestCase):
    CRED = "mxtp_" + "a" * 45

    def test_builds_fixed_loopback_route(self):
        with TempEnv():
            os.environ["MODEX_LOCAL_MODEL_PROXY_PORT"] = "8756"
            self.assertEqual(
                tgc.local_model_proxy_url("/v1/chat/completions", self.CRED),
                "http://127.0.0.1:8756/api/internal/model-tools/chat/completions",
            )
            self.assertEqual(
                tgc.local_model_proxy_url("/v1/images/generations", self.CRED),
                "http://127.0.0.1:8756/api/internal/model-tools/images/generations",
            )

    def test_rejects_malformed_ticket(self):
        """票据不合格时必须抛错，绝不退化成把过期票据发给 provider。"""
        with TempEnv():
            os.environ["MODEX_LOCAL_MODEL_PROXY_PORT"] = "8756"
            for cred in ["", "short", "mxtp_" + "a" * 20, "mxcp_" + "a" * 45,
                         "MXTp_" + "a" * 45, "mxtp_" + "a" * 81, None]:
                with self.subTest(cred=cred):
                    with self.assertRaises(tgc.GatewayConfigError):
                        tgc.local_model_proxy_url("/v1/chat/completions", cred)

    def test_rejects_bad_port_or_unknown_route(self):
        for port in ["", "0", "65536", "abc", " 8", "8756\n"]:
            with self.subTest(port=port):
                with TempEnv():
                    os.environ["MODEX_LOCAL_MODEL_PROXY_PORT"] = port
                    with self.assertRaises(tgc.GatewayConfigError):
                        tgc.local_model_proxy_url("/v1/chat/completions", self.CRED)
        with TempEnv():
            os.environ["MODEX_LOCAL_MODEL_PROXY_PORT"] = "8756"
            with self.assertRaises(tgc.GatewayConfigError):
                tgc.local_model_proxy_url("/v1/other", self.CRED)

    def test_ticket_never_leaves_loopback(self):
        with TempEnv():
            os.environ["MODEX_LOCAL_MODEL_PROXY_PORT"] = "8756"
            url = tgc.local_model_proxy_url("/v1/chat/completions", self.CRED)
        self.assertTrue(url.startswith("http://127.0.0.1:8756/"))
        self.assertNotIn(self.CRED, url, "票据不应该出现在 URL 里")


class TestVerifySignedConfig(unittest.TestCase):
    def setUp(self):
        pair = _ed25519_pair()
        if pair is None:
            self.skipTest("cryptography 不可用")
        self.tok = SignedToken(*pair)

    def test_accepts_valid_token(self):
        now = int(time.time())
        claims = tgc.verify_signed_config(
            self.tok.token(now), signing_keys=self.tok.signing_keys, now=now
        )
        self.assertEqual(claims["revision"], 7)
        self.assertEqual(claims["api_base_url"], "https://api.example.org")

    def test_rejects_tampered_signature(self):
        now = int(time.time())
        token = self.tok.token(now)
        head, payload, sig = token.split(".")
        tampered = head + "." + payload + "." + _b64(b"\x00" * 64)
        with self.assertRaises(tgc.GatewayConfigError):
            tgc.verify_signed_config(
                tampered, signing_keys=self.tok.signing_keys, now=now
            )

    def test_rejects_unknown_key_id(self):
        now = int(time.time())
        with self.assertRaises(tgc.GatewayConfigError):
            tgc.verify_signed_config(
                self.tok.token(now), signing_keys={"other": "AAAA"}, now=now
            )

    def test_rejects_expired_and_wrong_issuer(self):
        now = int(time.time())
        with self.assertRaises(tgc.GatewayConfigError):
            tgc.verify_signed_config(
                self.tok.token(now - 7200), signing_keys=self.tok.signing_keys, now=now
            )
        with self.assertRaises(tgc.GatewayConfigError):
            tgc.verify_signed_config(
                self.tok.token(now, iss="evil"),
                signing_keys=self.tok.signing_keys,
                now=now,
            )

    def test_rejects_non_normalized_url(self):
        now = int(time.time())
        for url in ["https://api.example.org/", "http://api.example.org",
                    "https://127.0.0.1:8756"]:
            with self.subTest(url=url):
                with self.assertRaises(tgc.GatewayConfigError):
                    tgc.verify_signed_config(
                        self.tok.token(now, api_base_url=url),
                        signing_keys=self.tok.signing_keys,
                        now=now,
                    )

    def test_rejects_malformed_tokens(self):
        for token in ["", "a.b", "a.b.c", "a.b.c.d", None, 123, "YQ==.e30.x"]:
            with self.subTest(token=token):
                with self.assertRaises(tgc.GatewayConfigError):
                    tgc.verify_signed_config(token)

    def test_pure_python_ed25519_matches_cryptography(self):
        """自己的 RFC 8032 实现必须和 cryptography 得出同一结论。"""
        from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

        priv, pub = _ed25519_pair()
        message = b"header.payload"
        signature = priv.sign(message)
        tgc._ed25519_verify(pub, signature, message)  # 不抛 = 通过
        with self.assertRaises(ValueError):
            tgc._ed25519_verify(pub, signature, message + b"x")
        with self.assertRaises(ValueError):
            tgc._ed25519_verify(pub, signature[:-1] + b"\x00", message)
        # 反向：cryptography 也认可我们自己解的签名，说明不是"双方都错"
        Ed25519PublicKey.from_public_bytes(pub).verify(signature, message)


class TestApiUrl(unittest.TestCase):
    def setUp(self):
        pair = _ed25519_pair()
        if pair is None:
            self.skipTest("cryptography 不可用")
        self.tok = SignedToken(*pair)

    def test_builds_url_from_env_token(self):
        """走真实 env → get_config_snapshot → join_api_url 链路。

        不替换模块全局 SIGNING_KEYS（那会让被测代码和生产行为不一致）；
        改为在子进程里跑，用测试私钥当 SIGNING_KEYS 注入。
        """
        import subprocess

        token = self.tok.token()
        keys = dict(self.tok.signing_keys)
        script = (
            "import sys, os;"
            f"sys.path.insert(0, {str(TOOLS)!r});"
            "import trusted_gateway_config as t;"
            f"t.SIGNING_KEYS = {keys!r};"
            "os.environ['MODEX_SIGNED_GATEWAY_CONFIG'] = sys.argv[1];"
            "print(t.api_url('/v1/chat/completions'))"
        )
        out = subprocess.run(
            [sys.executable, "-c", script, token],
            capture_output=True, text=True, timeout=120,
        )
        self.assertEqual(out.returncode, 0, out.stderr)
        self.assertEqual(
            out.stdout.strip(), "https://api.example.org/v1/chat/completions"
        )

    def test_rejects_unsafe_path(self):
        with self.assertRaises(tgc.GatewayConfigError):
            tgc.join_api_url("https://api.example.org", "/other")
        for path in ["/v1/a b", "/v1//x", "/v1/../x", "/v1/x?y=1"]:
            with self.subTest(path=path):
                with self.assertRaises(tgc.GatewayConfigError):
                    tgc.join_api_url("https://api.example.org", path)

    def test_join_handles_v1_suffix(self):
        for base in ["https://api.example.org", "https://api.example.org/v1",
                     "https://api.example.org/v1/"]:
            with self.subTest(base=base):
                self.assertEqual(
                    tgc.join_api_url(base, "/v1/chat/completions"),
                    "https://api.example.org/v1/chat/completions",
                )

    def test_raises_without_config(self):
        with TempEnv():
            with self.assertRaises(tgc.GatewayConfigError):
                tgc.api_url("/v1/chat/completions")


class TestNormalizeUrl(unittest.TestCase):
    def test_public_https_only(self):
        self.assertEqual(
            tgc.normalize_url("https://example.org/v1/", api=True),
            "https://example.org/v1",
        )
        for value in ["http://example.org", "https://127.0.0.1", "https://localhost",
                      "https://api.example.org/a?token=1", "https://example.org/a b",
                      "", None]:
            with self.subTest(value=value):
                with self.assertRaises(tgc.GatewayConfigError):
                    tgc.normalize_url(value, api=True)


class TestNoNetwork(unittest.TestCase):
    def test_source_has_no_outbound_calls(self):
        source = MODULE_PATH.read_text(encoding="utf-8")
        for needle in ["urlopen(", "requests.", "httpx.", "socket.create_connection",
                       ".request(", ".getresponse(", "urllib.request.urlopen"]:
            with self.subTest(needle=needle):
                self.assertNotIn(needle, source,
                                 f"本模块不应发起网络请求，但出现了 {needle}")

    def test_functions_do_not_open_sockets(self):
        """调这几个函数时不允许有任何出站连接。"""
        calls: list[str] = []
        original = socket.socket.connect

        def guard(self, address):
            calls.append(repr(address))
            raise AssertionError(f"unexpected outbound connection to {address!r}")

        socket.socket.connect = guard
        try:
            with TempEnv():
                os.environ["MODEX_LOCAL_MODEL_PROXY_PORT"] = "8756"
                tgc.verified_tls_context()
                tgc.backend_loopback_url("http://127.0.0.1:8756", "/v1/chat/completions")
                tgc.local_model_proxy_url("/v1/chat/completions", "mxtp_" + "a" * 45)
                with self.assertRaises(tgc.GatewayConfigError):
                    tgc.api_url("/v1/chat/completions")
        finally:
            socket.socket.connect = original
        self.assertEqual(calls, [], "这些函数不应该发起任何网络连接")


class TestModuleLayout(unittest.TestCase):
    def test_source_wins_over_pyc(self):
        """同目录 .py 与 .pyc 并存时，导入到的是 .py。"""
        self.assertTrue(MODULE_PATH.is_file(), "tools/trusted_gateway_config.py 必须存在")
        self.assertTrue(PYC_PATH.is_file(), "原有 .pyc 必须保留（3.11 环境仍在用）")
        self.assertEqual(Path(tgc.__file__).resolve(), MODULE_PATH.resolve())


if __name__ == "__main__":
    unittest.main(verbosity=2)
