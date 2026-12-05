(function(root,factory){
  var api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.BeanHouseSpatialNavigation=api;
})(typeof self!=='undefined'?self:this,function(){
  'use strict';

  function center(rect,axis){return axis==='x'?rect.left+rect.width/2:rect.top+rect.height/2;}
  function overlapGap(a,b,axis){var aStart=axis==='x'?a.left:a.top,aEnd=axis==='x'?a.right:a.bottom,bStart=axis==='x'?b.left:b.top,bEnd=axis==='x'?b.right:b.bottom;return Math.max(0,Math.max(aStart,bStart)-Math.min(aEnd,bEnd));}
  function directional(current,candidate,direction){var dx=center(candidate,'x')-center(current,'x'),dy=center(candidate,'y')-center(current,'y');return direction==='left'?dx<-5:direction==='right'?dx>5:direction==='up'?dy<-5:dy>5;}
  function score(current,candidate,direction,differentRegion){var horizontal=direction==='left'||direction==='right',primary=Math.abs(center(candidate,horizontal?'x':'y')-center(current,horizontal?'x':'y')),gap=overlapGap(current,candidate,horizontal?'y':'x');return primary+gap*4+(gap?400:0)+(differentRegion?250:0);}
  function rowMatch(row,rect){
    var overlap=Math.max(0,Math.min(row.bottom,rect.bottom)-Math.max(row.top,rect.top));
    var minimum=Math.min(row.height,rect.height);
    return overlap>=minimum*.32||Math.abs(row.center-center(rect,'y'))<=Math.max(8,minimum*.38);
  }
  function visualRows(items,rect){
    var sorted=items.map(function(item,index){return{item:item,index:index,rect:rect(item)};}).sort(function(a,b){return center(a.rect,'y')-center(b.rect,'y')||a.rect.left-b.rect.left||a.index-b.index;}),rows=[];
    sorted.forEach(function(entry){
      var row=rows.filter(function(candidate){return rowMatch(candidate,entry.rect);}).sort(function(a,b){return Math.abs(a.center-center(entry.rect,'y'))-Math.abs(b.center-center(entry.rect,'y'));})[0];
      if(!row){row={entries:[],top:entry.rect.top,bottom:entry.rect.bottom,height:entry.rect.height,center:center(entry.rect,'y')};rows.push(row);}
      row.entries.push(entry);row.top=Math.min(row.top,entry.rect.top);row.bottom=Math.max(row.bottom,entry.rect.bottom);row.height=row.bottom-row.top;row.center=(row.top+row.bottom)/2;
    });
    rows.sort(function(a,b){return a.center-b.center;});
    rows.forEach(function(row){row.entries.sort(function(a,b){return a.rect.left-b.rect.left||a.index-b.index;});});
    return rows;
  }
  function entryFor(rows,item){var found=null;rows.some(function(row,rowIndex){return row.entries.some(function(entry,columnIndex){if(entry.item!==item)return false;found={row:row,rowIndex:rowIndex,entry:entry,columnIndex:columnIndex};return true;});});return found;}
  function closestInRow(row,currentRect){
    var currentX=center(currentRect,'x'),overlapping=row.entries.filter(function(entry){return overlapGap(currentRect,entry.rect,'x')===0;}),pool=overlapping.length?overlapping:row.entries;
    return pool.slice().sort(function(a,b){return Math.abs(center(a.rect,'x')-currentX)-Math.abs(center(b.rect,'x')-currentX)||a.rect.left-b.rect.left||a.index-b.index;})[0]||null;
  }
  function legacyDecision(items,current,direction,options){
    options=options||{};
    var region=options.region||function(){return'content';},rect=options.rect||function(item){return item.getBoundingClientRect();},currentIndex=items.indexOf(current),currentRegion=region(current);
    if(currentIndex<0)return{item:items[0]||null,strategy:'entry-fallback'};
    if(currentRegion==='sidebar'&&(direction==='up'||direction==='down')){
      var sidebar=items.filter(function(item){return region(item)==='sidebar';}),sidebarIndex=sidebar.indexOf(current),next=sidebarIndex+(direction==='down'?1:-1);
      return{item:next>=0&&next<sidebar.length?sidebar[next]:null,strategy:'sidebar-order'};
    }
    if(currentRegion==='sidebar'&&direction==='left')return{item:null,strategy:'sidebar-edge'};
    var currentRect=rect(current),best=null,bestScore=Infinity,candidates=[],horizontal=direction==='left'||direction==='right';
    items.forEach(function(item){
      if(item===current)return;
      var candidateRegion=region(item),candidateRect=rect(item),allowed=true;
      if(currentRegion==='sidebar')allowed=direction==='right'&&candidateRegion!=='sidebar';
      else if(currentRegion==='modal'||currentRegion==='player')allowed=candidateRegion===currentRegion;
      else if(direction==='up'||direction==='down')allowed=candidateRegion===currentRegion||currentRegion==='header'&&candidateRegion==='content';
      else if(direction==='right'&&currentRegion==='content')allowed=candidateRegion==='content';
      else if(direction==='left'&&currentRegion==='content'&&candidateRegion!=='content'&&candidateRegion!=='sidebar')allowed=false;
      if(!allowed||!directional(currentRect,candidateRect,direction))return;
      candidates.push({item:item,region:candidateRegion,rect:candidateRect,gap:overlapGap(currentRect,candidateRect,horizontal?'y':'x')});
    });
    if(currentRegion==='content'&&direction==='left'){
      var alignedContent=candidates.filter(function(candidate){return candidate.region==='content'&&candidate.gap===0;});
      if(alignedContent.length)candidates=alignedContent;
      else if(options.preferredSidebar)return{item:options.preferredSidebar,strategy:'sidebar-return'};
    }
    if(candidates.some(function(candidate){return candidate.gap===0;}))candidates=candidates.filter(function(candidate){return candidate.gap===0;});
    candidates.forEach(function(candidate){var candidateScore=score(currentRect,candidate.rect,direction,candidate.region!==currentRegion);if(candidateScore<bestScore){bestScore=candidateScore;best=candidate.item;}});
    return{item:best,strategy:best?'geometry-fallback':'edge'};
  }
  function decide(items,current,direction,options){
    options=options||{};
    var region=options.region||function(){return'content';},rect=options.rect||function(item){return item.getBoundingClientRect();},group=options.group||function(){return null;},currentIndex=items.indexOf(current),currentRegion=region(current),currentGroup=group(current),sameRegion,rows,position,targetRow,target;
    if(currentIndex<0)return{item:items[0]||null,strategy:'entry-fallback',fromRow:-1,toRow:items.length?0:-1};
    if(currentRegion==='sidebar')return legacyDecision(items,current,direction,options);
    sameRegion=items.filter(function(item){return region(item)===currentRegion&&(currentGroup===null||currentGroup===undefined||group(item)===currentGroup);});
    rows=visualRows(sameRegion,rect);position=entryFor(rows,current);
    if(!position)return legacyDecision(items,current,direction,options);
    if(direction==='left'||direction==='right'){
      var nextColumn=position.columnIndex+(direction==='right'?1:-1);
      if(nextColumn>=0&&nextColumn<position.row.entries.length)return{item:position.row.entries[nextColumn].item,strategy:'visual-row',fromRow:position.rowIndex,toRow:position.rowIndex};
      if(direction==='left'&&currentRegion==='content'&&options.preferredSidebar)return{item:options.preferredSidebar,strategy:'sidebar-return',fromRow:position.rowIndex,toRow:-1};
      return{item:null,strategy:'row-edge',fromRow:position.rowIndex,toRow:position.rowIndex};
    }
    var nextRow=position.rowIndex+(direction==='down'?1:-1);
    if(nextRow>=0&&nextRow<rows.length){targetRow=rows[nextRow];target=closestInRow(targetRow,position.entry.rect);return{item:target&&target.item||null,strategy:'adjacent-row',fromRow:position.rowIndex,toRow:nextRow};}
    if(currentGroup!==null&&currentGroup!==undefined){
      // Controls that belong to no numbered group (an empty-state "Retry", an
      // indexing "Stop") still sit between or after the groups on screen. They
      // must stay reachable: the nearest such row in the pressed direction wins
      // whenever it is closer than the edge row of the adjacent numbered group.
      var currentRect=position.entry.rect,loose=items.filter(function(item){var value=group(item),middle;if(region(item)!==currentRegion||value!==null&&value!==undefined)return false;middle=center(rect(item),'y');return direction==='down'?middle>currentRect.bottom:middle<currentRect.top;}),looseRows=visualRows(loose,rect),looseRow=looseRows.length?(direction==='down'?looseRows[0]:looseRows[looseRows.length-1]):null;
      var groups=[],seen={};
      items.forEach(function(item){var value=group(item),key=typeof value+':'+String(value);if(region(item)!==currentRegion||value===null||value===undefined||seen[key])return;seen[key]=true;groups.push(value);});
      groups.sort(function(a,b){return Number(a)-Number(b)||String(a).localeCompare(String(b));});
      var groupIndex=groups.indexOf(currentGroup),nextGroupIndex=groupIndex+(direction==='down'?1:-1),nextGroup=nextGroupIndex>=0&&nextGroupIndex<groups.length?groups[nextGroupIndex]:null;
      if(nextGroup!==null){var groupRows=visualRows(items.filter(function(item){return region(item)===currentRegion&&group(item)===nextGroup;}),rect),edgeRow=direction==='down'?groupRows[0]:groupRows[groupRows.length-1];
        if(looseRow&&(!edgeRow||(direction==='down'?looseRow.center<edgeRow.center:looseRow.center>edgeRow.center))){target=closestInRow(looseRow,currentRect);return{item:target&&target.item||null,strategy:'ungrouped-row',fromRow:position.rowIndex,toRow:-1};}
        target=edgeRow&&closestInRow(edgeRow,position.entry.rect);return{item:target&&target.item||null,strategy:'adjacent-group',fromRow:position.rowIndex,toRow:direction==='down'?0:Math.max(0,groupRows.length-1)};}
      if(looseRow){target=closestInRow(looseRow,currentRect);return{item:target&&target.item||null,strategy:'ungrouped-row',fromRow:position.rowIndex,toRow:-1};}
    }
    return{item:null,strategy:'region-edge',fromRow:position.rowIndex,toRow:position.rowIndex};
  }
  function select(items,current,direction,options){return decide(items,current,direction,options).item;}

  return{select:select,decide:decide,visualRows:visualRows,score:score,overlapGap:overlapGap};
});
