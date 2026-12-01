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

### Azure Static Web Apps (Free), deployed by GitHub Actions after BVT passes

The `deploy` job in `.github/workflows/bvt.yml` runs on every push to `main`, only after the
`bvt` job passes. It uploads `site/` as-is (no build). Until the secret below exists, the
job skips with a notice instead of failing.

One-time setup (Azure portal):
1. (Single subscription) use the rg-cgco- prefix and tag family=chrisgriffis.co as the namespace.
2. Resource group `rg-cgco-play-math` (West US 2).
3. Static Web App `swa-play-math`, plan Free, deployment source "Other".
4. Manage deployment token -> copy -> GitHub repo Settings -> Secrets and variables ->
   Actions -> New secret `AZURE_STATIC_WEB_APPS_API_TOKEN`.
5. Custom domains -> Add `play.math.chrisgriffis.co`. At the DNS host for chrisgriffis.co:
       CNAME  play.math  ->  <generated-name>.azurestaticapps.net
   Validate in the portal; a free managed TLS certificate is issued.

Then re-run the workflow (Actions -> BVT -> Run workflow) or push to `main`.

### Option B: Azure Container Apps (consumption plan, monthly free grant)

    az group create -n rg-cgco-play-math -l westus2
    az containerapp up -n play-math -g rg-cgco-play-math --source . --ingress external --target-port 8080
    # scale to zero when idle:
    az containerapp update -n play-math -g rg-cgco-play-math --min-replicas 0 --max-replicas 1

Custom domain: Container App -> Custom domains -> Add, managed certificate.
DNS records:
    CNAME  play.math        ->  <app>.<env-hash>.<region>.azurecontainerapps.io
    TXT    asuid.play.math  ->  <domain verification id shown in portal>

Note: `az containerapp up --source` builds through an Azure Container Registry,
which is not free (Basic tier is a few USD/month). To stay free, push the image to
GitHub Container Registry (ghcr.io) and point the container app at it instead.
