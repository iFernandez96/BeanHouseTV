'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const view=require('../js/source-view');

const entries=[
  {type:'video',name:'clip10.mp4',size:300,modified:100},
  {type:'image',name:'photo2.jpg',size:200,modified:300,takenAt:400},
  {type:'directory',name:'Album'},
  {type:'video',name:'clip2.mp4',size:100,modified:200},
  {type:'image',name:'photo10.jpg',size:400,modified:50}
];

test('normalizes unsupported persisted source view values',()=>{
  assert.equal(view.normalizeFilter('broken'),'all');
  assert.equal(view.normalizeSort('broken'),'name-asc');
});

test('filters media while keeping folder navigation available',()=>{
  assert.deepEqual(view.apply(entries,'images','name-asc').map(item=>item.name),['Album','photo2.jpg','photo10.jpg']);
  assert.deepEqual(view.apply(entries,'videos','name-asc').map(item=>item.name),['Album','clip2.mp4','clip10.mp4']);
});

test('sorts a loaded page by name, date, and size in both directions',()=>{
  assert.deepEqual(view.apply(entries,'all','name-desc').map(item=>item.name),['Album','photo10.jpg','photo2.jpg','clip10.mp4','clip2.mp4']);
  assert.deepEqual(view.apply(entries,'all','date-desc').map(item=>item.name),['Album','photo2.jpg','clip2.mp4','clip10.mp4','photo10.jpg']);
  assert.deepEqual(view.apply(entries,'all','date-asc').map(item=>item.name),['Album','photo10.jpg','clip10.mp4','clip2.mp4','photo2.jpg']);
  assert.deepEqual(view.apply(entries,'all','size-desc').map(item=>item.name),['Album','photo10.jpg','clip10.mp4','photo2.jpg','clip2.mp4']);
  assert.deepEqual(view.apply(entries,'all','size-asc').map(item=>item.name),['Album','clip2.mp4','photo2.jpg','clip10.mp4','photo10.jpg']);
});

test('exposes concise TV labels',()=>{
  assert.equal(view.filterLabel('images'),'Images');
  assert.equal(view.sortLabel('date-desc'),'Newest');
  assert.equal(view.serverSort('date-desc'),'modified');
  assert.equal(view.serverSort('size-asc'),'size');
  assert.equal(view.serverOrder('name-desc'),'desc');
});

test('collects only playable videos for a full-folder queue',()=>{
  assert.deepEqual(view.videoEntries(entries).map(item=>item.name),[],'fixtures without URLs are not queueable');
  assert.deepEqual(view.videoEntries(entries.map(item=>item.type==='video'?{...item,url:'/media/'+item.name}:item)).map(item=>item.name),['clip10.mp4','clip2.mp4']);
});

test('full-folder pagination advances by the server page size and cannot loop',()=>{
  assert.equal(view.nextPageOffset({offset:0,limit:100,hasMore:true},0,60),100);
  assert.equal(view.nextPageOffset({offset:100,limit:100,hasMore:true},100,60),200);
  assert.equal(view.nextPageOffset({offset:200,limit:100,hasMore:false},200,60),null);
  assert.equal(view.nextPageOffset({offset:0,limit:0,hasMore:true},100,0),null,'a stale page cannot move backward and loop');
});
