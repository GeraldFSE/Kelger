const fs=require('node:fs'),path=require('node:path');
const {Resvg}=require('/tmp/kelger-figure.Gf2YU0/node_modules/@resvg/resvg-js');
const data=n=>`data:image/png;base64,${fs.readFileSync(path.join(__dirname,n)).toString('base64')}`;
let svg=fs.readFileSync(path.join(__dirname,'kelger-paper-overview-smooth-centred.svg'),'utf8');
const iconWidth=Number(process.argv[2]),iconHeight=Number(process.argv[3]);
if(!iconWidth||!iconHeight)throw Error('Supply source icon sheet dimensions');
function icon(part,x,y,size){return `<svg x="${x}" y="${y}" width="${size}" height="${size}" viewBox="${part*iconWidth/2} 0 ${iconWidth/2} ${iconHeight}" preserveAspectRatio="xMidYMid slice" overflow="hidden"><image href="${data('clay-feature-icons.png')}" width="${iconWidth}" height="${iconHeight}"/></svg>`;}
const panel=`<g><rect x="24" y="856" width="420" height="390" rx="28" fill="url(#community)" stroke="white" stroke-opacity=".12"/><text x="53" y="902" font-size="14" font-weight="600" fill="#c9d7ff">PEOPLE AT THE CENTRE</text>${icon(0,350,864,72)}<image href="${data('student-avatars.png')}" x="39" y="934" width="390" height="195"/><text x="53" y="1171" font-size="30" font-weight="600" fill="#fff">Model together.</text><text x="53" y="1211" font-size="17" fill="#d1d9ec">Shared projects. Cloud saving.</text></g>`;
const start=svg.indexOf('<g clip-path="url(#c-cloud)">');
const finish=svg.indexOf('<g clip-path="url(#c-results)">');
if(start<0||finish<start)throw Error('Expected tile boundaries not found');
svg=svg.slice(0,start)+panel+svg.slice(finish);
svg=svg.replace('<defs>','<defs><linearGradient id="community" x2="1" y2="1"><stop stop-color="#172c56"/><stop offset=".55" stop-color="#333469"/><stop offset="1" stop-color="#625078"/></linearGradient>');
svg=svg.replace('From relationships','Model validation').replace('to behaviour.','Check before running.');
svg=svg.replace('Supporting graphics are illustrative.','Supporting graphics and student avatars are illustrative, not participant feedback.');
const end=svg.lastIndexOf('</svg>');
svg=svg.slice(0,end)+icon(1,1862,709,90)+svg.slice(end);
fs.writeFileSync(path.join(__dirname,'kelger-paper-overview-clay-community.svg'),svg);
fs.writeFileSync(path.join(__dirname,'kelger-paper-overview-clay-community.png'),new Resvg(svg,{font:{loadSystemFonts:true}}).render().asPng());
