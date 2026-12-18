/**
 * Mama Tee's Bakery landing page (DES-1..7 acceptance fixture).
 *
 * Original, flat-colour design built from the saved brief and references. It is
 * intentionally kept as a single self-contained HTML file so the linter,
 * screenshot tool and critique loop can work without a build step.
 */
export const BAKERY_LANDING_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Mama Tee's Bakery — Freetown</title>
<meta name="description" content="Mama Tee's Bakery on Wilkinson Road, Freetown. Hand-shaped bread and pastries baked each morning. Order on WhatsApp for pickup.">
<style>
  :root {
    --cream: #f6efe3;
    --paper: #fffaf2;
    --cocoa: #2a1c16;
    --muted: #6a584a;
    --amber: #d98a2b;
    --amber-dark: #c3781f;
    --leaf: #4f6b4a;
    --brick: #a8452f;
    --line: #d9cbb8;
    --soft: #efe2cf;
  }
  * { box-sizing: border-box; }
  html { scroll-behavior: smooth; }
  body {
    margin: 0;
    background: var(--cream);
    color: var(--cocoa);
    font-family: "Segoe UI", system-ui, -apple-system, sans-serif;
    font-size: 17px;
    line-height: 1.6;
    -webkit-font-smoothing: antialiased;
  }
  img, svg { display: block; max-width: 100%; }
  a { color: inherit; }
  .shell { width: min(1180px, calc(100% - 40px)); margin: 0 auto; }
  .skip-link {
    position: absolute;
    left: 16px;
    top: -60px;
    background: var(--cocoa);
    color: var(--paper);
    padding: 10px 14px;
    border-radius: 4px;
    z-index: 10;
  }
  .skip-link:focus { top: 16px; }
  .site-header { border-bottom: 1px solid var(--line); background: var(--cream); }
  .header-inner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 18px;
    flex-wrap: wrap;
    padding: 18px 0;
  }
  .brand {
    font-family: Georgia, "Times New Roman", serif;
    font-size: 1.4rem;
    font-weight: 700;
    letter-spacing: -0.01em;
    text-decoration: none;
  }
  .brand span { color: var(--brick); font-weight: 400; }
  .nav { display: flex; gap: 26px; align-items: center; }
  .nav a {
    text-decoration: none;
    font-size: 0.95rem;
    font-weight: 600;
    color: var(--muted);
    transition: color 0.18s ease;
  }
  .nav a:hover, .nav a:focus-visible { color: var(--brick); }
  .button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    background: var(--amber);
    color: var(--cocoa);
    border: 1px solid var(--cocoa);
    border-radius: 6px;
    padding: 12px 18px;
    font-weight: 700;
    font-size: 0.98rem;
    line-height: 1.2;
    text-decoration: none;
    box-shadow: 0 8px 18px rgba(42, 28, 22, 0.12);
    transition: transform 0.2s ease, box-shadow 0.2s ease, background-color 0.2s ease;
  }
  .button:hover {
    background: var(--amber-dark);
    transform: translateY(-2px);
    box-shadow: 0 12px 22px rgba(42, 28, 22, 0.16);
  }
  .button:focus-visible { outline: 3px solid var(--leaf); outline-offset: 3px; }
  .header-button { padding: 10px 15px; font-size: 0.92rem; }
  .masthead {
    display: grid;
    grid-template-columns: 1.06fr 0.94fr;
    gap: 64px;
    align-items: center;
    padding: 72px 0 60px;
  }
  .eyebrow {
    margin: 0 0 16px;
    font-size: 0.76rem;
    line-height: 1.4;
    font-weight: 700;
    letter-spacing: 0.16em;
    text-transform: uppercase;
    color: var(--leaf);
  }
  h1, h2, h3 {
    font-family: Georgia, "Times New Roman", serif;
    font-weight: 700;
    color: var(--cocoa);
  }
  h1 {
    font-size: clamp(2.8rem, 5.7vw, 5rem);
    line-height: 1.02;
    letter-spacing: -0.035em;
    margin: 0 0 22px;
    max-width: 12ch;
  }
  .lede {
    font-size: 1.14rem;
    line-height: 1.65;
    color: var(--muted);
    max-width: 56ch;
    margin: 0 0 30px;
  }
  .actions { display: flex; align-items: center; gap: 22px; flex-wrap: wrap; }
  .text-link {
    font-weight: 700;
    font-size: 0.98rem;
    text-decoration: underline;
    text-decoration-thickness: 2px;
    text-underline-offset: 5px;
    text-decoration-color: var(--amber);
    transition: color 0.18s ease;
  }
  .text-link:hover { color: var(--brick); }
  .open-note {
    display: flex;
    align-items: center;
    gap: 10px;
    margin: 26px 0 0;
    font-size: 0.93rem;
    color: var(--muted);
  }
  .dot { width: 9px; height: 9px; border-radius: 50%; background: var(--leaf); flex: 0 0 auto; }
  .illustration {
    margin: 0;
    background: var(--soft);
    border: 1px solid var(--line);
    border-radius: 18px;
    padding: 20px;
    box-shadow: 0 18px 36px rgba(42, 28, 22, 0.09);
  }
  .illustration figcaption {
    margin-top: 12px;
    font-size: 0.86rem;
    color: var(--muted);
    display: flex;
    justify-content: space-between;
    gap: 14px;
  }
  .section { padding: 64px 0; border-top: 1px solid var(--line); }
  .section-head {
    display: grid;
    grid-template-columns: 1.1fr 0.9fr;
    gap: 40px;
    align-items: end;
  }
  h2 {
    font-size: clamp(1.9rem, 3.1vw, 2.75rem);
    line-height: 1.08;
    letter-spacing: -0.02em;
    margin: 0;
    max-width: 18ch;
  }
  .section-note { margin: 0 0 4px; color: var(--muted); font-size: 0.97rem; max-width: 44ch; }
  .menu-layout {
    display: grid;
    grid-template-columns: 1.42fr 0.58fr;
    gap: 48px;
    align-items: start;
    margin-top: 34px;
  }
  .menu-list { list-style: none; margin: 0; padding: 0; }
  .menu-item {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 4px 20px;
    padding: 16px 0;
    border-bottom: 1px solid var(--line);
    transition: background-color 0.18s ease, padding-left 0.18s ease;
  }
  .menu-item:hover { background: var(--soft); padding-left: 10px; }
  .menu-item h3 { margin: 0; font-family: "Segoe UI", system-ui, sans-serif; font-size: 1.06rem; line-height: 1.4; }
  .menu-item p { grid-column: 1 / 2; margin: 0; color: var(--muted); font-size: 0.94rem; line-height: 1.5; }
  .price { grid-column: 2; grid-row: 1 / 3; align-self: start; font-weight: 700; color: var(--brick); white-space: nowrap; font-variant-numeric: tabular-nums; }
  .note-card {
    background: var(--cocoa);
    color: var(--cream);
    border-radius: 14px;
    padding: 28px;
    box-shadow: 0 16px 30px rgba(42, 28, 22, 0.12);
  }
  .note-card h3 { color: var(--cream); font-size: 1.45rem; line-height: 1.2; margin: 0 0 12px; }
  .note-card p { color: #eadfce; font-size: 0.96rem; margin: 0 0 16px; }
  .steps { margin: 0 0 22px; padding-left: 20px; color: #eadfce; font-size: 0.93rem; }
  .steps li { margin-bottom: 8px; }
  .button-light {
    background: var(--paper);
    color: var(--cocoa);
    border-color: var(--paper);
    box-shadow: none;
    width: 100%;
  }
  .button-light:hover { background: var(--amber); border-color: var(--cocoa); }
  .story-grid {
    display: grid;
    grid-template-columns: 0.92fr 1.08fr;
    gap: 56px;
    align-items: center;
  }
  .story-art {
    margin: 0;
    background: var(--paper);
    border: 1px solid var(--line);
    border-radius: 14px;
    padding: 18px;
  }
  .story-art figcaption { margin-top: 10px; color: var(--muted); font-size: 0.86rem; }
  .quote {
    font-family: Georgia, "Times New Roman", serif;
    font-size: clamp(1.55rem, 2.5vw, 2.2rem);
    line-height: 1.22;
    letter-spacing: -0.015em;
    margin: 0 0 18px;
  }
  .body-copy { color: var(--muted); margin: 0 0 16px; max-width: 58ch; }
  .signature { margin: 22px 0 0; font-weight: 700; }
  .visit-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 48px;
    align-items: start;
  }
  .visit-card {
    background: var(--paper);
    border: 1px solid var(--line);
    border-radius: 14px;
    padding: 26px;
    font-style: normal;
  }
  .visit-card h3 { margin: 0 0 8px; font-size: 1.3rem; }
  .visit-card > p { margin: 0 0 18px; color: var(--muted); }
  .visit-card dl { margin: 0; display: grid; gap: 14px; }
  .visit-card dl div { display: grid; grid-template-columns: 110px 1fr; gap: 12px; padding-top: 12px; border-top: 1px solid var(--line); }
  .visit-card dt { font-weight: 700; font-size: 0.9rem; }
  .visit-card dd { margin: 0; color: var(--muted); font-size: 0.93rem; }
  .visit-card dd a { color: var(--brick); font-weight: 700; text-decoration-thickness: 1px; text-underline-offset: 3px; }
  .visit-card dd a:hover { color: var(--cocoa); }
  .site-footer { border-top: 1px solid var(--line); padding: 24px 0 34px; }
  .footer-inner { display: flex; justify-content: space-between; gap: 18px; flex-wrap: wrap; color: var(--muted); font-size: 0.9rem; }
  .footer-inner p { margin: 0; }
  .reveal { opacity: 0; transform: translateY(16px); transition: opacity 0.55s ease, transform 0.55s ease; }
  .reveal.is-visible { opacity: 1; transform: none; }
  @media (max-width: 900px) {
    .masthead, .menu-layout, .story-grid, .visit-grid, .section-head { grid-template-columns: 1fr; gap: 30px; }
    .masthead { padding: 48px 0 44px; }
    .nav { display: none; }
    .section { padding: 48px 0; }
    .story-art { order: 2; }
  }
  @media (max-width: 520px) {
    .shell { width: min(100% - 32px, 1180px); }
    body { font-size: 16px; }
    h1 { font-size: 2.75rem; }
    .header-inner { padding: 14px 0; }
    .brand { font-size: 1.25rem; }
    .header-button { padding: 9px 12px; font-size: 0.85rem; }
    .button { width: 100%; }
    .header-button { width: auto; }
    .actions { align-items: stretch; }
    .visit-card dl div { grid-template-columns: 1fr; gap: 2px; }
  }
  @media (prefers-reduced-motion: reduce) {
    html { scroll-behavior: auto; }
    *, *::before, *::after { transition-duration: 0.01ms !important; animation-duration: 0.01ms !important; }
    .reveal { opacity: 1; transform: none; }
  }
</style>
</head>
<body>
<a class="skip-link" href="#menu">Skip to today's bake</a>
<header class="site-header">
  <div class="shell header-inner">
    <a class="brand" href="#top">Mama Tee's <span>Bakery</span></a>
    <nav class="nav" aria-label="Primary">
      <a href="#menu">Today's bake</a>
      <a href="#story">Our story</a>
      <a href="#visit">Visit</a>
    </nav>
    <a class="button header-button" href="https://wa.me/23276123456?text=Hello%20Mama%20Tee's%2C%20I%20would%20like%20to%20place%20an%20order.">Order on WhatsApp</a>
  </div>
</header>
<main id="top">
  <section class="shell masthead">
    <div>
      <p class="eyebrow">Freetown · baking since 1998</p>
      <h1>Bread still warm from the oven.</h1>
      <p class="lede">Mama Tee's is a family bakery on Wilkinson Road. We start at 4am, shape every loaf by hand, and sell out most mornings. Send us a WhatsApp message and we'll set aside your bread for pickup.</p>
      <div class="actions">
        <a class="button" href="https://wa.me/23276123456?text=Hello%20Mama%20Tee's%2C%20I%20would%20like%20to%20place%20an%20order.">Order on WhatsApp</a>
        <a class="text-link" href="#menu">See today's bake</a>
      </div>
      <p class="open-note"><span class="dot" aria-hidden="true"></span> Open today 6am–2pm · 12 Wilkinson Road, Freetown</p>
    </div>
    <figure class="illustration reveal">
      <svg viewBox="0 0 520 420" role="img" aria-labelledby="bread-title">
        <title id="bread-title">A round loaf of bread on a wooden board beside a cup of coffee</title>
        <rect width="520" height="420" rx="12" fill="#efe2cf"/>
        <circle cx="410" cy="92" r="60" fill="#e7b25c"/>
        <rect x="52" y="300" width="416" height="26" rx="9" fill="#b98145"/>
        <ellipse cx="252" cy="258" rx="174" ry="84" fill="#2a1c16" opacity="0.12"/>
        <path d="M96 250c0-76 68-130 154-130s154 54 154 130c0 52-58 86-154 86s-154-34-154-86z" fill="#c98a43"/>
        <path d="M128 238c24-60 82-96 146-92 22 1 42 7 58 17-28 10-52 30-68 56-20 32-54 52-100 52-14 0-26-11-36-33z" fill="#ddb06b"/>
        <path d="M174 176c22 16 48 25 78 27M152 204c28 20 64 31 108 33M218 152c16 8 34 12 54 13" fill="none" stroke="#8f5c2b" stroke-width="7" stroke-linecap="round"/>
        <rect x="344" y="194" width="86" height="92" rx="10" fill="#fffaf2" stroke="#2a1c16" stroke-width="4"/>
        <path d="M430 218h14c16 0 28 12 28 27s-12 27-28 27h-14" fill="none" stroke="#2a1c16" stroke-width="6"/>
        <path d="M366 182c-8-12 8-18 0-30M392 182c-8-12 8-18 0-30" fill="none" stroke="#6a584a" stroke-width="4" stroke-linecap="round"/>
        <rect x="82" y="330" width="96" height="26" rx="4" fill="#a8452f"/>
        <path d="M104 343h52" stroke="#f6efe3" stroke-width="3" stroke-linecap="round"/>
      </svg>
      <figcaption><span>Round country loaf, baked this morning</span><span>12 Wilkinson Road</span></figcaption>
    </figure>
  </section>

  <section id="menu" class="section">
    <div class="shell">
      <div class="section-head reveal">
        <div>
          <p class="eyebrow">Today's bake</p>
          <h2>What came out of the oven this morning.</h2>
        </div>
        <p class="section-note">Prices are in leones. We bake small batches, so message us before 11am if you want a loaf held at the counter.</p>
      </div>
      <div class="menu-layout">
        <ul class="menu-list reveal">
          <li class="menu-item">
            <h3>Sourdough loaf</h3>
            <span class="price">SLL 45</span>
            <p>48-hour ferment, local whole wheat, a dark crackling crust.</p>
          </li>
          <li class="menu-item">
            <h3>Chinchinga bread</h3>
            <span class="price">SLL 50</span>
            <p>Grilled sugar-cane loaf, the one people queue for on Saturdays.</p>
          </li>
          <li class="menu-item">
            <h3>Butter croissant</h3>
            <span class="price">SLL 25</span>
            <p>Laminated by hand, baked until the layers open up.</p>
          </li>
          <li class="menu-item">
            <h3>Ginger cake slice</h3>
            <span class="price">SLL 30</span>
            <p>Dark cane sugar, fresh ginger, a spoon of honey from Bo.</p>
          </li>
        </ul>
        <aside class="note-card reveal">
          <h3>How ordering works</h3>
          <p>Send a WhatsApp with your name, the items and the time you'll collect. We reply with the total and keep your bag behind the counter.</p>
          <ol class="steps">
            <li>Message us on WhatsApp.</li>
            <li>Tell us what you want and when you'll arrive.</li>
            <li>Pay at pickup with cash or mobile money.</li>
          </ol>
          <a class="button button-light" href="https://wa.me/23276123456?text=Hello%20Mama%20Tee's%2C%20I%20would%20like%20to%20place%20an%20order.">Message Mama Tee</a>
        </aside>
      </div>
    </div>
  </section>

  <section id="story" class="section">
    <div class="shell story-grid">
      <figure class="story-art reveal">
        <svg viewBox="0 0 440 340" role="img" aria-labelledby="oven-title">
          <title id="oven-title">Three loaves cooling on a rack in front of a warm oven</title>
          <rect width="440" height="340" rx="10" fill="#efe2cf"/>
          <rect x="44" y="48" width="352" height="176" rx="12" fill="#2a1c16"/>
          <rect x="64" y="68" width="312" height="136" rx="6" fill="#d98a2b"/>
          <path d="M64 128h312M64 128v76h312v-76" fill="none" stroke="#9b5c18" stroke-width="5"/>
          <rect x="140" y="190" width="160" height="18" rx="4" fill="#e7b25c"/>
          <path d="M44 268h352M70 268v28M370 268v28" stroke="#8f5c2b" stroke-width="8" stroke-linecap="round"/>
          <ellipse cx="126" cy="270" rx="62" ry="36" fill="#c98a43"/>
          <path d="M88 262c18 10 48 12 76 2" fill="none" stroke="#8f5c2b" stroke-width="5" stroke-linecap="round"/>
          <ellipse cx="220" cy="270" rx="62" ry="36" fill="#ddb06b"/>
          <path d="M182 262c18 10 48 12 76 2" fill="none" stroke="#8f5c2b" stroke-width="5" stroke-linecap="round"/>
          <ellipse cx="314" cy="270" rx="62" ry="36" fill="#c98a43"/>
          <path d="M276 262c18 10 48 12 76 2" fill="none" stroke="#8f5c2b" stroke-width="5" stroke-linecap="round"/>
        </svg>
        <figcaption>Three loaves cooling before the 6am opening.</figcaption>
      </figure>
      <div class="reveal">
        <p class="eyebrow">Our story</p>
        <h2>Started with one oven and a queue before sunrise.</h2>
        <p class="body-copy">Mama Tee opened the bakery in 1998 with one second-hand oven and a recipe for chinchinga bread from her grandmother. The first customers came before daylight, and the habit stuck.</p>
        <p class="body-copy">Today her daughters run the counter, her son feeds the sourdough starter, and the bakery still closes when the shelves are empty. Nothing is baked the day before.</p>
        <p class="quote">“If it isn't good enough for my own table, it doesn't go in the bag.”</p>
        <p class="signature">— Mama Tee, Freetown</p>
      </div>
    </div>
  </section>

  <section id="visit" class="section">
    <div class="shell visit-grid">
      <div class="reveal">
        <p class="eyebrow">Visit the bakery</p>
        <h2>Find us on Wilkinson Road.</h2>
        <p class="body-copy">We are the yellow shop with the red door, a short walk from the junction. There are three stools by the window if you want to eat a croissant while it is still warm.</p>
        <p class="body-copy">Pickup is fastest before 10am. For birthdays and weddings, message us at least two days ahead.</p>
      </div>
      <address class="visit-card reveal">
        <h3>Mama Tee's Bakery</h3>
        <p>12 Wilkinson Road<br>Freetown, Sierra Leone</p>
        <dl>
          <div><dt>Hours</dt><dd>Monday–Saturday, 6am–2pm</dd></div>
          <div><dt>Sunday</dt><dd>Closed. We rest and feed the starter.</dd></div>
          <div><dt>WhatsApp</dt><dd><a href="https://wa.me/23276123456">+232 76 123 456</a></dd></div>
        </dl>
      </address>
    </div>
  </section>
</main>
<footer class="site-footer">
  <div class="shell footer-inner">
    <p>Mama Tee's Bakery · 12 Wilkinson Road, Freetown</p>
    <p>Baked here since 1998.</p>
  </div>
</footer>
<script>
  (function () {
    var items = document.querySelectorAll('.reveal');
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!('IntersectionObserver' in window) || reduce) {
      for (var i = 0; i < items.length; i++) items[i].classList.add('is-visible');
      return;
    }
    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });
    for (var j = 0; j < items.length; j++) observer.observe(items[j]);
  })();
</script>
</body>
</html>
`
