# Math Explorer

Interactive, 3Blue1Brown-style math playgrounds. Single static page, no build step,
no dependencies beyond Google Fonts.

Live target: https://play.math.chrisgriffis.co

## Playgrounds

- Quaternions: axis/angle or raw components; v -> q v q^-1 on a cube, plus q on S^3
  via stereographic projection from -1. Spin 0 -> 720 deg shows the double cover.
- p-adic balls: Z_p drawn as nested balls (p hues), trace x and y, see |x - y|_p,
  animate counting, p^n -> 0, and 1 + p + ... + p^n -> 1/(1-p).
- Generalized Collatz: T(n) = n/d if d | n else q*n + c. Reversed-orbit "seaweed"
  tree per cycle, cycle census, escape count, orbit chart for a traced n.
- Polynomial roots: f(z) = prod(z - r_i), solve f(z) = c. Drag c around branch
  points (critical values) and watch roots permute (monodromy); domain coloring.

## Run locally

    python3 -m http.server -d site 8000
    # open http://localhost:8000

or with Docker:

    docker build -t math-explorer .
    docker run --rm -p 8080:8080 math-explorer

## Deploy

### Option A (recommended for a static page): Azure Static Web Apps, Free plan

1. Portal -> Create Static Web App -> Plan: Free -> Source: GitHub ->
   repo chrisgriffis/math-explorer, branch main.
2. Build presets: Custom. App location: /site . Api location: (blank). Output: (blank).
   Azure commits a GitHub Actions workflow and deploys on every push.
3. Custom domain: Static Web App -> Custom domains -> Add -> play.math.chrisgriffis.co.
4. At your DNS host for chrisgriffis.co add:
       CNAME  play.math  ->  <generated-name>.azurestaticapps.net
   Azure validates it and issues a free managed TLS cert.

### Option B: Azure Container Apps (consumption plan, monthly free grant)

    az group create -n rg-math -l westus2
    az containerapp up -n math-explorer -g rg-math --source . --ingress external --target-port 8080
    # scale to zero when idle:
    az containerapp update -n math-explorer -g rg-math --min-replicas 0 --max-replicas 1

Custom domain: Container App -> Custom domains -> Add, managed certificate.
DNS records:
    CNAME  play.math        ->  <app>.<env-hash>.<region>.azurecontainerapps.io
    TXT    asuid.play.math  ->  <domain verification id shown in portal>

Note: `az containerapp up --source` builds through an Azure Container Registry,
which is not free (Basic tier is a few USD/month). To stay free, push the image to
GitHub Container Registry (ghcr.io) and point the container app at it instead.
