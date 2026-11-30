# Hosting the tracker with a public link

Same recipe as the Biotech Pipeline Radar: one small Linux server on Azure for Students,
Docker Compose, and Caddy for free HTTPS. Everything below runs in the **Azure Cloud Shell**
(the `>_` button at the top of portal.azure.com), not on your laptop.

## 1. Create the server (about $5–6 a month from your student credit)

```bash
az group create -n credit-tracker-rg -l northcentralus
az vm create -g credit-tracker-rg -n credit-tracker \
  --image Ubuntu2204 --size Standard_B2ats_v2 \
  --admin-username azureuser --generate-ssh-keys \
  --public-ip-address-dns-name credit-tracker-cox4hm
az vm open-port -g credit-tracker-rg -n credit-tracker --port 80,443 --priority 900
```

Your address is `credit-tracker-cox4hm.northcentralus.cloudapp.azure.com`.

## 2. Install Docker and the app

```bash
az vm run-command invoke -g credit-tracker-rg -n credit-tracker --command-id RunShellScript --scripts '
curl -fsSL https://get.docker.com | sh
fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
echo "/swapfile none swap sw 0 0" >> /etc/fstab
cd /opt && git clone https://github.com/cox4hm/credit-stress-tracker.git
cd credit-stress-tracker && cp .env.example .env
sed -i "s|^ADMIN_TOKEN=.*|ADMIN_TOKEN=$(openssl rand -hex 24)|; s|^SECRET_KEY=.*|SECRET_KEY=$(openssl rand -hex 24)|" .env
printf "DB_PASSWORD=%s\nSITE_ADDRESS=credit-tracker-cox4hm.northcentralus.cloudapp.azure.com\n" "$(openssl rand -hex 16)" >> .env
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build'
```

The first data load (every series back to 2000) takes a minute or two. Then open
`https://credit-tracker-cox4hm.northcentralus.cloudapp.azure.com`.

If you want to use your FRED API key on the server, add `FRED_API_KEY=...` to
`/opt/credit-stress-tracker/.env` yourself (`sudo nano`) and restart. It works without one.

## Updating to a new version

```bash
az vm run-command invoke -g credit-tracker-rg -n credit-tracker --command-id RunShellScript --scripts '
cd /opt/credit-stress-tracker && git pull &&
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build'
```

Database changes apply themselves when the scheduler restarts.

## Stopping the cost

`az group delete -n credit-tracker-rg` removes the server and everything with it.
