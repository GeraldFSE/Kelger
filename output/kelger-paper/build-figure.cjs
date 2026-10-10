const fs = require('node:fs');
const path = require('node:path');
const { Resvg } = require('/tmp/kelger-figure.Gf2YU0/node_modules/@resvg/resvg-js');
const base = __dirname;
const image = name => `data:image/jpeg;base64,${fs.readFileSync(path.join(base,name)).toString('base64')}`;
function crop(name,x,y,w,h,vb) { const [vx,vy,vw,vh]=vb.split(' ').map(Number); const s=Math.min(w/vw,h/vh); return `<svg x="${x+(w-vw*s)/2}" y="${y}" width="${vw*s}" height="${vh*s}" viewBox="${vb}" overflow="hidden"><image xlink:href="${image(name)}" width="1991" height="1748"/></svg>`; }
const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="2400" height="1787" viewBox="0 0 1800 1340">
<defs>
 <linearGradient id="bg" x2="1" y2="1"><stop stop-color="#f5f7fb"/><stop offset="1" stop-color="#e8eaf1"/></linearGradient>
 <linearGradient id="hero" x2="1" y2="1"><stop stop-color="#092b70"/><stop offset=".5" stop-color="#3569df"/><stop offset="1" stop-color="#b0a2e6"/></linearGradient>
 <linearGradient id="pale" x2="1" y2="1"><stop stop-color="#e7efff"/><stop offset="1" stop-color="#f4edff"/></linearGradient>
 <clipPath id="model"><rect x="40" y="328" width="1100" height="496" rx="20"/></clipPath>
 <clipPath id="edit"><rect x="1180" y="180" width="570" height="680" rx="20"/></clipPath>
 <clipPath id="chart"><rect x="58" y="925" width="970" height="230" rx="12"/></clipPath>
</defs>
<rect width="1800" height="1340" fill="url(#bg)"/>
<g font-family="Helvetica Neue, Arial, sans-serif" fill="#15171c">
 <rect x="28" y="28" width="1124" height="262" rx="28" fill="url(#hero)"/>
 <text x="66" y="153" font-size="110" font-weight="700" letter-spacing="-5" fill="white">Kelger</text>
 <text x="71" y="205" font-size="25" fill="#f4f6ff">Web-based System Dynamics modelling</text>
 <text x="71" y="255" font-size="16" fill="#e2eaff" letter-spacing="2">BUILD SYSTEMS. EXPLORE THEIR BEHAVIOUR.</text>
 <rect x="1172" y="28" width="600" height="846" rx="28" fill="white"/>
 <text x="1206" y="77" font-size="15" font-weight="600" fill="#57667b">B / DEFINE</text>
 <text x="1206" y="120" font-size="30" font-weight="600">Equations &amp; units</text>
 <text x="1206" y="153" font-size="18" fill="#636974">Set stock levels and net rates.</text>
 <g clip-path="url(#edit)">${crop('inspector-full.png',1200,175,548,680,'16 120 483 693')}</g>
 <rect x="28" y="310" width="1124" height="564" rx="28" fill="white"/>
 <text x="62" y="353" font-size="15" font-weight="600" fill="#57667b">A / BUILD</text>
 <text x="62" y="394" font-size="30" font-weight="600">A canvas for stocks, flows &amp; feedback</text>
 <text x="62" y="425" font-size="18" fill="#636974">Inventory model with demand, replenishment and delivery delay.</text>
 ${crop('canvas-full.png',55,448,1070,388,'180 635 1630 700')}
 <rect x="28" y="894" width="1020" height="418" rx="28" fill="white"/>
 <text x="61" y="934" font-size="15" font-weight="600" fill="#57667b">C / COMPARE</text>
 <text x="61" y="974" font-size="27" font-weight="600">Baseline vs. a longer delivery delay</text>
 ${crop('delay-comparison.png',63,990,950,302,'610 1140 775 385')}
 <rect x="1070" y="894" width="702" height="418" rx="28" fill="url(#pale)"/>
 <text x="1107" y="941" font-size="15" font-weight="600" fill="#57667b">THE MODELLING WORKFLOW</text>
 <text x="1107" y="992" font-size="29" font-weight="600">Build. Define. Simulate.</text>
 <text x="1107" y="1037" font-size="20" fill="#475268">Adjust parameters and delays.</text>
 <text x="1107" y="1070" font-size="20" fill="#475268">Compare behaviour across runs.</text>
 <text x="1107" y="1132" font-size="15" fill="#637083">Actual interface captures · inventory-v1 example</text>
</g></svg>`;
fs.writeFileSync(path.join(base,'kelger-paper-overview.svg'),svg);
fs.writeFileSync(path.join(base,'kelger-paper-overview.png'),new Resvg(svg,{font:{loadSystemFonts:true}}).render().asPng());
