FROM node:22-alpine
LABEL io.modelcontextprotocol.server.name="io.github.open-us-data/school-choice-compass-mcp"
LABEL org.opencontainers.image.source="https://github.com/open-us-data/school-choice-compass-mcp"
LABEL org.opencontainers.image.title="school-choice-compass-mcp"
LABEL org.opencontainers.image.description="School Choice Compass MCP server: U.S. private school choice programs by state, participating private schools, federal scholarship tax credit"
LABEL org.opencontainers.image.licenses="MIT"
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY bin ./bin
COPY src ./src
COPY README.md LICENSE ./
USER node
# stdio by default; for HTTP run with: --http --host 0.0.0.0 --port 3000
ENTRYPOINT ["node", "bin/school-choice-compass-mcp.js"]
