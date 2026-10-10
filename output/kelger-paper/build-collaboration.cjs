const fs=require('node:fs');
const path=require('node:path');
const {Resvg}=require('/tmp/kelger-figure.Gf2YU0/node_modules/@resvg/resvg-js');
let svg=fs.readFileSync(path.join(__dirname,'kelger-paper-overview-community.svg'),'utf8');
function cursor(x,y,name,color,width){return `<g transform="translate(${x} ${y})"><path d="M0 0 9 31 15 19 29 17Z" fill="${color}" stroke="white" stroke-width="2.5" stroke-linejoin="round"/><rect x="20" y="28" width="${width}" height="30" rx="8" fill="${color}"/><text x="30" y="49" font-family="Helvetica Neue, Arial, sans-serif" font-size="15" font-weight="600" fill="white">${name}</text></g>`;}
const overlay=`<g>${cursor(182,491,'Alex','#7545d8',58)}${cursor(753,595,'Sam','#087d75',57)}${cursor(506,666,'Jamie','#ba4c24',69)}<text x="1088" y="737" text-anchor="end" font-family="Helvetica Neue, Arial, sans-serif" font-size="12" fill="#666d7a">Illustrative collaboration cursors</text></g>`;
svg=svg.replace('Shared projects. Real-time updates.','Model together. Stay in sync.');
svg=svg.replace('Feature graphics and student avatars are illustrative, not participant feedback or research results.','Feature graphics, avatars and collaboration cursors are illustrative, not participant feedback or research results.');
const end=svg.lastIndexOf('</svg>');
svg=svg.slice(0,end)+overlay+svg.slice(end);
fs.writeFileSync(path.join(__dirname,'kelger-paper-overview-collaboration.svg'),svg);
fs.writeFileSync(path.join(__dirname,'kelger-paper-overview-collaboration.png'),new Resvg(svg,{font:{loadSystemFonts:true}}).render().asPng());
