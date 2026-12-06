# Step 01 Notes

## Setup & Running Locally

1. Install dependencies:
   ```bash
   npm install
   ```

2. Run typechecks:
   ```bash
   npm run build
   ```

3. Run local unit tests:
   ```bash
   npm run test
   ```

4. Run locally with Wrangler:
   ```bash
   npm run dev
   ```

## Deploying to Cloudflare Workers

1. Login to Cloudflare:
   ```bash
   npx wrangler login
   ```

2. Deploy:
   ```bash
   npm run deploy
   ```
