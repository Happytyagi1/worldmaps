# World Maps: the home page, the self-contained maps and the text pages for search engines
# (site/, made by npm run build), served by nginx on Cloud Run.
# Built and deployed by Cloud Build (see cloudbuild.yaml), after npm run build.
# Test the image locally with: deploy/smoke-test.sh

# 1. The pages, ready to serve.
FROM alpine:3.23 AS pages
RUN apk add --no-cache brotli
WORKDIR /pages
COPY *.html ./
COPY site/ ./
# The pages link to each other by file name (so they work when opened from disk). On the site,
# use the short addresses instead: / and /<map>. Links are not covered by the pages'
# Content-Security-Policy hashes, so this does not change them. Then compress every page once,
# with Brotli and gzip, so nginx never compresses a 5 MB page per request. Brotli level 10 is
# within 1% of level 11 and takes 40% less time.
RUN test -f index.html && test -f sitemap.xml && test -f 404.html \
 && sed -i -e 's#href="index\.html"#href="/"#g' \
           -e 's@href="\([a-z0-9-]*\)\.html\([#"]\)@href="/\1\2@g' *.html \
 && find . -type f \( -name '*.html' -o -name '*.xml' -o -name '*.txt' \) -exec gzip -9 -k {} + \
 && find . -type f \( -name '*.html' -o -name '*.xml' -o -name '*.txt' \) -print0 \
    | xargs -0 -P "$(nproc)" -n 8 brotli -q 10 -k

# 2. nginx (Alpine's own package, with its Brotli module), running as the unprivileged nginx user.
#    The pages belong to root, so the server cannot change them.
FROM alpine:3.23
RUN apk add --no-cache nginx nginx-mod-http-brotli \
 && rm -f /etc/nginx/http.d/default.conf
COPY deploy/nginx-main.conf /etc/nginx/nginx.conf
COPY deploy/nginx.conf /etc/nginx/http.d/default.conf
COPY --from=pages /pages /usr/share/nginx/html
USER nginx
EXPOSE 8080
CMD ["nginx", "-g", "daemon off;"]
