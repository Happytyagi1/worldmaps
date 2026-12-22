# World Maps: the home page and the three self-contained maps, served by nginx on Cloud Run.
# Built and deployed by Cloud Build (see cloudbuild.yaml).
FROM nginxinc/nginx-unprivileged:1.29-alpine
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY index.html companies.html movies.html people.html /usr/share/nginx/html/
USER root
# The pages link to each other by file name (so they work when opened from disk). On the site,
# use the short addresses instead: / /companies /movies /people. Links are not covered by the
# pages' Content-Security-Policy hashes, so this does not change them. Then pre-compress once,
# so nginx never gzips a 5 MB page per request.
RUN cd /usr/share/nginx/html \
 && sed -i -e 's#href="index\.html"#href="/"#g' \
           -e 's@href="\(companies\|movies\|people\)\.html\([#"]\)@href="/\1\2@g' *.html \
 && gzip -9 -k *.html \
 && chown -R nginx:nginx .
USER nginx
EXPOSE 8080
