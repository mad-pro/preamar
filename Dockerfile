FROM node:22-slim
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4070 BANCO=/dados/preamar.db PROXY=sim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY src ./src
COPY public ./public
COPY docker-entrypoint.sh /usr/local/bin/entrada.sh
RUN chmod +x /usr/local/bin/entrada.sh && mkdir /dados && chown node:node /dados
VOLUME /dados
EXPOSE 4070
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD ["node", "-e", "fetch('http://127.0.0.1:'+process.env.PORT+'/saude').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
ENTRYPOINT ["/usr/local/bin/entrada.sh"]
CMD ["node", "--disable-warning=ExperimentalWarning", "src/main.ts"]
