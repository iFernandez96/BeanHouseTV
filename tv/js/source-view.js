(function(root,factory){
  var api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  root.BeanHouseSourceView=api;
})(typeof window!=='undefined'?window:globalThis,function(){
  'use strict';
  var FILTERS={all:true,images:true,videos:true};
  var SORTS={'name-asc':true,'name-desc':true,'date-desc':true,'date-asc':true,'size-desc':true,'size-asc':true};
  function filter(value){return FILTERS[value]?value:'all';}
  function sort(value){return SORTS[value]?value:'name-asc';}
  function kind(item){return item&&item.type==='image'?'images':item&&item.type==='video'?'videos':'other';}
  function date(item){return Number(item&&item.takenAt)||Number(item&&item.modified)||0;}
  function name(item){return String(item&&item.name||'');}
  function compareName(left,right){return name(left).localeCompare(name(right),undefined,{numeric:true,sensitivity:'base'})||name(left).localeCompare(name(right));}
  function compare(left,right,mode){
    if(left&&left.type==='directory'&&(!right||right.type!=='directory'))return-1;
    if(right&&right.type==='directory'&&(!left||left.type!=='directory') )return 1;
    if(mode==='name-desc')return-compareName(left,right);
    if(mode==='date-desc')return date(right)-date(left)||compareName(left,right);
    if(mode==='date-asc')return date(left)-date(right)||compareName(left,right);
    if(mode==='size-desc')return(Number(right&&right.size)||0)-(Number(left&&left.size)||0)||compareName(left,right);
    if(mode==='size-asc')return(Number(left&&left.size)||0)-(Number(right&&right.size)||0)||compareName(left,right);
    return compareName(left,right);
  }
  function apply(entries,filterValue,sortValue){
    var selectedFilter=filter(filterValue),selectedSort=sort(sortValue);
    return(Array.isArray(entries)?entries:[]).filter(function(item){return item&&item.type==='directory'||selectedFilter==='all'||kind(item)===selectedFilter;}).slice().sort(function(left,right){return compare(left,right,selectedSort);});
  }
  function filterLabel(value){return{all:'All media',images:'Images',videos:'Videos'}[filter(value)];}
  function sortLabel(value){return{'name-asc':'Name A–Z','name-desc':'Name Z–A','date-desc':'Newest','date-asc':'Oldest','size-desc':'Largest','size-asc':'Smallest'}[sort(value)];}
  function serverSort(value){value=sort(value);return value.indexOf('date-')===0?'modified':value.indexOf('size-')===0?'size':'name';}
  function serverOrder(value){value=sort(value);return/-desc$/.test(value)?'desc':'asc';}
  function videoEntries(entries){return(Array.isArray(entries)?entries:[]).filter(function(item){return item&&item.type==='video'&&item.url;});}
  function nextPageOffset(result,currentOffset,fallbackLimit){
    if(!result||!result.hasMore)return null;
    var current=Math.max(0,Number(currentOffset)||0),offset=Math.max(0,Number(result.offset)||0),limit=Math.max(1,Number(result.limit)||Number(fallbackLimit)||1),next=offset+limit;
    return next>current?next:null;
  }
  return{normalizeFilter:filter,normalizeSort:sort,apply:apply,filterLabel:filterLabel,sortLabel:sortLabel,serverSort:serverSort,serverOrder:serverOrder,videoEntries:videoEntries,nextPageOffset:nextPageOffset};
});
