'use strict';

class BoundedWorkQueue {
  constructor(options={}) {
    this.name=String(options.name||'work');
    this.concurrency=Math.max(1,Number(options.concurrency)||1);
    this.queueLimit=Math.max(0,Number(options.queueLimit)||0);
    this.active=0;this.queue=[];
  }

  overload() {
    return Object.assign(new Error(`${this.name} queue is full`),{code:`${this.name.toUpperCase()}_OVERLOAD`,httpStatus:503,retryAfter:2,retryable:true});
  }

  schedule(task) {
    if(typeof task!=='function')return Promise.reject(new TypeError('Work task must be a function'));
    if(this.active>=this.concurrency&&this.queue.length>=this.queueLimit)return Promise.reject(this.overload());
    return new Promise((resolve,reject)=>{this.queue.push({task,resolve,reject});this.drain();});
  }

  drain() {
    while(this.active<this.concurrency&&this.queue.length){
      const item=this.queue.shift();this.active++;
      Promise.resolve().then(item.task).then(item.resolve,item.reject).finally(()=>{this.active--;this.drain();});
    }
  }

  snapshot() { return{active:this.active,queued:this.queue.length,concurrency:this.concurrency,queueLimit:this.queueLimit}; }
}

class GenerationGate {
  constructor(){this.generation=0;}
  capture(){return this.generation;}
  invalidate(){this.generation++;return this.generation;}
  current(value){return Number(value)===this.generation;}
}

module.exports={BoundedWorkQueue,GenerationGate};
