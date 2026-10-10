const fs=require('node:fs');
const path=require('node:path');
const {Resvg}=require('/tmp/kelger-figure.Gf2YU0/node_modules/@resvg/resvg-js');
const base=__dirname;
let svg=fs.readFileSync(path.join(base,'kelger-paper-overview-keynote.svg'),'utf8');
const avatars=`data:image/png;base64,${fs.readFileSync(path.join(base,'student-avatars.png')).toString('base64')}`;
svg=svg.replace('height="1950" viewBox="0 0 2048 1300"','height="2355" viewBox="0 0 2048 1570"');
svg=svg.replace('<rect width="2048" height="1300"','<rect width="2048" height="1570"');
svg=svg.replace('y="1289"','y="1550"');
svg=svg.replace('Supporting feature graphics are illustrative, not research results.','Feature graphics and student avatars are illustrative, not participant feedback or research results.');
const panel=`
<defs><linearGradient id="peopleGlow" x2="1" y2="1"><stop stop-color="#152750"/><stop offset=".5" stop-color="#34316c"/><stop offset="1" stop-color="#785594"/></linearGradient><clipPath id="peopleClip"><rect x="24" y="1284" width="1120" height="238" rx="26"/></clipPath></defs>
<g font-family="Helvetica Neue, Arial, sans-serif" fill="#f5f5f7">
<g clip-path="url(#peopleClip)"><rect x="24" y="1284" width="1120" height="238" fill="url(#peopleGlow)"/><image href="${avatars}" x="570" y="1300" width="555" height="230" preserveAspectRatio="xMidYMid meet"/><text x="60" y="1330" font-size="14" fill="#cecaff" font-weight="600">PEOPLE AT THE CENTRE</text><text x="60" y="1385" font-size="34" font-weight="600">Designed for</text><text x="60" y="1429" font-size="34" font-weight="600">student modellers.</text><text x="60" y="1484" font-size="17" fill="#d3d6ed">A student-built project exploring usability.</text></g>
<rect x="1160" y="1284" width="864" height="238" rx="26" fill="#141721" stroke="#323646"/>
<text x="1198" y="1330" font-size="14" fill="#acb7cc" font-weight="600">A STUDENT PROJECT BY</text>
<text x="1198" y="1382" font-size="34" font-weight="600">UTC2704 · Team 2</text>
<text x="1198" y="1430" font-size="25" font-weight="500">Residential College 4</text>
<text x="1198" y="1473" font-size="21" fill="#bdc7da">National University of Singapore</text>
</g>`;
const end=svg.lastIndexOf('</svg>');
svg=svg.slice(0,end)+panel+svg.slice(end);
fs.writeFileSync(path.join(base,'kelger-paper-overview-community.svg'),svg);
fs.writeFileSync(path.join(base,'kelger-paper-overview-community.png'),new Resvg(svg,{font:{loadSystemFonts:true}}).render().asPng());
