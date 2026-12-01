# Math Explorer

Interactive, 3Blue1Brown-style math playgrounds. Single static page, no build step,
no dependencies beyond Google Fonts.

Live target: https://play.math.chrisgriffis.co

## Playgrounds

Landing page: square tiles with live-captured thumbnails (site/thumbs/), one per playground.

- Quaternions: rotate / multiply / slice scenes. Drag the cube (trackball), drag q anywhere
  on the projected 3-sphere, drag the dashed circle to spin. Slice shows S3 passing through
  3-space with a Flatland inset.
- p-adic numbers: balls, squares and tree views of Z_p. Smooth zoom with exact BigInt
  re-rooting to 64 digits. Trace x and y, see |x - y|_p, animate sequences.
- Generalized Collatz: T(n) = n/d if d | n else q*n + c. Seaweed tree per cycle, cycle census,
  orbit chart. Slider stretches where most orbits escape are greyed out.
- Polynomial roots: drag c around branch points and watch roots permute (monodromy).
- Mandelbrot & Julia: z -> z^n + c with complex-plane pickers for c, z0 and n (WebGL2).
- Double pendulum: 512 x 512 pendulums simulated on the GPU (RK4), plus a single pendulum
  and the energy no-flip boundary. CPU fallback without float render targets.
- Newton fractal: draggable roots, relaxed step a (unstable region greyed), seed tracing.
- Times tables: N points on a circle, join k to m*k mod N.
- Game of Life: paint, stamp patterns (glider, gun, pulsar, ...), random fill with density.

Sims pause when you leave their tab unless "Run sims in background" is ticked.

## Run locally

    python3 -m http.server -d site 8000
    # open http://localhost:8000

or with Docker:

    docker build -t play-math .
    docker run --rm -p 8080:8080 play-math

## Deploy

### Option A (recommended for a static page): Azure Static Web Apps, Free plan

1. Portal -> Create Static Web App -> Plan: Free -> Source: GitHub ->
   repo chrisgriffis/play.math, branch main.
2. Build presets: Custom. App location: /site . Api location: (blank). Output: (blank).
   Azure commits a GitHub Actions workflow and deploys on every push.
3. Custom domain: Static Web App -> Custom domains -> Add -> play.math.chrisgriffis.co.
4. At your DNS host for chrisgriffis.co add:
       CNAME  play.math  ->  <generated-name>.azurestaticapps.net
   Azure validates it and issues a free managed TLS cert.

### Option B: Azure Container Apps (consumption plan, monthly free grant)

    az group create -n rg-math -l westus2
    az containerapp up -n play-math -g rg-math --source . --ingress external --target-port 8080
    # scale to zero when idle:
    az containerapp update -n play-math -g rg-math --min-replicas 0 --max-replicas 1

Custom domain: Container App -> Custom domains -> Add, managed certificate.
DNS records:
    CNAME  play.math        ->  <app>.<env-hash>.<region>.azurecontainerapps.io
    TXT    asuid.play.math  ->  <domain verification id shown in portal>

Note: `az containerapp up --source` builds through an Azure Container Registry,
which is not free (Basic tier is a few USD/month). To stay free, push the image to
GitHub Container Registry (ghcr.io) and point the container app at it instead.
