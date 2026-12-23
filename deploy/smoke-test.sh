#!/bin/sh
# Checks a running World Maps server: addresses, redirects, compression and security headers.
#   deploy/smoke-test.sh                       builds the image, runs it on port 8089 and checks it
#   deploy/smoke-test.sh http://host:8080      checks a server that is already running
# Cloud Build runs the second form against the new image before it is pushed (cloudbuild.yaml).
set -u
BASE="${1:-}"
if [ -z "$BASE" ]; then
  cd "$(dirname "$0")/.." || exit 1
  docker build -q -t worldmaps-smoke . >/dev/null || { echo "docker build failed"; exit 1; }
  docker rm -f worldmaps-smoke >/dev/null 2>&1
  docker run -d --rm --name worldmaps-smoke -p 8089:8080 worldmaps-smoke >/dev/null || exit 1
  trap 'docker rm -f worldmaps-smoke >/dev/null 2>&1' EXIT
  BASE=http://localhost:8089
fi
for i in 1 2 3 4 5 6 7 8 9 10; do curl -s -o /dev/null "$BASE/" && break; sleep 1; done

fails=0; passed=0
ok() { passed=$((passed + 1)); }
bad() { echo "  FAIL $1"; fails=$((fails + 1)); }
# status <path> <expected code> [extra curl args…]
status() {
  p="$1"; want="$2"; shift 2
  got=$(curl -s -o /dev/null -w '%{http_code}' "$@" "$BASE$p")
  [ "$got" = "$want" ] && ok || bad "$p: HTTP $got, expected $want"
}
# header <path> <header name> <text it must contain> [extra curl args…]
header() {
  p="$1"; name="$2"; want="$3"; shift 3
  v=$(curl -s -o /dev/null -D - "$@" "$BASE$p" | tr -d '\r' | grep -i "^$name:" | head -1)
  case "$v" in *"$want"*) ok ;; *) bad "$p: header $name is \"$v\", expected \"$want\"" ;; esac
}

# Addresses
status / 200
status /companies 200
status /mountains 200
status /sitemap.xml 200
status /robots.txt 200
status /llms.txt 200
status /no-such-map 404
status /companies.html 301
status /index.html 301
status /companies/ 301
# nginx refuses a path that climbs out of the site (400).
status /../etc/passwd 400 --path-as-is
status /.git/config 404
header /companies.html Location /companies
header / Location https://worldmaps.site/ -H 'Host: www.worldmaps.site'
status / 301 -H 'Host: www.worldmaps.site'
# Only GET and HEAD
status / 405 -X POST
status / 405 -X PUT
status / 405 -X DELETE
status / 200 -I

# Compression: Brotli when the browser takes it, else gzip, else none; Vary so caches keep them apart.
header /companies Content-Encoding br -H 'Accept-Encoding: gzip, deflate, br'
header /companies Content-Encoding gzip -H 'Accept-Encoding: gzip'
header /companies Vary Accept-Encoding -H 'Accept-Encoding: gzip, br'
v=$(curl -s -o /dev/null -D - "$BASE/companies" | tr -d '\r' | grep -i '^content-encoding:')
[ -z "$v" ] && ok || bad "/companies without Accept-Encoding is sent as \"$v\""
br=$(curl -s -o /dev/null -w '%{size_download}' -H 'Accept-Encoding: br' "$BASE/companies")
gz=$(curl -s -o /dev/null -w '%{size_download}' -H 'Accept-Encoding: gzip' "$BASE/companies")
[ "$br" -gt 0 ] && [ "$br" -lt "$gz" ] && ok || bad "Brotli ($br B) is not smaller than gzip ($gz B)"
# The Brotli copy is the same page (curl decodes it when it supports Brotli).
if curl -V | grep -qi brotli; then
  curl -s --compressed -H 'Accept-Encoding: br' "$BASE/companies" | tail -c 200 | grep -q '</html>' && ok || bad "/companies: the Brotli copy does not decode to the page"
fi

# Security headers, on pages and on errors
for p in / /companies /no-such-map; do
  header "$p" Strict-Transport-Security "max-age=31536000"
  header "$p" X-Content-Type-Options nosniff
  header "$p" X-Frame-Options SAMEORIGIN
  header "$p" Referrer-Policy strict-origin-when-cross-origin
  header "$p" Permissions-Policy "camera=()"
  header "$p" Cross-Origin-Opener-Policy same-origin-allow-popups
done
header /companies Cache-Control "max-age=300"
v=$(curl -s -o /dev/null -D - "$BASE/" | tr -d '\r' | grep -i '^server:')
case "$v" in *[0-9].[0-9]*) bad "the Server header shows a version: $v" ;; *) ok ;; esac
# Every page has its Content-Security-Policy, and links use the short addresses.
curl -s --compressed "$BASE/companies" | grep -q 'http-equiv="Content-Security-Policy"' && ok || bad "/companies has no Content-Security-Policy"
curl -s --compressed "$BASE/" | grep -q 'href="[a-z0-9-]*\.html' && bad "the home page still links to .html file names" || ok

echo "$passed passed, $fails failed"
[ "$fails" -eq 0 ]
