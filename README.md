# Math Explorer

Interactive, 3Blue1Brown-style math playgrounds. Single static page, no build step,
no dependencies beyond Google Fonts.

Live target: https://play.math.chrisgriffis.co

## Playgrounds

Landing page: eighteen square tiles with live-captured thumbnails (site/thumbs/), one per playground.

Draft tabs: a new playground can ship to production hidden. Its tile, its header nav link and its section carry a
`data-draft` attribute; without `?lab` in the URL the draft tile and nav link are removed at load, so drafts are left out
of the tiles grid, the tab row, the desktop thumbnail strip, the favicon rotation and the lede's count (which is computed
from the published tiles). Visiting `/?lab` shows the drafts with a small "lab" badge, as the last tiles of the grid and
at the end of the tab row and strip. A deep link such as `/#neuralese` (or `/?lab#neuralese`) always opens a draft tab.
To publish a draft, remove `data-draft` from its tile, nav link and section, move its tile, nav link and TABS entry to
where it belongs in the curated order, and in tests/bvt.spec.js drop it from DRAFT (and update the lede count tests).

- Quaternions: rotate / multiply / slice scenes. Opens on Multiply with a gentle autoplay
  (q sweeps 0-720 degrees while its axis drifts, so S3 opens out through -1 and closes again);
  any drag, slider or button takes over, Play/Pause resumes it, and it holds still off-tab and
  waits for Play under reduced motion. Barber-pole stripes: a striped tube around the 1-q line
  slides and twists exactly as the action moves those points (a screw for q.p, the opposite twist
  for p.q, a pure spin for q p q^-1), the cube's axis turns its stripes by theta, and the 1-i/j/k
  circles carry material stripes. Drag the cube (trackball), drag q anywhere on the projected
  3-sphere, drag the dashed circle to spin. Slice shows S3 passing through 3-space with a
  Flatland inset.
- Riemann zeta: three views behind a switcher.
  Critical-line walk (the default): domain-colored zeta(s) (WebGL2) with the critical strip and line,
  trivial and nontrivial zeros marked; Play walks s = 1/2 + it up from t = 0 (to t = 220) on wall-clock
  time at a chosen speed, the frame following s, while the inset traces zeta(1/2 + it); zeros are found
  from sign changes of Hardy's Z(t) and counted as the walk passes them; jumps to the first 10 zeros.
  Plane warp: every grid point s slides to zeta(s) (or s^2 as a warm-up), with a Transition scrubber.
  Analytic continuation is its own option, seen two ways: the grid (the Re s > 1 half moves first,
  then the continuation grows leftward) or the colors (the plane colored by partial sums
  1 + 2^-s + ... + N^-s as N grows to 200, settling right of Re s = 1 and churning left of it, then
  the continued zeta taking over from the line).
  Gamma function: |Gamma(z)| as a 3D landscape (WebGL2 mesh, 4x MSAA), height log(1 + |Gamma|) capped
  at |Gamma| = 50, colored by arg Gamma in the zeta palette; Lanczos with reflection for Re z < 1/2.
  Drag to orbit, Alt-drag or two-finger twist to roll, Shift/right/two-finger drag to pan, wheel or
  pinch to zoom, hover or tap to read Gamma(z); inset is Gamma(x) on the real line. Ties back to zeta
  through the completed zeta xi(s) = xi(1 - s). Sources: https://en.wikipedia.org/wiki/Gamma_function,
  https://dlmf.nist.gov/5 (DLMF chapter 5).
- Hodge conjecture: the toy case X = E x E, E = C/(Z + Z tau). The varying classes form Z^3;
  (a, b, c) is a Hodge class iff a tau^2 + b tau + c = 0 (complex multiplication). 3D view of
  the lattice, the plane spanned by Re v and Im v (v = (tau^2, tau, 1)) and its normal line, which
  lights up a lattice point at CM points (Picard number 3 -> 4). Inset: tau picker on the upper
  half-plane with the fundamental domain and CM points (magnet snap); strip: the period lattice
  Lambda and alpha*Lambda for alpha = a tau. Wander animates tau through CM points.
- p-adic numbers: balls, squares and tree views of Z_p. Smooth zoom with exact BigInt
  re-rooting to 64 digits. Trace x and y, see |x - y|_p, animate sequences.
- Collatz family: T(n) = n/d if d | n else q*n + c. Seaweed tree per cycle, cycle census,
  orbit chart (steps counted to the cycle's smallest member, so 27 reaches 1 after 111 steps). Slider
  stretches where most orbits escape are grayed out. The tree zooms and pans (wheel about the cursor, pinch,
  drag; double-tap, double-click or Reset view to fit); labels stay at screen size, and Regrow replays the
  growth at the current view. Tumble: pick a start (field, slider or 27 / 97 / 871) and its orbit plays step by
  step on the chart and as a marker on the tree, under the current rule, ending in a named cycle, at 10^15 or at
  the step limit. User-started, so it plays under reduced motion too (faster); Play / Pause / Replay and a speed slider.
- Polynomial roots: three views of f(z) = c. Roots: drag c (or a root) around branch points and watch
  roots permute (monodromy). Riemann surface: the n roots stacked over a disc of c (height Re z or Im z,
  colored by sheet or arg), built by step-controlled continuation on a polar mesh, cut along rays from the
  branch points and fanned in at each one; opens on z² (the √ staircase); lifted points ride it during loops.
  Commutator walk: Arnold's argument. Pick loops alpha, beta, walk [alpha, beta] and nest deeper
  ([W, gWg^-1]); the permutation is tracked and checked against the product of the measured loop
  permutations, with the derived series of the monodromy group (S5 -> A5 -> A5 ... for a generic quintic).
- Mandelbrot & Julia: z -> z^n + c with complex-plane pickers for c, z0 and n (WebGL2). The viewer sweeps one of
  them (opens on viewer = z0, the Julia set); the other two each have a Drift button: c and z0 circle slowly near
  where they were, n wanders between 2 and 5 along the real axis (through the fractional powers), and both can
  drift at once. Drift runs on wall-clock time, pauses off-tab, and runs (faster) under reduced motion.
  Reset is the same as a fresh load: viewer = z0, c, z0 and n, every view, iterations, palette and lattice back
  to their defaults, all drift stopped.
- Double pendulum: 512 x 512 pendulums simulated on the GPU (RK4), plus a single pendulum
  and the energy no-flip boundary. CPU fallback without float render targets.
- Newton fractal: draggable roots, relaxed step a (unstable region grayed), seed tracing.
- Times tables: N points on a circle, join k to m*k mod N. The readout names the envelope (cardioid, nephroid,
  epicycloid with m - 1 cusps) only while m is small compared with N, and explains the moire otherwise.
  Opening the tab starts Play m on its own, easing in from the current m (not under reduced motion); it pauses
  off-tab and resumes on return, and any touch of the multiplier stops it. A user's Play runs under reduced motion too, faster.
- Game of Life: paint, stamp patterns (glider, gun, pulsar, ...), random fill with density. Opens on a random soup
  (35% alive, 100 cells wide) on wrapped edges, so it stays lively, and runs on its own when the tab opens (not under
  reduced motion; a user's Run always runs); it pauses off-tab. Hard edges is one tap away, for the Gosper gun
  (on the torus the gun's own gliders come back and wreck it).
  Mega demos (HashLife): Life in Life (OTCA metapixel galaxy, from Golly, GPL-2.0) and
  Lisp in Life (Hikaru Ikuta, MIT), vendored in site/patterns/ with credits and licenses.
  A second "Fast engine (HashLife)" runs an infinite plane, skipping 2^j generations per
  frame, with pan/zoom and RLE (B3/S23) import.
- Inscribed rectangle: draw or reshape a closed loop (freehand or by dragging handles; self-crossing
  loops are rejected). Each unordered pair {A, B} maps to (midpoint of AB, |AB|); the inset shows
  that surface, a Moebius strip whose edge is the loop. "Find the rectangle" samples about 29,000
  pairs, hashes them in 3D, and Newton-polishes two distinct pairs with equal midpoint and length
  (a self-intersection, i.e. an inscribed rectangle); "Slide along the family" continues along the
  self-intersection curve. Includes a fold-cut-flip-roll animation of why the pairs form a Moebius strip.
- Sandpiles: the abelian sandpile model. Tap or drag to drop grains; 4 or more topple to the 4
  neighbors and grains fall off the edge. Animated toppling waves, instant Stabilize (in-place
  sweeps after a least-action pre-firing from a discrete Poisson solve), random / all-3s / self
  addition, the identity e = (6 - (6)deg)deg with an "e + pile = pile" check (Dhar's burning test for
  recurrence), 2^k grains on the center, and rain mode with a log-log avalanche-size inset.
- Stokes' theorem: a potato-shell cap S over a blobby floor domain D, boundary C with moving
  right-hand-rule arrows, drag-orbit and pinch zoom. Fields: rotation (-y, x, 0), a whirlpool
  with varying curl, and a gradient. Both sides (line integral of F.dr around C and the flux of
  curl F through S) are integrated numerically and agree; bulge and lean the cap and the flux stays
  put. A draggable tangent tile shows r_u, r_v and n = r_u x r_v; "Watch the cells cancel"
  animates interior edges canceling. Inset: the flat (u, v) domain colored by (curl F).n.
- Map coloring: a Voronoi map on a flat rectangle or a flat torus (opposite edges glued, drawn
  tiled). All controls sit in the side panel like every other tab: Color it first, with three modes
  (Auto-color, Paint, Edit map: tap to found a country, drag or tap its capital), then The map and Show.
  Switching Flat map / Torus or making a New map recolors by itself with the last method picked.
  The methods have plain names: Greedy (first free color), Busiest first (DSATUR), Kempe chains
  (smallest-last order, chain swaps flash) and Backtracking with random restarts (on Heawood's
  seven-country torus map, which is K7, it proves 4, 5, 6 impossible); they run at exactly the chosen steps a second, with a step counter, the current country
  outlined and a Skip button. Paint mode with red conflict borders and a color count; dual graph
  overlay; inset chord diagram of borders grouped by color. Grid graph view: BFS and Dijkstra
  (terrain costs) spread from S one unit of distance per step with the frontier outlined, then trace
  the shortest route to G; random spanning tree maze; tap to move S or G.
- Duality: three views. Voronoi <-> Delaunay: drag, plant and remove seeds; cells by half-plane
  clipping, triangles by Bowyer-Watson; tap for a triangle's empty circle and its Voronoi corner;
  inset lifts the seeds onto z = x^2 + y^2. Globe <-> plane: stereographic projection, roll, lift
  or slide the ball and the shadows move by the Moebius map shown in the readout. Tangent <-> normal:
  covectors drawn as sheets of df, normals carried by the inverse transpose, and a ^ b <-> a x b.
- Spinning bodies: three views. Dzhanibekov effect (the tennis racket theorem): a T-handle (three
  boxes, principal moments computed) integrated with Euler's equations + orientation quaternion (RK4);
  the middle axis flips, the other two stay. It opens on the polhodes on the angular-momentum sphere
  (poles 1, 2, 3, the separatrix, the glowing L starting beside 2), with the 3D T-handle in the inset;
  the swap button trades them, and each view remembers which way around it was.
  Euler's disk: a reduced quasi-steady rolling model (Omega^2 sin(alpha) = 4g/a) whose tilt drains by
  rolling friction (Omega ~ (t0 - t)^(-1/3)) or Moffatt's air law (^(-1/6)); log-log inset.
  Heavy symmetric top: Lagrange top in Euler angles; the tip traces waves, loops or cusps between
  the computed turning circles; the spin slider grays out speeds with no steady precession. It opens
  tilted 50 degrees at 7.3 rev/s with a backward push (Loops): a crown of 7 loops per turn, seen from
  the side and a little above, with the path from above in the inset. The sims advance on wall-clock
  time, at most 0.5 s per frame.
- Neuralese (draft, at /?lab#neuralese): how a private code forms between two networks trained together. Three views.
  It forms: the 2 x 2 Lewis signaling game with a uniform prior,
  sender knob a with p = sigmoid(a), receiver knob b with q = sigmoid(b), success = pq + (1 - p)(1 - q). The terrain is
  the exact, whole parameter space (a, b in [-6, 6], height 1 - success): a babble saddle at the center, two mirror-image
  valleys (convention A: "<- means orange", convention B: "<- means blue") and two "misread" corners. Balls are pairs
  trained by gradient ascent (eta = 0.8, 24 steps a second at speed x1) with Gaussian noise on every step (Shake, sized
  Shake x 0.1 x 2 sqrt(p(1 - p)), like sampling noise); a ball joins a valley's tally at 90% success and stops at 99%.
  The followed ball carries the sender's push (along a, proportional to 2q - 1) and the receiver's push (along b,
  proportional to 2p - 1); the readout gives p, q, m_s = 2p - 1, m_r = 2q - 1 and both pushes. Opens on a gentle autoplay
  (12 balls at the saddle, trembling, tumble into the valleys, a running tally, then re-seed and loop); not under reduced
  motion, where it waits for Play. "Place one ball exactly on the saddle" sets Shake to 0: it stays forever until Shake
  is raised. Drag to orbit, pinch or scroll to zoom, tap to drop or follow a ball. Inset (swap with the terrain): the
  followed pair's conversation, rounds sampled from p and q with a running success rate. The plaque covers the feedback
  loop, symmetry breaking, the magnet (Ising) reading success = 1/2 (1 + m_s m_r), failure modes, translation between
  pairs, caveats and references.
  It gets stuck: the same game with all four knobs free (s1 = P(sig1 | state1), s2 = P(sig1 | state2), r1, r2, each a
  sigmoid of a logit), a prior pi and a cost c(|s1 - s2| + |r1 - r2|) (|x| smoothed within 0.01 of 0). Drawn as a labeled
  projection over m_s = s1 - s2, m_r = r1 - r2: at pi = 1/2 success = 1/2 (1 + m_s m_r) exactly, so heights are exact;
  otherwise the ground is the best-response envelope pi_hi + pi_lo m_s m_r (pi_hi + pi_hi m_s m_r when m_s m_r < 0) and
  balls float above it on stems. For any c > 0 babbling is a strict local optimum (a pit, rim at |m| ~ 2c, marked);
  Shake (0 to 2) throws balls over the rim; an uneven prior lets receivers ignore the signal. Inset: the 3 x 3 game
  (9 + 9 softmax logits) trained from 1000 seeds, chunked across frames, each classed as perfect, partial pooling or
  babbling by its final success; computed live, with sliders for the starting spread and learning rate.
  Two pairs can't talk: two pairs trained from their own seeds on It forms' terrain; Swap receivers slides the mixed pair
  to (a1, b2), the high corner when the conventions differ; Translate applies the mirror a -> -a. Inset: ten signals
  (N = 8 to 12), both pairs' codes the same 2D shape under their own rotation or reflection, noise and signal numbering;
  raw numbers score 1/N on average, alignment by k anchors (Procrustes, with a success-vs-k curve) and by shape alone
  (iterative closest point from 32 starts), which fails on a symmetric or noisy shape. API: mathExplorer.neuralese.view,
  .stuck and .talk.
- Backpropagation: three views. Network (the default): a 2-input, 1-5 hidden layer (2-8 units,
  at most 24 hidden units in all, so 4 per layer at depth 5), 1-output tanh/sigmoid network trained by SGD one example at a time, animated in four beats:
  forward pulses, the error y-hat - y, pink backward pulses carrying each edge's dL/dw, and the
  update w <- w - eta dL/dw (edge thickness |w|, color its sign). Changing the depth picks a
  gentler eta for deeper nets (the eta slider grays out where a net that deep usually stalls).
  Fast-forward trains 600 examples per hidden layer quickly. Inset: the data (blobs, XOR, circle, spiral; tap to add points) over the live decision
  heatmap. Tap an edge to see dL/dw = delta * a with its numbers (and, for hidden units, how delta
  came back: (sum of w delta) (1 - h^2)). Mini terrain (top right; tap it for the Terrain view): the
  real loss on a 21 x 21 grid over a 2D slice through the starting weights theta0 and the current
  weights theta, d1 = theta - theta0 and d2 a random filter-normalized direction (Li et al. 2018),
  recomputed every few steps; the marble is theta at its true loss, the trail earlier weights.
  Terrain: glowing marbles run gradient descent (learning rate,
  momentum) on a shaded 3D loss terrain with contours (Gaussian potholes with saddles and a ridge,
  Rosenbrock's banana, a saddle, and the real loss of the tiny net y = w2 tanh(w1 x)); tap to drop,
  Rain for a swarm, readout counts marbles per minimum. Random (a preset) scatters 1-24 potholes
  (the Potholes slider), kept apart so each holds its own minimum. Animation speed is in steps per
  second (frame-rate independent, with marbles gliding between steps). Flatten to 2D morphs the terrain into the
  top-down contour map with -grad L arrows while the camera turns to look straight down. Inset: the
  tiny net's forward values and chain-rule gradients (checked against finite differences), or
  loss-per-step curves. The Network view opens with 4 hidden layers of 4 at 4x speed and has three views in three places:
  the network, the data and the loss slice (a live 2D slice of its loss landscape through the starting and current
  weights) each fill the main view or one of two insets; each inset's swap button trades it with the main view, and
  the controls regroup to match. Untangle opens with 4 layers. Untangle: a tanh network trained live by backprop on spirals, rings or XOR;
  the plane and a grid are deformed layer by layer ((1 - t) x + t layer(x)) until a line splits
  the classes. Rings stay stuck at width 2; "Width 3 (lift)" separates them with a plane.

On desktop a slim strip of tile thumbnails down the left edge switches playgrounds.

Sims pause when you leave their tab unless that tab's "Keep running when I leave this tab" box is ticked.

Every viewer follows one sizing rule (shared CSS): it fills its column, as tall as it is wide, but never taller than
the window below the header (less a strip or control bar that shares the screen), and never flatter than 16:9.

Accessibility: segmented toggles carry aria-pressed, the active tab aria-current, viewers role="img" with a name
from their caption, and readouts aria-live="polite". Reduced motion stops only ambient or automatic animation;
anything you start still animates, just faster.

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

### Infrastructure as code (optional): GitHub OIDC -> Azure + Bicep

`infra/main.bicep` describes the Static Web App (Free, tags family=chrisgriffis.co) and the
optional custom domain. `.github/workflows/infra.yml` deploys it on changes under infra/ or on
demand (Actions -> Infra -> Run workflow). Until the three secrets below exist, the job skips
with a notice, so it is safe to have in the repo.

One-time setup (Azure portal + GitHub):
1. Entra ID -> App registrations -> New registration, name `gh-play-math` (single tenant).
2. That app -> Certificates & secrets -> Federated credentials -> Add:
   scenario "GitHub Actions deploying Azure resources", organization `chrisgriffis`,
   repository `play.math`, entity type Environment, environment `production`.
3. Resource group `rg-cgco-play-math` -> Access control (IAM) -> Add role assignment ->
   Contributor -> the `gh-play-math` app.
4. GitHub repo -> Settings -> Secrets and variables -> Actions -> add
   `AZURE_CLIENT_ID` (app's Application ID), `AZURE_TENANT_ID` (Directory ID),
   `AZURE_SUBSCRIPTION_ID`.
No passwords or client secrets are stored; GitHub exchanges a short-lived token.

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
