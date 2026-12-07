# Third-party VPN engines

Centrio installers include two unmodified third-party programs that run as
separate processes. Each one keeps its own license; Centrio's license does not
apply to them. The full license text of each engine ships next to its binary
in `resources/engines/<engine>/LICENSE`.

| Engine | Version | License | Source code |
|---|---|---|---|
| sing-box | 1.11.4 | GPL-3.0-or-later | https://github.com/SagerNet/sing-box/tree/v1.11.4 |
| Xray-core | 26.3.27 | MPL-2.0 | https://github.com/XTLS/Xray-core/tree/v26.3.27 |

The binaries are the official release builds from the links above, verified by
SHA-256 in `scripts/download-engines.js`. The complete corresponding source
code is available at the same links. On request, Centrio will provide a copy of
that source for at least three years after the last installer that ships it:
write to support via https://centrio.me.
