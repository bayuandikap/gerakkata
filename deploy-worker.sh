#!/usr/bin/env bash
set -euo pipefail

# Deploy the GerakKata rendering worker to Google Cloud Run
# Prerequisites:
#   1. gcloud CLI installed and authenticated
#   2. Docker installed
#   3. Google Cloud project created

PROJECT_ID="${GOOGLE_CLOUD_PROJECT:-}"
REGION="${GOOGLE_CLOUD_REGION:-us-central1}"
SERVICE_NAME="gerakkata-worker"

if [ -z "$PROJECT_ID" ]; then
    echo "Error: Set GOOGLE_CLOUD_PROJECT environment variable"
    echo "Example: export GOOGLE_CLOUD_PROJECT=my-project-id"
    exit 1
fi

echo "[deploy] Building Docker image..."
docker build -f Dockerfile.worker -t gcr.io/$PROJECT_ID/$SERVICE_NAME .

echo "[deploy] Pushing to Google Container Registry..."
docker push gcr.io/$PROJECT_ID/$SERVICE_NAME

echo "[deploy] Deploying to Cloud Run..."
gcloud run deploy $SERVICE_NAME \
    --image gcr.io/$PROJECT_ID/$SERVICE_NAME \
    --region $REGION \
    --platform managed \
    --no-allow-unauthenticated \
    --memory 2Gi \
    --cpu 2 \
    --min-instances 1 \
    --max-instances 1 \
    --timeout 3600 \
    --set-env-vars "NODE_ENV=production,WORKER_POLL_MS=1500" \
    --project $PROJECT_ID

echo "[deploy] Done!"
echo "Worker deployed to Cloud Run."
echo "Note: You need to set up a Cloud SQL or persistent storage for the SQLite database."
echo "For zero-cost, consider using a Cloud Storage bucket for renders and a separate DB."
EOF