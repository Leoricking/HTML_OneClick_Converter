const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('assert'),crypto=require('crypto');
const root=path.resolve(__dirname,'..'),read=n=>fs.readFileSync(path.join(root,n),'utf8');
const picker=read('dropdown-picker.js'),renderer=read('dropdown.js');
const tick=async()=>{for(let i=0;i<30;i++)await Promise.resolve();};
const style={color:'rgb(0, 128, 0)',backgroundColor:'rgb(255, 255, 238)',fontFamily:'Arial',fontSize:'16px',fontWeight:'400',fontStyle:'normal'};
const rows=Array.from({length:339},(_,i)=>({tagName:'OPTION',text:`商品 ${i} / 筆電 32GB $33900 `+(i===100?'很長的品名與規格'.repeat(50):''),selected:i===24,disabled:i===50}));
const groups=[{tagName:'OPTGROUP',label:'Acer 宏碁',children:rows.slice(0,170)},{tagName:'OPTGROUP',label:'Lenovo 聯想',children:rows.slice(170)}];
const doc={title:'原價屋估價',location:{href:'https://www.coolpc.com.tw/evaluate.php'},defaultView:{devicePixelRatio:2.625,getComputedStyle:()=>style}};
const originalStyle=new Map([['outline','1px solid red']]);
const select={tagName:'SELECT',children:groups,options:rows,ownerDocument:doc,name:'Notebook',value:'unchanged',getAttribute:()=>'',getBoundingClientRect:()=>({width:900}),style:{getPropertyValue:n=>originalStyle.get(n)||'',getPropertyPriority:()=>'',setProperty:(n,v)=>originalStyle.set(n,v),removeProperty:n=>originalStyle.delete(n)}};
function context2d(){return {font:'',measureText:s=>({width:Array.from(s).length*9}),scale(){},fillRect(){},fillText(text,x,y){this.drawn.push({text,x,y});},drawn:[]};}
(async()=>{
 const c={};vm.createContext(c);vm.runInContext(picker.slice(0,picker.indexOf('(() => {')),c);
 c.select=select;c.options={extension:'jpg'};
 const snapshot=vm.runInContext('collectDropdownSnapshot(select,options)',c);
 assert.strictEqual(snapshot.optionCount,339);assert.strictEqual(snapshot.rows.length,341);
 assert.strictEqual(snapshot.rows[0].kind,'group');assert.strictEqual(snapshot.rows[171].text,'Lenovo 聯想');
 assert.deepStrictEqual(Array.from(snapshot.rows.filter(r=>r.kind==='option'),r=>r.text),rows.map(r=>r.text));
 assert.strictEqual(snapshot.rows[1].color,style.color);assert(snapshot.rows.find(r=>r.index===24).selected);
 assert.strictEqual(select.value,'unchanged');
 vm.runInContext(renderer,c);c.snapshot=snapshot;c.ctx=context2d();
 const pages=vm.runInContext('planDropdownPages(snapshot,ctx)',c);
 assert(pages.length>1);assert.strictEqual(pages.flatMap(p=>p.rows).filter(r=>r.kind==='option').length,339);
 for(const p of pages)assert(p.height<=2800);
 const actual=pages.flatMap(p=>p.rows).filter(r=>r.kind==='option');
 for(let i=0;i<actual.length;i++)assert.strictEqual(actual[i].lines.join(''),rows[i].text);
 assert.throws(()=>vm.runInContext('planDropdownPages({...snapshot,optionCount:340},ctx)',c),/項目數/);
 assert.throws(()=>vm.runInContext('planDropdownPages({...snapshot,optionCount:1,rows:[{kind:"option",text:"a".repeat(100000),fontSize:16}]},ctx)',c),/單一項目過長/);
 for(const [i,page] of pages.entries()){
  const ctx=context2d(),canvas={getContext:()=>ctx};c.canvas=canvas;c.page=page;c.i=i;c.total=pages.length;
  vm.runInContext('renderDropdownPage(canvas,page,snapshot,i,total)',c);
  assert.strictEqual(canvas.width,Math.ceil(snapshot.width*2.625));
  assert.strictEqual(canvas.height,Math.ceil(page.height*2.625));
  assert(ctx.drawn.every(d=>d.y<page.height));
 }
 console.log('PASS: 339-option snapshot, groups/order/style/value, long-row wrapping, complete split planning and native-scale canvas drawing');
 // Execute actual picker, select a field, verify interception and exact restoration of page styles/listeners.
 const handlers={},sent=[],shadow={querySelector:()=>({addEventListener(){}})},host={style:{},attachShadow:()=>shadow,remove(){this.removed=true;}};
 Object.assign(doc,{querySelectorAll:()=>[],createElement:()=>host,documentElement:{appendChild(){}},addEventListener:(type,fn)=>handlers[type]=fn,removeEventListener:(type,fn)=>{if(handlers[type]===fn)delete handlers[type];}});
 const pc={document:doc,chrome:{runtime:{sendMessage:async m=>{sent.push(m);return {ok:true};}}},alert:message=>{throw Error(message);}};
 vm.createContext(pc);vm.runInContext(picker,pc);
 const event={target:select,composedPath:()=>[select],preventDefault(){this.prevented=true;},stopImmediatePropagation(){this.stopped=true;}};
 handlers.pointerover(event);assert.strictEqual(originalStyle.get('outline'),'3px solid #335bff');
 handlers.pointerdown(event);assert(event.prevented&&event.stopped);await handlers.click(event);
 assert.strictEqual(sent[0].snapshot.optionCount,339);assert.strictEqual(originalStyle.get('outline'),'1px solid red');
 assert(host.removed);assert.strictEqual(Object.keys(handlers).length,0);assert.strictEqual(select.value,'unchanged');
 vm.runInContext(picker,pc);handlers.keydown({key:'Escape',preventDefault(){}});assert.strictEqual(Object.keys(handlers).length,0);
 console.log('PASS: real picker intercepts native dropdown without changing value; click/Esc remove overlays, outline and handlers');
 // Actual separate preview page + download loop. Encoding is mocked; no claim of browser raster validation.
 async function preview(cancelDuringDownload=false){
  const elements={},requests=[],cancelled=[],urls=[];let observers=[];
  function element(id){return elements[id]||(elements[id]={disabled:false,textContent:'',value:'png',children:[],addEventListener(_t,f){this.click=f;},append(...xs){this.children.push(...xs);}});}
  function canvas(){const ctx=context2d();return {style:{},dataset:{},getContext:()=>ctx,toBlob(cb,mime){this.mime=mime;cb({type:mime});}};}
  const u={console,setTimeout:(f,ms)=>ms===60000?0:setTimeout(f,ms),Intl,location:{hash:'#abc'},
   URL:{createObjectURL:()=>{const u='blob:'+urls.length;urls.push(u);return u;},revokeObjectURL(){}},
   IntersectionObserver:class{constructor(cb){this.cb=cb;observers.push(this);}observe(el){this.cb([{target:el,isIntersecting:true}]);}},
   document:{fonts:{ready:Promise.resolve()},getElementById:element,createElement:type=>type==='canvas'?canvas():{children:[],append(...xs){this.children.push(...xs);}}},
   chrome:{storage:{local:{get:async()=>({'dropdown-capture-abc':snapshot})}},downloads:{download:async o=>{requests.push(o);if(cancelDuringDownload)element('cancel').click();return requests.length;},cancel:async id=>cancelled.push(id)}}};
  vm.createContext(u);vm.runInContext(renderer,u);await tick();assert(!element('download').disabled);
  assert(element('summary').textContent.includes('339 個選項'));assert.strictEqual(element('preview').children.length,pages.length);
  element('format').value=cancelDuringDownload?'png':'jpg';
  await element('download').click();
  assert(!element('download').disabled);assert(element('cancel').disabled);
  if(cancelDuringDownload){assert.strictEqual(requests.length,1);assert.deepStrictEqual(cancelled,[1]);assert(element('status').textContent.includes('已取消'));}
  else{assert.strictEqual(requests.length,pages.length);assert(requests.every(r=>r.filename.endsWith('.jpg')));assert(element('status').textContent.includes('339'));}
 }
 await preview();await preview(true);
 console.log('PASS: preview displays all 339 options; JPG split download and PNG cancellation execute real page handlers');
 // Actual independent worker listener persists snapshot, opens extension preview, rejects incomplete data.
 const listeners=[],stored={},created=[];
 const bg={console,crypto:crypto.webcrypto,importScripts(){},chrome:{debugger:{onDetach:{addListener(){}}},runtime:{onMessage:{addListener:f=>listeners.push(f)},getURL:p=>'chrome-extension://test/'+p},
  storage:{local:{get:async defaults=>({...defaults,...stored}),set:async values=>Object.assign(stored,values),remove:async keys=>{for(const k of typeof keys==='string'?[keys]:keys)delete stored[k];}}},tabs:{create:async o=>created.push(o)}}};
 vm.createContext(bg);vm.runInContext(read('background.js'),bg);
 const listener=listeners.at(-1),request=(snapshot,sender={tab:{id:1}})=>new Promise(resolve=>assert(listener({type:'open-dropdown-capture-preview',snapshot},sender,resolve)));
 for(let i=0;i<5;i++)assert((await request(snapshot)).ok);
 assert.strictEqual(stored['dropdown-capture-index'].length,4);assert.strictEqual(Object.keys(stored).filter(k=>k!=='dropdown-capture-index').length,4);
 assert(created.every(o=>o.url.startsWith('chrome-extension://test/dropdown.html#')));
 assert(!(await request({...snapshot,optionCount:340})).ok);assert(!(await request(snapshot,{})).ok);
 console.log('PASS: worker preview routing, four-snapshot retention, count validation and source checks');
})();
