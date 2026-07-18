'use strict';

const assert=require('node:assert');
const fs=require('node:fs');
const path=require('node:path');

const app=fs.readFileSync(path.join(__dirname,'..','js','app.js'),'utf8');

assert(app.includes("if(next==='details')detailReturnRoute=route==='home'?'home':'library'"), 'opening details must remember whether the card came from Home or Library');
assert(app.includes("origin=detailReturnRoute==='home'?'home':'library';render(origin)"), 'Back from details must restore the originating route');
assert(app.includes("if(item.dataset.detail===path)found=item"), 'Back from details must restore the originating media card when it is still visible');

console.log('BeanHouseTV detail return-route contract tests passed');
