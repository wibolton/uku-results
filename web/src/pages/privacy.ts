import { REPORT_URL, app } from "../core";
/* Page: privacy and terms. Change the date below whenever the wording changes, and check the wording
   whenever something new is stored in the browser or sent anywhere. */

export function privacy() {
  const out = (href: string, text: string) => `<a href="${href}" target="_blank" rel="noopener">${text}</a>`;
  app.innerHTML = `<div class="pagehead"><h1>Privacy and terms</h1><p class="sub">The short version of how this hobby site works. Last updated 24 December 2026.</p></div>
    <div><div class="about">
      <h2>Privacy</h2>
      <p>There are no accounts, forms, ads or sales here, and the site sets no cookies.</p>
      <h3>Counting visits</h3>
      <p>We use ${out("https://www.goatcounter.com/help/privacy", "GoatCounter")} to see which pages get visited. When you open a page, your browser sends it the page’s address and title, the site you came from and your screen width. Like any web request, it also includes your IP address and browser details.</p>
      <p>GoatCounter keeps counts of pages, referring sites, browsers, operating systems, screen widths, languages and rough location (such as country). It says it doesn’t store your IP address. It holds it in memory, with your browser details, for up to eight hours so one visit isn’t counted twice. Its servers are in Finland and Germany.</p>
      <h3>Hosting</h3>
      <p>The site is hosted on GitHub Pages. GitHub ${out("https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages#data-collection", "logs and stores visitors’ IP addresses")} for security.</p>
      <h3>Kept in your browser</h3>
      <p>Your last filters and the last few clubs, teams and tournaments you opened are saved on your device, so the site can offer them again, as is your best run in the throwing game. To remove them, clear your browser’s site data for wibolton.github.io.</p>
      <h3>Names in the results</h3>
      <p>The results are about events, clubs and teams. They come from published UK Ultimate spreadsheets and results pages, posts to a public mailing list and a few other public sources. The site isn’t meant to list individual players, but team names were typed by hand and a few might include a person’s name.</p>
      <h3>Corrections and removal</h3>
      <p>To have something corrected or removed, ${out(REPORT_URL, "raise an issue on GitHub")}. Issues are public, so don’t include anything private. Older copies of the data may stay in the site’s public history on GitHub.</p>

      <h2>Terms</h2>
      <ul>
        <li>The site is free to use.</li>
        <li>It is unofficial. UK Ultimate doesn’t run or endorse it.</li>
        <li>Results may be wrong or incomplete. The published originals are the official record.</li>
        <li>It is provided as it is, with no promise that it will stay available.</li>
        <li>You’re welcome to quote it or link to it. Please credit UK Ultimate Results.</li>
        <li>We don’t claim to own the underlying results or the club and team names.</li>
        <li>Links to other sites aren’t endorsements. Those sites have their own terms and privacy policies.</li>
        <li>This page may change. The date at the top shows when it last did.</li>
        <li>Nothing here takes away any rights you have by law.</li>
      </ul>
    </div></div>`;
}
