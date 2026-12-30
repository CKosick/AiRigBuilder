// About AiRigBuilder page (/about)
// Pure HTML shared by browser router (src/main.js) and build-time prerender (scripts/prerender.js).

export function renderAboutPageHtml() {
  return `
    <article class="info-page" aria-labelledby="about-page-title">
      <nav class="breadcrumbs" aria-label="Breadcrumb">
        <ol>
          <li><a href="/">Home</a></li>
          <li aria-current="page">About</li>
        </ol>
      </nav>

      <header class="info-header">
        <h1 id="about-page-title" class="section-title">About AiRigBuilder</h1>
        <p class="section-lead">
          Independent local AI hardware intelligence: real used GPU prices, VRAM fit math, and total-cost build comparisons without sponsored rankings.
        </p>
      </header>

      <div class="info-sections">
        <section class="info-card" aria-labelledby="about-who-title">
          <h2 id="about-who-title">Who Runs AiRigBuilder</h2>
          <p>
            AiRigBuilder is an independent project built and maintained by <strong>Cliff Kosick</strong>. It exists to help people running open-weights LLMs at home answer a straightforward question: what hardware actually fits the model I want, and what does it really cost compared to renting cloud GPUs?
          </p>
        </section>

        <section class="info-card" aria-labelledby="about-methodology-title">
          <h2 id="about-methodology-title">How GPU Prices Are Collected</h2>
          <p>
            Tracked GPU prices are <strong>medians of sold eBay listings from the weekly price run</strong>—not asking prices, MSRP estimates, or cherry-picked deals.
          </p>
          <ul class="info-list">
            <li>Each weekly run filters out broken or for-parts cards, empty boxes, untested listings, wrong variants, and multi-card lots.</li>
            <li>Targets require a minimum usable sample count before updating; cards with insufficient data or large unreviewed swings are held at their prior tracked price rather than guessed.</li>
            <li>Every GPU detail page shows its tracked median alongside the usable listing count and sold-date window used for that run.</li>
          </ul>
          <p>
            Explore the latest tracked medians on the <a href="/tracker">GPU Price Tracker</a>, or read how outbound links and alert data are handled on our <a href="/privacy">Privacy Policy</a> page.
          </p>
        </section>

        <section class="info-card" aria-labelledby="about-report-title">
          <h2 id="about-report-title">Report a Wrong Price</h2>
          <p>
            Hardware markets move fast and listing filters can occasionally miss an outlier. If a tracked GPU price, build-sheet part price, spec, or merchant link looks wrong, email <a href="mailto:contact@airigbuilder.com" class="info-contact-link">contact@airigbuilder.com</a> with the page URL and what you spotted so we can verify and fix it.
          </p>
        </section>

        <section class="info-card" aria-labelledby="about-contact-title">
          <h2 id="about-contact-title">Contact</h2>
          <p>
            For price corrections, data-deletion requests, or general questions, reach us at <a href="mailto:contact@airigbuilder.com" class="info-contact-link">contact@airigbuilder.com</a>.
          </p>
        </section>
      </div>
    </article>
  `;
}
