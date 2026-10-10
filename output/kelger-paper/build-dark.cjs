const fs = require('node:fs');
const path = require('node:path');
const { Resvg } = require('/tmp/kelger-figure.Gf2YU0/node_modules/@resvg/resvg-js');
let svg = fs.readFileSync(path.join(__dirname, 'kelger-paper-overview.svg'), 'utf8');
svg = svg.replaceAll('#f5f7fb', '#030406').replaceAll('#e8eaf1', '#080b14')
  .replaceAll('#15171c', '#f5f5f7').replaceAll('#57667b', '#a8b6d0')
  .replaceAll('#636974', '#a5a9b4').replaceAll('#475268', '#d9e0f4')
  .replaceAll('#637083', '#aab6d4')
  .replaceAll('#092b70', '#06142b').replaceAll('#3569df', '#143dcc').replaceAll('#b0a2e6', '#944cf4')
  .replaceAll('#e7efff', '#111a3c').replaceAll('#f4edff', '#372065')
  .replaceAll('rx="28" fill="white"', 'rx="28" fill="#101216" stroke="#282c35" stroke-width="1"');
svg = svg.replace('</defs>', `<radialGradient id="glow"><stop stop-color="#4ee9ff" stop-opacity=".85"/><stop offset="1" stop-color="#4ee9ff" stop-opacity="0"/></radialGradient>
<linearGradient id="ribbon" x2="1" y2="1"><stop stop-color="#69e7ff"/><stop offset=".45" stop-color="#a4b9ff"/><stop offset="1" stop-color="#d084ff"/></linearGradient>
<clipPath id="hero-clip"><rect x="28" y="28" width="1124" height="262" rx="28"/></clipPath>
<clipPath id="canvas-crop"><rect x="138" y="448" width="904" height="388" rx="14"/></clipPath>
<clipPath id="plot-crop"><rect x="234" y="990" width="608" height="302" rx="14"/></clipPath>
</defs>`);
svg = svg.replace('<text x="66"', `<g clip-path="url(#hero-clip)"><ellipse cx="1030" cy="25" rx="270" ry="235" fill="url(#glow)"/><path d="M 850 -90 C 690 60 1200 140 940 350" fill="none" stroke="url(#ribbon)" stroke-width="5" opacity=".9"/><path d="M 890 -100 C 730 60 1240 140 980 360" fill="none" stroke="url(#ribbon)" stroke-width="1.5" opacity=".65"/></g><text x="66"`);
svg = svg.replace('font-size="110"', 'font-size="122"');
svg = svg.replace('Build. Define. Simulate.', 'See the system.');
svg = svg.replace('font-size="29"', 'font-size="48"');
svg = svg.replace('Adjust parameters and delays.', 'Change a parameter.');
svg = svg.replace('Compare behaviour across runs.', 'Compare what happens next.');
svg = svg.replace('Actual interface captures · inventory-v1 example', 'Real Kelger interface · inventory-v1');
svg = svg.replace('</g></svg>', `<path d="M1108 1238 C1190 1238 1205 1180 1270 1190 S1390 1270 1450 1204 S1570 1150 1725 1190" fill="none" stroke="url(#ribbon)" stroke-width="3" opacity=".65"/></g></svg>`);
fs.writeFileSync(path.join(__dirname, 'kelger-paper-overview-dark.svg'), svg);
fs.writeFileSync(path.join(__dirname, 'kelger-paper-overview-dark.png'), new Resvg(svg, {font:{loadSystemFonts:true}}).render().asPng());
