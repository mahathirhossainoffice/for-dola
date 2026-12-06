# MAT English-Version Exam Simulator

Strict **100-Mark, 60-Minute DGME Medical Admission Test (MBBS/BDS)** simulator in English with permanent black-ink OMR lock, chapter-stratified unseen-first random question dealing, `300`-mark merit calculation (`SSC 5.00 × 15 + HSC 4.67 × 25 = 191.75` locked 1st-timer GPA), and a live deduplicated extraction progress dashboard (`progress.html`).

## Publish Live on GitHub Pages (30 Seconds)

1. Create a new **public** empty repository on GitHub (e.g., `mat-exam-simulator`).
2. Run inside this folder:
   ```bash
   bash publish_github.sh <your-github-username>/mat-exam-simulator
   ```
3. Open your repository's **Settings → Pages** and select **Source: GitHub Actions** (or **Deploy from a branch → `main` / `/ (root)`**).
   - Exam Simulator: `https://<your-github-username>.github.io/mat-exam-simulator/`
   - Progress Dashboard Tab: `https://<your-github-username>.github.io/mat-exam-simulator/progress.html`

## Permission-Controlled Question Updates
- Users cannot edit your `/data/*.json` bank directly.
- Clicking **Request Update / Report Question** opens a pre-filled GitHub Issue in your repository.
- Only when you approve & push a new `data/*.json` + bumped `data/manifest.json` version will **Sync Latest Questions** download the new batch.
