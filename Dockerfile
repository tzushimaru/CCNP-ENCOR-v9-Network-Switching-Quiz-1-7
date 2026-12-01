FROM nginx:1.27-alpine
COPY index.html app.js theme.js styles.css chapters.json questions.json /usr/share/nginx/html/
COPY images /usr/share/nginx/html/images
COPY security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
