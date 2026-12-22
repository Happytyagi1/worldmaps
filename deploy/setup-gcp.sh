#!/usr/bin/env bash
# One-time Google Cloud setup for World Maps. Safe to run again.
#
#   PROJECT_ID=my-project ./deploy/setup-gcp.sh
#
# Requires: gcloud CLI, logged in (`gcloud auth login`) with Owner/Editor on the project,
# and the Cloud Build GitHub App installed for the repository (Cloud Build → Repositories).
set -euo pipefail

: "${PROJECT_ID:?Set PROJECT_ID}"
REGION="${REGION:-us-central1}"
SERVICE=worldmaps
REPO=worldmaps
RUN_SA=worldmaps-run
GITHUB_OWNER="${GITHUB_OWNER:-Happytyagi1}"
GITHUB_REPO="${GITHUB_REPO:-companies-map}"

echo "▶ Enabling APIs"
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com --project "$PROJECT_ID"

BUILD_SA=$(gcloud builds get-default-service-account --project "$PROJECT_ID" --format='value(serviceAccountEmail)' | sed 's#.*/##')
: "${BUILD_SA:?Could not determine the Cloud Build service account}"
echo "  Cloud Build runs as: $BUILD_SA"

echo "▶ Artifact Registry repo (keeps the 5 newest images, so storage stays in the free tier)"
gcloud artifacts repositories describe "$REPO" --location="$REGION" --project "$PROJECT_ID" >/dev/null 2>&1 ||
  gcloud artifacts repositories create "$REPO" --repository-format=docker --location="$REGION" \
    --project "$PROJECT_ID" --description="World Maps images"
POLICY=$(mktemp)
cat > "$POLICY" <<'JSON'
[
  {"name": "keep-newest-5", "action": {"type": "Keep"}, "mostRecentVersions": {"keepCount": 5}},
  {"name": "delete-older", "action": {"type": "Delete"}, "condition": {"tagState": "ANY", "olderThan": "1d"}}
]
JSON
gcloud artifacts repositories set-cleanup-policies "$REPO" --location="$REGION" --project "$PROJECT_ID" \
  --policy="$POLICY" --no-dry-run >/dev/null
rm -f "$POLICY"

echo "▶ Runtime service account (no roles: the site only serves its own files)"
gcloud iam service-accounts describe "${RUN_SA}@${PROJECT_ID}.iam.gserviceaccount.com" --project "$PROJECT_ID" >/dev/null 2>&1 ||
  gcloud iam service-accounts create "$RUN_SA" --display-name="World Maps Cloud Run" --project "$PROJECT_ID"

echo "▶ Let Cloud Build test, build and deploy"
for role in roles/run.admin roles/artifactregistry.writer roles/logging.logWriter roles/storage.objectViewer; do
  gcloud projects add-iam-policy-binding "$PROJECT_ID" --member="serviceAccount:${BUILD_SA}" --role="$role" --condition=None >/dev/null
done
gcloud iam service-accounts add-iam-policy-binding "${RUN_SA}@${PROJECT_ID}.iam.gserviceaccount.com" \
  --project "$PROJECT_ID" --member="serviceAccount:${BUILD_SA}" --role=roles/iam.serviceAccountUser >/dev/null

echo "▶ Trigger: test and deploy on every push to main"
if ! gcloud builds triggers describe deploy-worldmaps --project "$PROJECT_ID" >/dev/null 2>&1; then
  gcloud builds triggers create github --name=deploy-worldmaps --project "$PROJECT_ID" \
    --repo-owner="$GITHUB_OWNER" --repo-name="$GITHUB_REPO" --branch-pattern='^main$' \
    --build-config=cloudbuild.yaml --service-account="projects/${PROJECT_ID}/serviceAccounts/${BUILD_SA}" \
    --description="Test, build and deploy World Maps to Cloud Run"
fi

echo "✔ Done. First deploy: gcloud builds submit --config cloudbuild.yaml --project $PROJECT_ID"
echo "  Custom domain: see 'Custom domain' in README.md."
