# LabOS Local Containers

This folder contains the minimal files needed to run LabOS with Docker Compose locally.

## Files
- `deploy/docker-compose.yml` - Container orchestration (API + PostgreSQL)
- `deploy/Dockerfile.backend` - API container build definition
- `deploy/.env.production` - Environment configuration
- `backend/package.json` - Backend dependencies
- `backend/package-lock.json` - Locked dependency versions
- `backend/src/` - Backend source code
- `backend/migrations/` - Database migrations
- `backend/seeds/` - Database seeds

## Using with LabOS Desktop App

1. Open LabOS V2 desktop app
2. Go to **Settings → Local containers**
3. Enable **"Start LabOS containers automatically when this app opens"**
4. Click **"Choose folder"** and select this `docker-local` folder
5. Choose your preferred stop policy:
   - **Stop after sign-in and the first successful sync** — containers stop automatically after setup
   - **Keep running after sign-in until LabOS exits** — containers stop when you close the app
6. Click **"Start now"** to start containers immediately, or restart the app

## Manual Docker Commands (if needed)

### Start containers
```bash
cd C:\Users\balik\Iven\lab-inventory-app\docker-local
docker compose -f deploy/docker-compose.yml up -d
```

### Stop containers
```bash
cd C:\Users\balik\Iven\lab-inventory-app\docker-local
docker compose -f deploy/docker-compose.yml stop
```

### Remove containers (keeps data volumes)
```bash
cd C:\Users\balik\Iven\lab-inventory-app\docker-local
docker compose -f deploy/docker-compose.yml down
```

## Accessing the API

Once running, the API is available at:
- `http://localhost:4000/api`
- Health check: `http://localhost:4000/api/health`

## Notes

- Docker Desktop must be running for containers to work
- The app's built-in container manager calls `docker compose` CLI — no GUI interaction needed
- First run will build the Docker image (~2-3 minutes); subsequent starts are instant
- Database data persists in Docker volumes even after stopping containers
