'use strict';
// Ten-foot UX: text must be readable from about 3 m on the 1920x1080 canvas.
// Body text is 28 px, secondary text 24 px, and no control label is below
// 24 px. This walks the stylesheet in cascade order and fails on any selector
// whose final font-size is under 24 px unless it is listed below with a reason.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');

const css=fs.readFileSync(require.resolve('../css/app.css'),'utf8').replace(/\/\*[\s\S]*?\*\//g,'');
const finalSize=new Map();
css.replace(/([^{}]+)\{([^{}]*)\}/g,(whole,selectors,body)=>{
  const match=body.match(/(?:^|;)\s*font-size\s*:\s*([\d.]+)px/g);
  if(!match)return whole;
  const size=Number(match[match.length-1].replace(/[^\d.]/g,''));
  selectors.split(',').map(selector=>selector.trim().replace(/\s+/g,' ').replace(/ ?> ?/g,'>')).filter(Boolean).forEach(selector=>finalSize.set(selector,size));
  return whole;
});
const size=selector=>finalSize.get(selector);

// Not viewer text, or not rendered by the current markup.
const allowed={
  '.brand-copy small':'the "TV" part of the logo lock-up',
  '.kicker':'kicker line is permanently hidden',
  'footer':'no footer is rendered',
  '.house-label':'not rendered','.housemates span':'not rendered','.nav-item>i':'not rendered','.cat-role-row span':'not rendered',
  '.tile-label':'tiles are not rendered','.tile-detail':'tiles are not rendered','.hero p':'hero copy is not rendered',
  '.media-play':'legacy list-row glyph, not text',
  '.media-badge.unavailable':'20 px status badge shares one line with the title; the same state is repeated in the 24 px detail line'
};

test('no selector ends below 24 px outside the documented exceptions',()=>{
  const small=Array.from(finalSize).filter(([selector,value])=>value<24&&!allowed[selector]).map(([selector,value])=>selector+' = '+value+'px');
  assert.deepEqual(small,[]);
  Object.keys(allowed).forEach(selector=>assert(finalSize.has(selector),selector+' exception is stale'));
});

test('unstyled text inherits a 24 px floor',()=>{
  assert.equal(size('body'),24);
});

test('body text is 28 px and secondary text is 24 px',()=>{
  ['.panel>p','.empty p','.modal p','.media-card-copy strong','.home-media-row .media-card-copy strong','.stat','.toggle-row','.settings-grid .stat','.settings-grid .toggle-row',
    '.transfer-live strong','.device-copy strong','.storage-cleanup-row','.toast','.scan-state','.player-buffer'].forEach(selector=>assert(size(selector)>=28,selector+' = '+size(selector)));
  ['.media-card-copy small','.home-media-row .media-card-copy small','.stat small','.toggle-row small','.device-copy small','.device-state','.transfer-detail','.transfer-live span',
    '.storage-cleanup-row small','.section-head span','.library-toolbar span','.source-crumbs','.receiver-pill','.transfer-pill small','.player-status','.player-timeline','.track-menu-label'
  ].forEach(selector=>assert(size(selector)>=24,selector+' = '+size(selector)));
});

test('every control label is at least 24 px',()=>{
  ['.nav-item','.primary','.secondary','.toolbar-actions .secondary','.toolbar-actions .primary','.settings-grid .secondary','.settings-grid .primary','.scan-state .secondary',
    '.track-option','.player-actions-essential .player-action','.player-actions-essential .primary-player-action','.modal input'
  ].forEach(selector=>assert(size(selector)>=24,selector+' = '+size(selector)));
});

test('larger rows keep their layout: clipped one-line text and room for the labels',()=>{
  const raw=fs.readFileSync(require.resolve('../css/app.css'),'utf8');
  assert(raw.includes('.stat strong,.stat small,.toggle-row strong,.toggle-row small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'),'name and detail sit on separate clipped lines');
  assert(raw.includes('.media-card-copy strong{font-size:28px;line-height:1.2}'),'card height must not depend on the substituted font');
  assert(raw.includes('.queue-row{flex-direction:column;align-items:stretch;gap:12px}'),'Up Next names get the full row width above their buttons');
  assert(raw.includes('grid-template-columns:112px minmax(0,1fr) 112px;'),'player clock columns fit h:mm:ss at 24 px');
  assert(raw.includes('.settings-grid{height:auto;grid-template-columns:repeat(2,minmax(0,1fr));'),'Settings cards take their natural height');
});
