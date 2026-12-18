export const IMAGE = "marcusuniverseofficial/telecat:latest";

/** One container, projects in an SQLite file inside a volume */
export const composeSimple = `services:
  telecat:
    image: ${IMAGE}
    restart: unless-stopped
    ports:
      - "4000:4000"
    environment:
      TELECAT_NAME: TeleCat Server
      # Optional: ask every device for this password once
      TELECAT_PASSWORD: ""
    volumes:
      - telecat-data:/data

volumes:
  telecat-data:
    name: telecat-data
`;

/** Like docker-compose.yml in the main repository, with the published image */
export const composePostgres = `services:
  telecat:
    image: ${IMAGE}
    restart: unless-stopped
    ports:
      - "\${TELECAT_PORT:-4000}:4000"
    environment:
      DATABASE_URL: postgres://telecat:\${POSTGRES_PASSWORD:-telecat}@db:5432/telecat
      TELECAT_NAME: \${TELECAT_NAME:-TeleCat Server}
      TELECAT_PASSWORD: \${TELECAT_PASSWORD:-}
    depends_on:
      db:
        condition: service_healthy

  db:
    image: postgres:17-alpine
    restart: unless-stopped
    environment:
      POSTGRES_USER: telecat
      POSTGRES_PASSWORD: \${POSTGRES_PASSWORD:-telecat}
      POSTGRES_DB: telecat
    volumes:
      - telecat-db:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U telecat -d telecat"]
      interval: 5s
      timeout: 3s
      retries: 10

volumes:
  telecat-db:
`;

/** Host network, needed for mDNS announcements. Linux only. */
export const composeHost = `services:
  telecat:
    image: ${IMAGE}
    network_mode: host
    environment:
      TELECAT_MDNS: "1"
    volumes:
      - telecat-data:/data

volumes:
  telecat-data:
    name: telecat-data
`;

export const dockerRun = `docker run -d \\
  --name telecat \\
  --restart unless-stopped \\
  -p 4000:4000 \\
  -v telecat-data:/data \\
  ${IMAGE}`;
