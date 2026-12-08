# Migrating 1TopupZone from Render to Oracle Cloud (OCI)

Oracle Cloud Always Free Compute (Ubuntu 22.04 or 24.04) gives you a **static Public IP**, **zero cold starts**, and full PM2 + automatic HTTPS via Caddy.

## 1. Create Your Oracle Cloud VM
1. Sign in to **Oracle Cloud Console** → **Compute** → **Instances** → **Create instance**.
2. Image: **Ubuntu 22.04** or **Ubuntu 24.04**.
3. Shape: **Always Free** (`VM.Standard.A1.Flex` ARM 1–4 OCPU / 6–24 GB RAM, or `VM.Standard.E2.1.Micro` AMD).
4. Save your **SSH private key** (`.key`) and note the **Public IPv4 Address**.
5. Open **Networking → Virtual Cloud Networks → Security Lists → Default Security List → Ingress Rules** and add:
   - Source `0.0.0.0/0`, IP Protocol `TCP`, Destination Port Range `80`
   - Source `0.0.0.0/0`, IP Protocol `TCP`, Destination Port Range `443`

## 2. Whitelist Your Static Oracle Public IP
Because Oracle gives you a fixed IP (unlike Render's rotating outbound IPs):
1. **MongoDB Atlas** → *Network Access* → add your Oracle VM Public IP (`<ORACLE_IP>/32`).
2. **Topix Reseller Console** → *IP Whitelist* → add your Oracle VM Public IP (`<ORACLE_IP>`).

## 3. Deploy Code & Environment Variables on the VM
SSH into your instance (`ssh -i /path/to/oracle.key ubuntu@<ORACLE_IP>`):

```bash
git clone <YOUR_GITHUB_REPO_URL> 1Topupzone
cd 1Topupzone
cp .env.example .env
nano .env
```

Copy your secrets from Render's Environment tab into `.env`:
- `MONGODB_URI`
- `TOPIX_API_KEY`, `TOPIX_DOMAIN`, `TOPIX_WEBHOOK_SECRET`, `TOPIX_PREFIX`
- `SMILEONE_BASE_URL`, `SMILEONE_UID`, `SMILEONE_EMAIL`, `SMILEONE_KEY`
- `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_SECRET`
- `NODE_ENV=production`, `HOST=0.0.0.0`, `PORT=3000`, `ALLOWED_ORIGINS`

Run the automated setup script:

```bash
# If testing via IP first:
sudo bash deploy/oracle/setup-oracle.sh

# Or once your domain A record points to <ORACLE_IP> (provisions free Let's Encrypt HTTPS):
sudo bash deploy/oracle/setup-oracle.sh yourdomain.com
```

## 4. Switch DNS & Retiring Render
1. Point your domain's `A` record (`@` and `www`) from Render to `<ORACLE_IP>`.
2. Update your Topix webhook URL to `https://yourdomain.com/webhook/topix`.
3. Verify health: `curl https://yourdomain.com/healthz`.
4. Pause or delete the old Render service once verified.

## Useful PM2 Commands After Updates
```bash
git pull origin main
npm run build
npm run pm2:restart
npm run pm2:logs
```
