"""License-signed gateway policy, usable by isolated workspace tools.

The environment carries a signed token and an optional local cache location.
The cache location grants no trust: unsigned URL, issuer and public-key
overrides are deliberately not supported.

���件背景（重要，别被同目录的 .pyc 弄糊涂）
----------------------------------------
同目录下同时存在 ``trusted_gateway_config.pyc`` 与 ``trusted_gateway_config.py``，
两者的导入优先级如下（Python 3 的 ``importlib._bootstrap_external.FileFinder``
按 ``path_hook`` 顺序依次尝试：扩展模块 → **源码 .py** → 字节码 .pyc）：

* ``.../tools/`` 在 ``sys.path`` 上时，**本文件（.py）优先**，``.pyc`` 不会被加载。
  所以 3.11 运行时在 tools/ 目录里拿到的也是这份源码，不是 .pyc。
* ``.pyc`` 是 CPython **3.11** 字节码（magic ``0x0a0d0da7``）。它仍被原样保留，
  但只在**没有同名 .py 的其它目录**里生效，例如 ``assets/scripts/`` 与宿主投放到
  工作区的 ``_utils/`` —— ``gpt_image.py`` 就是从那两处的 ``.pyc`` 导入的，
  它用到的 ``https_connection`` 等代理传输函数不在本文件的移植范围内。
* 因此本文件只实现 3 个 vision 脚本实际 import 的 4 个函数所需的最小闭包：
  ``verified_tls_context`` / ``local_model_proxy_url`` / ``api_url`` /
  ``backend_loopback_url``，外加它们依赖的验签与 URL 规范化内部件。
  **不要**把本文件复制进 ``_utils/``，否则会遮住那份完整实现的 ``.pyc``。

实现约束：只用标准库，零第三方依赖（Ed25519 验签为 RFC 8032 的纯 Python 实现，
不依赖 ``cryptography``）。行为与 ``.pyc`` 逐项对齐，见
``test/python/test_trusted_gateway_config.py`` 的一致性对照。
"""
from __future__ import annotations

import base64
import hashlib
import http.client
import ipaddress
import json
import os
import re
import ssl
import stat
import sys
import threading
import time
from pathlib import Path
from urllib.parse import parse_qsl, urlsplit, urlunsplit

MAX_TOKEN_BYTES = 32768
MAX_TTL = 259200
DEFAULT_GATEWAY_PROFILE = "intl-prod"
SIGNING_KEYS = {"intl-license-2026-08-a": "VkVR4XBZ76q11dd-mx-XdEJcWJ08fqb7KcTm0UtM0HE"}

_FIELDS = frozenset({
    "schema_version", "purpose", "iss", "aud", "edition", "gateway_profile",
    "revision", "iat", "nbf", "exp",
    "api_base_url", "api_key_url", "activation_url",
})
_URL_FIELDS = ("api_base_url", "api_key_url", "activation_url")


class GatewayConfigError(ValueError):
    """签名配置/网关路由不可用时抛出；调用方必须当成"没审成"，不能当成通过。"""


# ── Ed25519 验签（RFC 8032 §5.1.7，纯 Python） ────────────────────────────────
# 为什么要自己写：验签是这个模块的安全根基。少了它，配置里的 api_base_url 就
# 可被任意伪造，等于把凭据交给攻击者选的域名。cryptography 是第三方依赖，
# 本模块要求零依赖，所以按 RFC 8032 实现（约 40 行），并用 cryptography 做对照测试。

_ED_P = 2 ** 255 - 19
_ED_L = 2 ** 252 + 27742317777372353535851937790883648493
_ED_D = -121665 * pow(121666, _ED_P - 2, _ED_P) % _ED_P
_ED_SQRT_M1 = pow(2, (_ED_P - 1) // 4, _ED_P)
_ED_IDENTITY = (0, 1, 1, 0)


def _ed_recover_x(y: int, sign: int) -> int:
    if y >= _ED_P:
        raise ValueError("bad y")
    x2 = (y * y - 1) * pow(_ED_D * y * y + 1, _ED_P - 2, _ED_P) % _ED_P
    if x2 == 0:
        if sign:
            raise ValueError("bad sign")
        return 0
    x = pow(x2, (_ED_P + 3) // 8, _ED_P)
    if (x * x - x2) % _ED_P != 0:
        x = x * _ED_SQRT_M1 % _ED_P
    if (x * x - x2) % _ED_P != 0:
        raise ValueError("not on curve")
    if (x & 1) != sign:
        x = _ED_P - x
    return x


def _ed_add(p, q):
    """扩展扭曲爱德华坐标 (X, Y, Z, T) 加法，无需求逆。"""
    x1, y1, z1, t1 = p
    x2, y2, z2, t2 = q
    a = (y1 - x1) * (y2 - x2) % _ED_P
    b = (y1 + x1) * (y2 + x2) % _ED_P
    c = t1 * 2 * _ED_D * t2 % _ED_P
    d = z1 * 2 * z2 % _ED_P
    e, f, g, h = b - a, d - c, d + c, b + a
    return (e * f % _ED_P, g * h % _ED_P, f * g % _ED_P, e * h % _ED_P)


def _ed_mul(scalar: int, point):
    result = _ED_IDENTITY
    while scalar > 0:
        if scalar & 1:
            result = _ed_add(result, point)
        point = _ed_add(point, point)
        scalar >>= 1
    return result


def _ed_decode_point(raw: bytes):
    if len(raw) != 32:
        raise ValueError("bad point length")
    y = int.from_bytes(raw, "little") & ((1 << 255) - 1)
    sign = raw[31] >> 7
    x = _ed_recover_x(y, sign)
    return (x, y, 1, x * y % _ED_P)


def _ed_same_point(p, q) -> bool:
    x1, y1, z1, _ = p
    x2, y2, z2, _ = q
    return (x1 * z2 - x2 * z1) % _ED_P == 0 and (y1 * z2 - y2 * z1) % _ED_P == 0


_ED_BASE = _ed_decode_point(bytes([0x58]) + b"\x66" * 31)


def _ed25519_verify(public: bytes, signature: bytes, message: bytes) -> None:
    """验签失败抛 ValueError；成功返回 None。"""
    if len(public) != 32 or len(signature) != 64:
        raise ValueError("bad signature length")
    a_point = _ed_decode_point(public)
    r_point = _ed_decode_point(signature[:32])
    s = int.from_bytes(signature[32:], "little")
    if s >= _ED_L:
        raise ValueError("bad scalar")
    h = int.from_bytes(
        hashlib.sha512(signature[:32] + public + message).digest(), "little"
    ) % _ED_L
    if not _ed_same_point(_ed_mul(s, _ED_BASE), _ed_add(r_point, _ed_mul(h, a_point))):
        raise ValueError("signature mismatch")


def _decode(value):
    """严格 base64url 解码：必须无 padding、且是规范编码（否则不同串可解出同字节）。"""
    if not value or not re.fullmatch(r"[A-Za-z0-9_-]+", value):
        raise GatewayConfigError("签名配置编码无效")
    try:
        result = base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))
        if base64.urlsafe_b64encode(result).rstrip(b"=").decode() != value:
            raise ValueError("noncanonical")
    except Exception as exc:
        raise GatewayConfigError("签名配置编码无效") from exc
    return result


def strict_object(raw):
    """JSON 解析：拒绝重复键与非标准常量（NaN/Infinity），顶层必须是对象。"""
    def pairs(items):
        result = {}
        for key, value in items:
            if key in result:
                raise ValueError("duplicate")
            result[key] = value
        return result

    def reject_constant(_):
        raise ValueError("constant")

    try:
        obj = json.loads(
            raw.decode("utf-8"),
            object_pairs_hook=pairs,
            parse_constant=reject_constant,
        )
        if not isinstance(obj, dict):
            raise ValueError("object required")
        return obj
    except Exception as exc:
        raise GatewayConfigError("签名配置格式无效") from exc


def normalize_url(value: str, *, api: bool = False) -> str:
    """Public HTTPS origin/path only; no userinfo, IP, ambiguous path or redirects."""
    if not isinstance(value, str) or not value or len(value) > 2048:
        raise GatewayConfigError("配置链接无效")
    if any(ord(c) < 33 or ord(c) > 126 for c in value) or "\\" in value:
        raise GatewayConfigError("配置链接包含不安全字符")
    try:
        p = urlsplit(value)
        host = p.hostname or ""
        if (
            p.scheme != "https"
            or p.username is not None
            or p.password is not None
            or p.port not in (None, 443)
            or not host
            or p.fragment
            or host.endswith(".")
        ):
            raise ValueError("origin")
        if (
            "." not in host
            or len(host) > 253
            or host.split(".")[-1].isdigit()
            or host.split(".")[-1] in {
                "invalid", "local", "lan", "test", "onion", "example",
                "internal", "home", "localhost",
            }
        ):
            raise ValueError("public hostname required")
        if any(
            not re.fullmatch(r"[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?", part)
            for part in host.split(".")
        ):
            raise ValueError("hostname")
        try:
            ipaddress.ip_address(host)
        except ValueError:
            pass
        else:
            # 字面 IP（含 127.0.0.1 / ::1）一律拒绝：签名配置只允许公网 DNS 名。
            raise ValueError("IP forbidden")
        if re.fullmatch(
            r"(?:0x[0-9a-f]*|[0-9]+)(?:\.(?:0x[0-9a-f]*|[0-9]+))*", host, re.I
        ):
            raise ValueError("numeric host")
        if "%" in p.path or "//" in p.path or any(
            part in (".", "..") for part in p.path.split("/")
        ):
            raise ValueError("ambiguous path")
        if api and p.query:
            raise ValueError("API query forbidden")
        if re.search(r"%(?:0[0-9a-f]|1[0-9a-f]|7f)", p.query, re.I):
            raise ValueError("query control")
        if "#" in value or re.search(r"%(?![0-9A-Fa-f]{2})", value):
            raise ValueError("fragment or encoding")
        if api and "?" in value:
            raise ValueError("API query forbidden")
        if p.query:
            names = set()
            forbidden = {
                "passwd", "codeverifier", "apikey", "signature", "pwd",
                "refreshtoken", "idtoken", "clientsecret", "sig", "accesstoken",
                "code", "key", "auth", "secret", "licensekey", "password",
                "token", "session", "sessionid", "authorization",
            }
            for name, item in parse_qsl(
                p.query, keep_blank_values=True, strict_parsing=True, max_num_fields=20
            ):
                normalized = re.sub(r"[-_]", "", name).lower()
                if (
                    normalized in names
                    or normalized in forbidden
                    or any(m in normalized for m in ("password", "secret", "token", "apikey"))
                    or not re.fullmatch(r"[A-Za-z][A-Za-z0-9_-]{0,63}", name)
                    or any(ord(c) < 32 or ord(c) == 127 for c in item)
                ):
                    raise ValueError("unsafe query")
                names.add(normalized)
        return urlunsplit((
            "https",
            host.lower(),
            p.path.rstrip("/") if api else p.path,
            p.query,
            "",
        ))
    except (ValueError, TypeError) as exc:
        raise GatewayConfigError(
            "仅允许 HTTPS 公网域名及安全路径，不能包含凭据、IP 或非 443 端口"
        ) from exc


def verify_signed_config(
    token: str,
    *,
    signing_keys=None,
    issuer="modex-license-v2",
    edition="intl",
    gateway_profile=DEFAULT_GATEWAY_PROFILE,
    now=None,
    verify_time=True,
):
    if not (
        isinstance(token, str)
        and len(token) <= MAX_TOKEN_BYTES
        and token.count(".") == 2
    ):
        raise GatewayConfigError("License 签名配置缺失或格式无效")
    encoded_header, encoded_payload, encoded_signature = token.split(".")

    header = strict_object(_decode(encoded_header))
    if set(header) != {"alg", "typ", "kid"} or header.get("alg") != "EdDSA" or header.get(
        "typ"
    ) != "MODEX-CLIENT-CONFIG":
        raise GatewayConfigError("License 配置签名类型无效")

    keys = SIGNING_KEYS if signing_keys is None else signing_keys
    key = keys.get(header.get("kid")) if isinstance(header.get("kid"), str) else None
    try:
        if not key:
            raise ValueError("unknown signing key")
        _ed25519_verify(
            _decode(key),
            _decode(encoded_signature),
            (encoded_header + "." + encoded_payload).encode("ascii"),
        )
    except Exception as exc:
        raise GatewayConfigError("License 配置签名验证失败") from exc

    claims = strict_object(_decode(encoded_payload))
    if (
        set(claims) != _FIELDS
        or type(claims.get("schema_version")) is not int
        or claims["schema_version"] != 1
        or claims.get("purpose") != "modex-client-config"
        or claims.get("iss") != issuer
        or claims.get("aud") != "modex-client-config"
        or claims.get("edition") != edition
        or claims.get("gateway_profile") != gateway_profile
    ):
        raise GatewayConfigError("License 配置不适用于此客户端")
    if any(type(claims.get(k)) is not int for k in ("revision", "iat", "nbf", "exp")):
        raise GatewayConfigError("License 配置版本或时间无效")
    if not (
        0 <= claims["revision"] <= 9007199254740991
        and claims["iat"] > 0
        and claims["nbf"] == claims["iat"]
        and 0 < claims["exp"] - claims["iat"] <= MAX_TTL
    ):
        raise GatewayConfigError("License 配置有效期无效")
    if verify_time:
        stamp = time.time() if now is None else now
        if claims["iat"] > stamp + 300 or claims["exp"] <= stamp:
            raise GatewayConfigError("License 配置尚未生效或已经过期，请刷新配置")
    for field in _URL_FIELDS:
        normalized = normalize_url(claims[field], api=field == "api_base_url")
        if normalized != claims[field]:
            raise GatewayConfigError("License 配置链接未规范化")
    return dict(claims)


def verified_tls_context() -> ssl.SSLContext:
    """System PKI without environment-supplied roots or TLS key logging.

    Do not call load_default_certs/set_default_verify_paths here: OpenSSL reads
    SSL_CERT_FILE/DIR even with Python -I. Never mutate os.environ temporarily;
    other requests and child launches may run concurrently.
    """
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    context.minimum_version = ssl.TLSVersion.TLSv1_2
    if sys.platform == "win32":
        roots = bytearray()
        for store in ("CA", "ROOT"):
            for certificate, encoding, trust in ssl.enum_certificates(store):
                if encoding == "x509_asn" and (
                    trust is True or ssl.Purpose.SERVER_AUTH.oid in trust
                ):
                    roots.extend(certificate)
        if roots:
            context.load_verify_locations(cadata=bytes(roots))
    else:
        paths = ssl.get_default_verify_paths()
        cafile = paths.openssl_cafile
        capath = paths.openssl_capath
        cafile = cafile if cafile and os.path.isabs(cafile) and os.path.isfile(cafile) else None
        capath = capath if capath and os.path.isabs(capath) and os.path.isdir(capath) else None
        if cafile or capath:
            context.load_verify_locations(cafile, capath)
    return context


def local_model_proxy_url(path: str, credential: str) -> str:
    """Only short tool tickets may use this fixed loopback route.

    The backend, not the child, verifies the selected payer's upstream policy.
    Native account tickets do not require a legacy License gateway document.
    Never fall back to sending an expired/malformed local ticket to a provider.
    """
    routes = {
        "/v1/chat/completions": "/api/internal/model-tools/chat/completions",
        "/v1/images/generations": "/api/internal/model-tools/images/generations",
    }
    if not (isinstance(credential, str) and re.fullmatch(r"mxtp_[A-Za-z0-9_-]{40,80}", credential)):
        raise GatewayConfigError("本机工具调用票据无效")
    raw_port = os.environ.get("MODEX_LOCAL_MODEL_PROXY_PORT", "")
    if not (
        re.fullmatch(r"[0-9]{1,5}", raw_port)
        and 1 <= int(raw_port) <= 65535
        and path in routes
    ):
        raise GatewayConfigError("本机模型代理不可用，请重新启动当前任务")
    return f"http://127.0.0.1:{int(raw_port)}{routes[path]}"


def backend_loopback_url(api_base: str, path: str) -> str | None:
    """Resolve a model URL from a backend-provided loopback base, or None.

    Account mode can hand a child tool a per-user provider credential together
    with an explicit loopback base, instead of a short ``mxtp_`` ticket.  That
    mode carries no signed License gateway document, so deriving the URL from
    the signed config fails ("签名配置缺失") even though the call is ready.

    Only loopback is accepted: an environment variable must never be able to
    redirect a real credential to an outside host.  A non-loopback or malformed
    base returns None so the caller keeps its existing signed-gateway path.
    """
    if not (isinstance(api_base, str) and api_base and isinstance(path, str)):
        return None
    try:
        parsed = urlsplit(api_base)
    except ValueError:
        return None
    if (
        parsed.scheme != "http"
        or parsed.hostname not in ("127.0.0.1", "localhost")
        or parsed.query
        or parsed.fragment
        or parsed.username
        or parsed.password
    ):
        return None
    suffix = path if path.startswith("/") else "/" + path
    if suffix.startswith("/v1/"):
        suffix = suffix[len("/v1"):]
    if not re.fullmatch(r"(?:/[A-Za-z0-9._-]+)+", suffix):
        return None
    return urlunsplit((
        "http",
        parsed.netloc,
        parsed.path.rstrip("/") + suffix,
        "",
        "",
    ))


def join_api_url(base: str, path: str) -> str:
    base = normalize_url(base, api=True)
    if not (
        isinstance(path, str)
        and path.startswith("/v1/")
        and not any(c in path for c in ("?", "#", "%", "\\"))
        and "//" not in path
        and not any(part in (".", "..") for part in path.split("/"))
        and not any(ord(c) < 33 or ord(c) > 126 for c in path)
    ):
        raise GatewayConfigError("模型接口路径无效")
    return base + (path[3:] if urlsplit(base).path.endswith("/v1") else path)


_high_water_mark = None
_snapshot_lock = threading.Lock()


def _water_mark(claims):
    return (claims["revision"], claims["iat"], *(claims[f] for f in _URL_FIELDS))


def _require_progress(candidate, previous):
    if candidate[0] < previous[0] or (
        candidate[0] == previous[0]
        and (candidate[1] < previous[1] or candidate[2:] != previous[2:])
    ):
        raise GatewayConfigError("License 配置版本回退，请刷新配置")


def _is_plain_file(info) -> bool:
    return stat.S_ISREG(info.st_mode) and not (
        getattr(info, "st_file_attributes", 0)
        & getattr(stat, "FILE_ATTRIBUTE_REPARSE_POINT", 1024)
    )


def _open_cache_file(path: str):
    if os.name != "nt":
        return os.open(
            path,
            os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0),
        )
    import ctypes
    import msvcrt
    from ctypes import wintypes

    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    create_file = kernel.CreateFileW
    create_file.argtypes = (
        wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD,
        wintypes.LPVOID, wintypes.DWORD, wintypes.DWORD, wintypes.HANDLE,
    )
    create_file.restype = wintypes.HANDLE
    close_handle = kernel.CloseHandle
    close_handle.argtypes = (wintypes.HANDLE,)
    close_handle.restype = wintypes.BOOL
    handle = create_file(
        path, 0x80000000, 7, None, 3, 0x200000, None,
    )
    if handle == ctypes.c_void_p(-1).value:
        raise OSError("签名配置缓存无法读取")
    try:
        return msvcrt.open_osfhandle(handle, os.O_RDONLY | os.O_BINARY)
    except BaseException:
        close_handle(handle)
        raise


def _read_cached_token(path: str) -> str:
    if not path or len(path) > 4096 or not os.path.isabs(path) or "\x00" in path:
        raise GatewayConfigError("签名配置缓存路径无效")
    if os.name == "nt" and path.startswith(("\\\\", "//")):
        raise GatewayConfigError("签名配置缓存必须是本地文件")
    location = Path(os.path.abspath(path))
    for parent in location.parents:
        info = parent.lstat()
        if not stat.S_ISDIR(info.st_mode) or (
            getattr(info, "st_file_attributes", 0) & 1024
        ):
            raise GatewayConfigError("签名配置缓存路径无效")
    before = location.lstat()
    if not (
        _is_plain_file(before) and 0 < before.st_size <= MAX_TOKEN_BYTES
    ):
        raise GatewayConfigError("签名配置缓存文件无效")
    fd = _open_cache_file(str(location))
    with os.fdopen(fd, "rb", buffering=0) as stream:
        opened = os.fstat(stream.fileno())
        if not (
            _is_plain_file(opened)
            and os.path.samestat(before, opened)
            and 0 < opened.st_size <= MAX_TOKEN_BYTES
        ):
            raise GatewayConfigError("签名配置缓存文件已变化")
        raw = stream.read(MAX_TOKEN_BYTES + 1)
        if len(raw) > MAX_TOKEN_BYTES or os.fstat(stream.fileno()).st_size > MAX_TOKEN_BYTES:
            raise GatewayConfigError("签名配置缓存过大")
    return raw.decode("ascii")


def get_config_snapshot():
    token = os.environ.get("MODEX_SIGNED_GATEWAY_CONFIG", "")
    with _snapshot_lock:
        inherited = verify_signed_config(token, verify_time=False)
        inherited_mark = _water_mark(inherited)
        if _high_water_mark is None or inherited_mark[0] > _high_water_mark[0] or (
            inherited_mark[0] == _high_water_mark[0]
            and inherited_mark[1] >= _high_water_mark[1]
            and inherited_mark[2:] == _high_water_mark[2:]
        ):
            globals()["_high_water_mark"] = inherited_mark
        path = os.environ.get("MODEX_SIGNED_GATEWAY_CACHE", "")
        if path:
            # 缓存只降低延迟，不授予信任；读失败就退回环境变量里的令牌。
            for _ in range(2):
                try:
                    cached_token = _read_cached_token(path)
                    cached = verify_signed_config(cached_token)
                    cached_mark = _water_mark(cached)
                    _require_progress(cached_mark, inherited_mark)
                    _require_progress(cached_mark, _high_water_mark)
                    globals()["_high_water_mark"] = cached_mark
                    return {**cached, "signed_config": cached_token}
                except (OSError, ValueError, UnicodeError):
                    continue
        claims = verify_signed_config(token)
        _require_progress(inherited_mark, _high_water_mark)
        return {**claims, "signed_config": token}


def get_api_base_url() -> str:
    return get_config_snapshot()["api_base_url"]


def api_url(path: str, snapshot=None) -> str:
    if snapshot is None:
        current = get_config_snapshot()
    else:
        current = verify_signed_config(snapshot.get("signed_config", ""))
    return join_api_url(current["api_base_url"], path)
