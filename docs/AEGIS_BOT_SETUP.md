# Aegis PR Review Bot Setup Guide

This guide sets up **Aegis** as a real GitHub App bot (`<your-app-slug>[bot]`) that automatically reviews pull requests on `Saifallah-star/AEGIS` using GitHub Actions + the Google Gemini API Free Tier — with **zero server hosting** and **zero cost** on public repositories.

---

## Cost Summary

| Repository visibility               | GitHub Actions cost             | Gemini API cost                                       |
| ----------------------------------- | ------------------------------- | ----------------------------------------------------- |
| **Public** (`Saifallah-star/AEGIS`) | **$0** (unlimited free minutes) | **$0** (Google AI Studio Free Tier, no card required) |
| **Private**                         | Uses included Actions minutes   | **$0** (Google AI Studio Free Tier, no card required) |
|                                     |                                 |                                                       |

> **Tip:** Never attach a billing account to your Google AI Studio project if you want a hard guarantee of $0 charges. If the free-tier quota is temporarily reached, Aegis returns a friendly HTTP 429 message instead of billing you.

---

## 1. Create the GitHub App

1. Open **GitHub → Settings → Developer settings → GitHub Apps → New GitHub App**.
2. Fill in:
   - **GitHub App name:** something unique, e.g. `aegis-review-bot` (note the resulting URL slug — it becomes `<app-slug>[bot]`).
   - **Homepage URL:** `https://github.com/Saifallah-star/AEGIS`
   - **Webhook:** uncheck **Active** (GitHub Actions runs the bot; no webhook server is needed).
3. Under **Repository permissions**, set:
   - **Contents:** Read-only
   - **Issues:** Read and write
   - **Pull requests:** Read and write
4. Under **Where can this GitHub App be installed?**, choose **Only on this account**.
5. Click **Create GitHub App**.
6. On the app's settings page:
   - Note the **App ID** (a numeric ID near the top).
   - Scroll to **Display information** and upload `docs/identity/AEGIS_guard.png` as the bot avatar.
   - In the left sidebar, click **Credentials** → under **Key pairs**, click **New key** (or **Generate a private key**), which downloads a `.pem` file.
7. Go to **Install App** in the left sidebar and install it on `Saifallah-star/AEGIS`.

---

## 2. Get a Free Gemini API Key (No Credit Card)

1. Go to [Google AI Studio API Keys](https://aistudio.google.com/apikey).
2. Sign in with your Google account and click **Create API key** (in a new or existing free project — **do not** link billing).
3. Copy the generated key.

---

## 3. Configure Repository Variables & Secrets

In `Saifallah-star/AEGIS`, open **Settings → Secrets and variables → Actions**:

### Variables tab
| Name                              | Value                                |
| --------------------------------- | ------------------------------------ |
| `AEGIS_APP_ID`                    | Your GitHub App's numeric **App ID** |
| `AEGIS_GEMINI_MODEL` *(optional)* | Defaults to `gemini-3.5-flash-lite`       |

### Secrets tab
| Name                    | Value                                          |
| ----------------------- | ---------------------------------------------- |
| `AEGIS_APP_PRIVATE_KEY` | Full contents of the downloaded `.pem` file    |
| `GEMINI_API_KEY`        | Your free Gemini API key from Google AI Studio |
|                         |                                                |
|                         |                                                |

> Until `AEGIS_APP_ID` and `AEGIS_APP_PRIVATE_KEY` are configured, the workflow falls back to `GITHUB_TOKEN` (posting as `github-actions[bot]`). Once set, all reviews and reactions are posted as your GitHub App (`<app-slug>[bot]`) with the Aegis mascot avatar.

---

## 4. Add Aegis as a Commit Co-Author

Look up your bot's numeric user ID with the GitHub CLI (replace `<app-slug>` with your app's slug):

```bash
gh api "users/<app-slug>[bot]" --jq '{id, login}'
```

GitHub's official noreply email format for a GitHub App bot is:

```text
Co-authored-by: <app-slug>[bot] <<BOT_ID>+<app-slug>[bot]@users.noreply.github.com>
```

For example, if the slug is `aegis-review-bot` and the ID is `123456789`:

```text
Co-authored-by: aegis-review-bot[bot] <123456789+aegis-review-bot[bot]@users.noreply.github.com>
```

### Optional: handy `git commit-aegis` alias

```bash
git config --global alias.commit-aegis '!git commit -m "$1" -m "Co-authored-by: <app-slug>[bot] <<BOT_ID>+<app-slug>[bot]@users.noreply.github.com>" #'
```

Usage:

```bash
git commit-aegis "fix(review): tighten diff line parsing"
```

When pushed to GitHub, the commit displays both you and **`<app-slug>[bot]`** with the Aegis mascot avatar and `[bot]` badge.

---

## 5. Using Aegis on Pull Requests

- **Automatic:** Runs whenever a non-draft, non-bot PR is opened, updated, reopened, or marked ready for review.
- **On demand:** Repository owners, members, and collaborators can comment `/aegis review` on its own line in any PR to trigger a fresh review (Aegis adds an `eyes` reaction while working).
- **Fork PRs:** GitHub withholds repository secrets on `pull_request` events from forks, so Aegis logs a notice and exits cleanly without failing CI.
- **Reviews & suggestions:** Posts a summary plus validated inline comments with one-click GitHub `suggestion` blocks where applicable. Never auto-approves PRs; only requests changes when a `critical` issue is reported.
