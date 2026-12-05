'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const navigation=require('../js/spatial-navigation');

function item(name,region,x,y,width=100,height=50){return{name,region,rect:{left:x,top:y,width,height,right:x+width,bottom:y+height}};}
const options={region:value=>value.region,rect:value=>value.rect};

test('sidebar up and down follow DOM order exactly',()=>{
  const items=[item('home','sidebar',0,0),item('library','sidebar',0,70),item('sources','sidebar',0,140),item('content','content',200,90)];
  assert.equal(navigation.select(items,items[1],'down',options).name,'sources');
  assert.equal(navigation.select(items,items[1],'up',options).name,'home');
  assert.equal(navigation.select(items,items[2],'down',options),null);
});

test('right leaves the sidebar and left never escapes the app',()=>{
  const items=[item('home','sidebar',0,0),item('hero','content',250,0),item('lower','content',250,100)];
  assert.equal(navigation.select(items,items[0],'right',options).name,'hero');
  assert.equal(navigation.select(items,items[0],'left',options),null);
});

test('content grid movement prefers aligned controls and stays out of the sidebar vertically',()=>{
  const items=[item('nav','sidebar',0,90),item('a','content',250,0),item('b','content',400,0),item('c','content',250,100),item('d','content',400,100)];
  assert.equal(navigation.select(items,items[0],'down',options),null);
  assert.equal(navigation.select(items,items[1],'right',options).name,'b');
  assert.equal(navigation.select(items,items[1],'down',options).name,'c');
  assert.equal(navigation.select(items,items[3],'up',options).name,'a');
});

test('modal movement is trapped inside the modal',()=>{
  const items=[item('stay','modal',300,300),item('exit','modal',450,300),item('behind','content',300,200)];
  assert.equal(navigation.select(items,items[0],'right',options).name,'exit');
  assert.equal(navigation.select(items,items[0],'up',options),null);
});

test('an aligned sidebar exit beats a closer diagonal content control',()=>{
  const items=[item('library','sidebar',24,225,277,61),item('play-all','content',1393,241,210,68),item('sort','content',1388,355,193,44)];
  assert.equal(navigation.select(items,items[1],'left',{...options,preferredSidebar:items[0]}).name,'library');
});

test('left exits content through the active route when no content control is aligned',()=>{
  const items=[item('library','sidebar',24,225,277,61),item('sources','sidebar',24,293,277,61),item('up-next','content',1650,225,180,60),item('refresh','content',1500,340,180,44)];
  assert.equal(navigation.select(items,items[2],'left',{...options,preferredSidebar:items[1]}).name,'sources');
});

test('vertical movement advances exactly one visual row without skipping a diagonal row',()=>{
  const items=[
    item('toolbar-left','content',250,0,150,52),item('toolbar-right','content',920,0,150,52),
    item('card-a','content',250,90,180,120),item('card-b','content',450,90,180,120),
    item('card-c','content',250,230,180,120),item('card-d','content',450,230,180,120)
  ];
  const result=navigation.decide(items,items[1],'down',options);
  assert.equal(result.item.name,'card-b');
  assert.equal(result.strategy,'adjacent-row');
  assert.equal(navigation.select(items,items[3],'down',options).name,'card-d');
});

test('horizontal movement stays in the current visual row and never wraps into the next row',()=>{
  const items=[item('a','content',250,0),item('b','content',370,0),item('c','content',250,80),item('d','content',370,80)];
  assert.equal(navigation.select(items,items[0],'right',options).name,'b');
  assert.equal(navigation.select(items,items[1],'right',options),null);
  assert.equal(navigation.select(items,items[2],'left',{...options,preferredSidebar:item('nav','sidebar',0,80)}).region,'sidebar');
});

test('up and down retain the closest column across incomplete source grid rows',()=>{
  const items=[
    item('a','content',250,0),item('b','content',370,0),item('c','content',490,0),item('d','content',610,0),
    item('e','content',250,80),item('f','content',370,80)
  ];
  assert.equal(navigation.select(items,items[1],'down',options).name,'f');
  assert.equal(navigation.select(items,items[5],'up',options).name,'b');
  assert.equal(navigation.select(items,items[2],'down',options).name,'f','an incomplete row chooses its nearest surviving column');
});

test('visual rows tolerate small card height changes from asynchronous artwork',()=>{
  const items=[item('a','content',250,0,180,120),item('b','content',450,3,180,126),item('c','content',250,150,180,120),item('d','content',450,153,180,126)];
  const rows=navigation.visualRows(items,options.rect);
  assert.equal(rows.length,2);
  assert.deepEqual(rows.map(row=>row.entries.map(entry=>entry.item.name)),[['a','b'],['c','d']]);
  assert.equal(navigation.select(items,items[1],'down',options).name,'d');
});

test('modal controls are trapped and follow their visible rows',()=>{
  const items=[item('choice-a','modal',300,100,400,58),item('choice-b','modal',300,170,400,58),item('cancel','modal',440,270,120,58),item('behind','content',300,240,200,58)];
  assert.equal(navigation.select(items,items[0],'down',options).name,'choice-b');
  assert.equal(navigation.select(items,items[1],'down',options).name,'cancel');
  assert.equal(navigation.select(items,items[2],'down',options),null);
});

test('paged source grids do not mix offscreen card rows with the pager',()=>{
  const items=[
    {...item('search','content',900,0,180,50),group:10},
    {...item('card-a','content',250,90,180,120),group:20},
    {...item('card-b','content',450,90,180,120),group:20},
    {...item('offscreen-a','content',250,900,180,120),group:20},
    {...item('offscreen-b','content',450,900,180,120),group:20},
    {...item('previous','content',820,690,150,50),group:30},
    {...item('next','content',990,690,150,50),group:30}
  ];
  const grouped={...options,group:value=>value.group};
  assert.equal(navigation.decide(items,items[0],'down',grouped).item.name,'card-b');
  assert.equal(navigation.decide(items,items[2],'down',grouped).item.name,'offscreen-b');
  const exit=navigation.decide(items,items[4],'down',grouped);
  assert.equal(exit.item.name,'previous');
  assert.equal(exit.strategy,'adjacent-group');
  assert.equal(navigation.decide(items,items[5],'up',grouped).item.name,'offscreen-b');
});

test('source queue actions stay in the D-pad flow above search, cards, and pager',()=>{
  const items=[
    {...item('play-all','content',1080,0,180,50),group:10},
    {...item('shuffle','content',1270,0,160,50),group:10},
    {...item('next-queue','content',1440,0,170,50),group:10},
    {...item('search','content',920,70,180,50),group:20},
    {...item('filter','content',1110,70,150,50),group:20},
    {...item('sort','content',1270,70,150,50),group:20},
    {...item('card-a','content',250,150,220,160),group:30},
    {...item('card-b','content',490,150,220,160),group:30},
    {...item('card-c','content',730,150,220,160),group:30},
    {...item('last-card','content',250,330,220,160),group:30},
    {...item('previous','content',1080,520,170,50),group:40},
    {...item('next-page','content',1270,520,170,50),group:40}
  ];
  const grouped={...options,group:value=>value.group};
  assert.equal(navigation.select(items,items[0],'right',grouped).name,'shuffle');
  assert.equal(navigation.select(items,items[1],'right',grouped).name,'next-queue');
  assert.equal(navigation.select(items,items[6],'up',grouped).name,'search');
  assert.equal(navigation.select(items,items[3],'up',grouped).name,'play-all','grid-to-toolbar navigation can reach Play all');
  assert.equal(navigation.select(items,items[5],'up',grouped).name,'shuffle','closest-column selection reaches a queue action');
  assert.equal(navigation.select(items,items[9],'down',grouped).name,'previous','an incomplete final row still reaches pagination');
  assert.equal(navigation.select(items,items[10],'up',grouped).name,'last-card');
});

// Ten-foot UX: a control outside the numbered groups (empty-state "Retry",
// "Clear filters", the indexing "Stop") must be reachable with Up/Down.
function grouped(name,groupId,x,y,width=100,height=50){return{...item(name,'content',x,y,width,height),group:groupId};}
const groupedOptions={...options,group:value=>value.group===undefined?null:value.group};

test('Down from the last numbered group reaches an ungrouped control below it',()=>{
  const items=[grouped('next-up',10,1500,150,180,44),grouped('retry',undefined,800,620,160,60),grouped('sources',undefined,980,620,160,60)];
  const result=navigation.decide(items,items[0],'down',groupedOptions);
  assert.equal(result.item.name,'sources');
  assert.equal(result.strategy,'ungrouped-row');
  assert.equal(navigation.select(items,items[1],'up',groupedOptions).name,'next-up');
  assert.equal(navigation.select(items,items[1],'right',groupedOptions).name,'sources');
});

test('Library "No matches": Down from Play all reaches Clear filters and Up returns',()=>{
  const items=[grouped('search',10,1300,150,120,44),grouped('play-all',20,1200,210,210,60),grouped('shuffle',20,1420,210,140,44),grouped('clear-filters',undefined,850,560,200,60)];
  assert.equal(navigation.select(items,items[1],'down',groupedOptions).name,'clear-filters');
  assert.equal(navigation.select(items,items[3],'up',groupedOptions).name,'play-all');
});

test('an ungrouped notice between two groups is not skipped in either direction',()=>{
  const items=[grouped('play-all',20,1200,210,210,60),grouped('stop',undefined,1500,300,120,44),grouped('card-a',30,400,380,330,270),grouped('card-b',30,1450,380,330,270),grouped('card-c',30,400,670,330,270)];
  assert.equal(navigation.select(items,items[0],'down',groupedOptions).name,'stop');
  assert.equal(navigation.select(items,items[1],'down',groupedOptions).name,'card-b');
  assert.equal(navigation.select(items,items[3],'up',groupedOptions).name,'stop');
  assert.equal(navigation.select(items,items[1],'up',groupedOptions).name,'play-all');
  assert.equal(navigation.select(items,items[2],'down',groupedOptions).name,'card-c','movement inside a group is unchanged');
});

test('an empty folder: Down from the grid reaches the ungrouped Back button',()=>{
  const items=[grouped('play-all',10,1200,150,210,60),grouped('up-card',30,400,300,330,200),grouped('back',undefined,880,700,140,60),grouped('pager-next',40,1500,900,120,44)];
  assert.equal(navigation.select(items,items[1],'down',groupedOptions).name,'back');
  assert.equal(navigation.select(items,items[2],'down',groupedOptions).name,'pager-next');
  assert.equal(navigation.select(items,items[3],'up',groupedOptions).name,'back');
});

test('numbered groups still step in order when no ungrouped control is nearer',()=>{
  const items=[grouped('search',10,1300,150,120,44),grouped('play-all',20,1200,210,210,60),grouped('card',30,400,300,330,270),grouped('far-below',undefined,400,900,120,44)];
  const result=navigation.decide(items,items[1],'down',groupedOptions);
  assert.equal(result.item.name,'card');
  assert.equal(result.strategy,'adjacent-group');
  assert.equal(navigation.select(items,items[2],'down',groupedOptions).name,'far-below');
});
