# World Maps: the home page, the self-contained maps and the text pages for search engines
# (site/, made by npm run build), served by nginx on Cloud Run.
# Built and deployed by Cloud Build (see cloudbuild.yaml), after npm run build.
FROM nginxinc/nginx-unprivileged:1.29-alpine
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY *.html /usr/share/nginx/html/
COPY site/ /usr/share/nginx/html/
USER root
# The pages link to each other by file name (so they work when opened from disk). On the site,
# use the short addresses instead: / and /<map>. Links are not covered by the pages'
# Content-Security-Policy hashes, so this does not change them. Then pre-compress once, so
# nginx never gzips a 5 MB page per request.
RUN cd /usr/share/nginx/html \
 && test -f index.html && test -f sitemap.xml && test -f 404.html \
 && sed -i -e 's#href="index\.html"#href="/"#g' \
           -e 's@href="\([a-z0-9-]*\)\.html\([#"]\)@href="/\1\2@g' *.html \
 && find . -type f \( -name '*.html' -o -name '*.xml' -o -name '*.txt' \) -exec gzip -9 -k {} + \
 && chown -R nginx:nginx .
USER nginx
EXPOSE 8080
