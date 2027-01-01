// Privacy Policy & Affiliate Disclosure page (/privacy)
// Pure HTML shared by browser router (src/main.js) and build-time prerender (scripts/prerender.js).

export function renderPrivacyPageHtml() {
  return `
    <article class="info-page" aria-labelledby="privacy-page-title">
      <nav class="breadcrumbs" aria-label="Breadcrumb">
        <ol>
          <li><a href="/">Home</a></li>
          <li aria-current="page">Privacy Policy</li>
        </ol>
      </nav>

      <header class="info-header">
        <h1 id="privacy-page-title" class="section-title">Privacy Policy &amp; Affiliate Disclosure</h1>
        <p class="section-lead">
          AiRigBuilder keeps data collection minimal. This page explains what we store, why we store it, who processes it, and how outbound merchant links work.
        </p>
      </header>

      <div class="info-sections">
        <section class="info-card" aria-labelledby="privacy-alerts-title">
          <h2 id="privacy-alerts-title">Price-Alert Email Addresses</h2>
          <p>
            If you sign up for a GPU price-drop alert, we store your <strong>email address</strong>, the <strong>GPU you selected</strong>, and your <strong>target price</strong>.
          </p>
          <p>
            We use this information only to send you a double opt-in confirmation email and a one-time notification when our weekly tracked median price drops to or below your target. We do not send newsletters, and we do not sell or share your email address for marketing.
          </p>
        </section>

        <section class="info-card" aria-labelledby="privacy-clicks-title">
          <h2 id="privacy-clicks-title">Outbound Click Counters</h2>
          <p>
            When you click an outbound merchant button on the site, we record an aggregate click count containing the <strong>merchant name and GPU or product identifier only</strong>.
          </p>
          <p>
            We do not store your IP address, user agent, browser fingerprint, or advertising cookies in these click counters, and we do not track you across other websites. Visitor IP addresses are processed temporarily in Upstash to prevent alert sign-up abuse and are not stored in the click counters.
          </p>
        </section>

        <section class="info-card" aria-labelledby="privacy-processors-title">
          <h2 id="privacy-processors-title">Data Processors</h2>
          <p>We rely on three service providers to run the site and its price-drop alert feature:</p>
          <ul class="info-list">
            <li><strong>Upstash:</strong> Redis storage for price-drop alert records and aggregate click counters.</li>
            <li><strong>Resend:</strong> Transactional email delivery for double opt-in confirmations and one-time price-drop notifications.</li>
            <li><strong>Vercel:</strong> Website hosting, static page delivery, and serverless API execution (standard hosting infrastructure logs apply at the platform level).</li>
          </ul>
        </section>

        <section class="info-card" aria-labelledby="privacy-unsubscribe-title">
          <h2 id="privacy-unsubscribe-title">How to Unsubscribe</h2>
          <p>
            Every confirmation email and price-drop alert email includes a one-click unsubscribe link. Clicking it immediately stops and removes that alert. Active alerts also stop automatically after they fire once.
          </p>
        </section>

        <section class="info-card" aria-labelledby="privacy-delete-title">
          <h2 id="privacy-delete-title">How to Request Data Deletion</h2>
          <p>
            To have all stored data associated with your email address deleted, email <a href="mailto:contact@airigbuilder.com" class="info-contact-link">contact@airigbuilder.com</a> from (or naming) the email address you used when signing up. We will delete your alert records and confirm once complete.
          </p>
        </section>

        <section class="info-card" aria-labelledby="privacy-affiliate-title">
          <h2 id="privacy-affiliate-title">Affiliate Disclosure</h2>
          <p>
            Outbound merchant links on AiRigBuilder are affiliate links. When you click through and buy hardware or rent cloud GPUs, we may earn a small referral commission or credit at no additional cost to you.
          </p>
          <ul class="info-list">
            <li><strong>Amazon Associates:</strong> As an Amazon Associate, AiRigBuilder earns from qualifying purchases.</li>
            <li><strong>eBay Partner Network:</strong> Outbound eBay links use eBay Partner Network attribution to help fund weekly hardware tracking.</li>
            <li><strong>Other referral partners:</strong> Links to RunPod and Vast.ai may also carry referral attribution.</li>
          </ul>
          <p>
            Affiliate relationships do not change how we calculate tracked GPU prices or hardware fit math. See <a href="/about">About AiRigBuilder</a> for our pricing methodology.
          </p>
        </section>
      </div>
    </article>
  `;
}
