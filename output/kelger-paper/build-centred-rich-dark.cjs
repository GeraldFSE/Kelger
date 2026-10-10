const fs=require('node:fs');
const path=require('node:path');
const {Resvg}=require('/tmp/kelger-figure.Gf2YU0/node_modules/@resvg/resvg-js');
let svg=fs.readFileSync(path.join(__dirname,'kelger-paper-overview-centred.svg'),'utf8');
const artData=`data:image/png;base64,${fs.readFileSync(path.join(__dirname,'feature-illustrations.png')).toString('base64')}`;
function art(part,x,y,w,h){const s=Math.min(w/724,h/724);return `<svg x="${x+(w-724*s)/2}" y="${y}" width="${724*s}" height="${724*s}" viewBox="${724*part} 0 724 724" overflow="hidden"><image href="${artData}" width="2172" height="724"/></svg>`;}
svg=svg.replaceAll('<image href="data:image/jpeg','<image filter="url(#darkCapture)" href="data:image/jpeg');
svg=svg.replace('<defs>','<defs><filter id="darkCapture" color-interpolation-filters="sRGB"><feComponentTransfer><feFuncR type="linear" slope="-.89" intercept=".955"/><feFuncG type="linear" slope="-.89" intercept=".955"/><feFuncB type="linear" slope="-.89" intercept=".955"/></feComponentTransfer><feColorMatrix type="hueRotate" values="180"/></filter>');
svg=svg.replaceAll('fill="#f9fafc"','fill="#111114"');
svg=svg.replace('width="1000" height="340" fill="#fff"','width="1000" height="340" fill="#111114"');
svg=svg.replaceAll('fill="#16181d"','fill="#f2f3f6"');
for(const c of ['#636873','#626975','#5b6574','#777c86'])svg=svg.replaceAll(`fill="${c}"`,'fill="#aeb5c4"');
svg=svg.replace('Explore which parameters matter.','Test what matters most.');
svg=svg.replace('Actual interface captures and simulation output from the inventory-v1 example.','Interface captures colour-treated for this figure, not native dark mode. Inventory-v1 output; supporting graphics are illustrative.');
svg=svg.replace('#293e74','#254899').replace('#665b93','#785cac');
const extra=`<g>${art(0,70,128,278,186)}${art(1,92,949,145,146)}${art(2,1788,853,163,136)}<g transform="translate(406 427)" fill="none" stroke="#93b6ed" stroke-width="2.5" opacity=".9"><path d="M-8 28H49C70 28 69 0 47-1C40-27 5-25 1 0C-22-5-30 27-8 28Z"/><path d="M19 19v28m-10-10 10 10 10-10"/></g><g transform="translate(476 659)"><circle r="18" fill="#2d5a45" fill-opacity=".4" stroke="#8cbda1"/><path d="m-8 0 6 6 11-13" fill="none" stroke="#b9e1c9" stroke-width="2"/></g></g>`;
const end=svg.lastIndexOf('</svg>');svg=svg.slice(0,end)+extra+svg.slice(end);
fs.writeFileSync(path.join(__dirname,'kelger-paper-overview-centred-rich-dark.svg'),svg);
fs.writeFileSync(path.join(__dirname,'kelger-paper-overview-centred-rich-dark.png'),new Resvg(svg,{font:{loadSystemFonts:true}}).render().asPng());
