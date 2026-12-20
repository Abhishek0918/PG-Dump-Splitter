# Third-party software in PGSplit 2.2.0

The separate browser edition on GitHub Pages uses the unmodified Pyodide
314.0.8 runtime (MPL-2.0) and CPython 3.14.2. See the [runtime source](https://github.com/pyodide/pyodide/tree/314.0.8)
and [browser notices](https://abhishek0918.github.io/PG-Dump-Splitter/app/THIRD-PARTY.txt).

Apache-2.0 covers original PGSplit code. Each dependency retains its own terms.
The Linux image contains /app/LICENSE and /app/THIRD-PARTY.txt. The latter is
generated from installed packages during the build and accompanies the release.

* The browser bundle includes React, React DOM, Scheduler, React Router,
  React Router DOM, cookie and set-cookie-parser under MIT. Lucide React
  includes ISC and MIT notices for Lucide and Feather icons. The frontend
  notices also cover type packages. Build tooling stays outside the runtime
  bundle. The npm lock also includes BSD-3-Clause, Apache-2.0 and CC-BY-4.0
  (caniuse-lite browser data, https://github.com/browserslist/caniuse-lite).
* Python packages include MIT, BSD, ISC, Apache-2.0 and PSF terms.
  Certifi and its CA bundle remain under MPL-2.0. Obtain the unmodified
  corresponding source from the exact PyPI release linked in the inventory.
  CPython retains its license and incorporated notices. See pip's bundled
  dependency list at https://github.com/pypa/pip/tree/main/src/pip/_vendor.
* Debian system tools and libraries are separate works under their own
  licenses, including GPL and LGPL. Consult /usr/share/doc/PACKAGE/copyright
  and /usr/share/common-licenses inside the image. The inventory links each
  installed package to its versioned Debian source archive, including Debian
  patches and build instructions. Preserve these notices and source access
  if redistributing the image.
* The optional HTTPS deployment pulls Caddy separately (Apache-2.0).
  Caddy, PostgreSQL, Playwright browsers and GitHub Actions are not shipped
  in the application image.
