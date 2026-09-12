#!/usr/bin/env node
'use strict';
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const [input,out,...flags]=process.argv.slice(2);
if(!input||!out||flags.some(f=>f!=='--force')){console.error('Usage: node build.cjs <plan.json> <output-dir> [--force]');process.exit(1);}
const base=path.dirname(path.resolve(input)),dest=path.resolve(out),config=JSON.parse(fs.readFileSync(input,'utf8').replace(/^\uFEFF/,''));
const text=(v,label)=>{if(typeof v!=='string'||!v.trim())throw Error(label+' must be nonempty text');};
const list=(v,label)=>{if(!Array.isArray(v)||!v.length)throw Error(label+' must be a nonempty array');};
text(config.title,'title');list(config.groups,'groups');
if(config.schemaVersion!==undefined&&![1,2].includes(config.schemaVersion))throw Error('Unsupported schemaVersion');
config.subtitle??='现状背景 → 核心问题 → 解决方案';text(config.subtitle,'subtitle');
for(const k of ['date','rootTitle'])if(config[k]!==undefined)text(config[k],k);
if(config.showEvidence!==undefined&&typeof config.showEvidence!=='boolean')throw Error('showEvidence must be boolean');
config.showEvidence??=false;
const imageCopies=new Map(),ids=new Map(),relations=[],reserved=new Set();
function reserve(n){if(n.id){text(n.id,'id');if(reserved.has(n.id))throw Error('Duplicate id: '+n.id);reserved.add(n.id);}for(const key of ['children','sections','topics','entries'])if(Array.isArray(n[key]))n[key].forEach(reserve);}
config.groups.forEach(reserve);
const types=new Set(['group','branch','backgrounds','background','question','solution','module','conclusion','note']);
function normalize(n,route,isGroup=false,isEntry=false){
 text(n.title,'node.title');
 const oldKeys=['sections','topics'].filter(k=>n[k]!==undefined);
 if(oldKeys.length>1||(oldKeys.length&&n.children!==undefined))throw Error('Do not mix legacy and recursive children');
 if(oldKeys.length){n.children=n[oldKeys[0]];delete n[oldKeys[0]];}
 if(n.children!==undefined)list(n.children,'children');
 n.type??=isEntry?'background':isGroup?'group':n.children?'branch':'note';
 if(!types.has(n.type))throw Error('Invalid node type: '+n.type);
 if(isEntry&&(n.children||n.entries||n.type!=='background'))throw Error('Background entry cannot have child nodes');
 if(n.type==='backgrounds'){list(n.entries,'background entries');if(n.children)throw Error('Backgrounds use entries, not children');}
 else if(n.entries!==undefined)throw Error('Only backgrounds can have entries');
 if(n.kind!==undefined&&(!isGroup||!['scenario','common'].includes(n.kind)))throw Error('kind is only valid on top-level groups');
 if(n.structure!==undefined&&!['comparison','modules','conditional'].includes(n.structure))throw Error('Invalid structure');
 if(n.id===undefined){let id='node-'+route.join('-');while(reserved.has(id))id+='-auto';n.id=id;reserved.add(id);}
 ids.set(n.id,n);
 n.items??=[];if(!Array.isArray(n.items))throw Error('items must be an array');n.items.forEach(v=>text(v,'item'));
 if(n.subtitle!==undefined)text(n.subtitle,'subtitle');
 if(n.priority!==undefined&&![1,2,3].includes(n.priority))throw Error('priority must be 1,2,3');
 if(n.recommended!==undefined&&typeof n.recommended!=='boolean')throw Error('recommended must be boolean');
 if(n.provenance){if(!['source','analysis','pending'].includes(n.provenance.kind))throw Error('Invalid provenance');if(n.provenance.note!==undefined)text(n.provenance.note,'provenance.note');}
 if(n.evidence!==undefined){if(!Array.isArray(n.evidence))throw Error('evidence must be an array');n.evidence.forEach(v=>text(v,'evidence'));}
 for(const key of ['modules','images','related'])if(n[key]!==undefined&&!Array.isArray(n[key]))throw Error(key+' must be an array');
 for(const m of n.modules||[]){text(m.title,'module.title');list(m.items,'module.items');m.items.forEach(v=>text(v,'module.item'));}
 for(const im of n.images||[]){text(im.title,'image.title');text(im.src,'image.src');const original=path.resolve(base,im.src),ext=path.extname(original).toLowerCase();if(!['.png','.jpg','.jpeg','.webp','.svg'].includes(ext))throw Error('Unsupported image');const bytes=fs.readFileSync(original),name=crypto.createHash('sha256').update(bytes).digest('hex').slice(0,16)+ext;im.src='assets/'+name;imageCopies.set(name,bytes);}
 for(const r of n.related||[]){text(r.targetId,'related.targetId');if(r.label!==undefined)text(r.label,'related.label');relations.push(r);}
 (n.children||[]).forEach((c,i)=>normalize(c,[...route,'c',i]));
 (n.entries||[]).forEach((c,i)=>normalize(c,[...route,'e',i],false,true));
 if(!n.children&&!n.entries&&!n.items.length&&!n.images?.length&&!n.modules?.length&&!n.related?.length&&n.type!=='question'&&n.provenance?.kind!=='pending')throw Error('Empty leaf: '+n.title);
}
config.groups.forEach((g,i)=>normalize(g,[i],true));
for(const r of relations)if(!ids.has(r.targetId))throw Error('Missing related target: '+r.targetId);
config.schemaVersion=2;
const nodes=[...ids.values()],counts={directions:config.groups.length,scenarios:config.groups.filter(g=>g.kind==='scenario').length,common:config.groups.filter(g=>g.kind==='common').length,backgrounds:nodes.filter(n=>n.type==='background').length,questions:nodes.filter(n=>n.type==='question').length,solutions:nodes.filter(n=>n.type==='solution').length,nodes:nodes.length};
const names=['产品方案-交互导图.html','产品方案-讨论稿.md','方案数据.json'];
if(!flags.includes('--force'))for(const n of names)if(fs.existsSync(path.join(dest,n)))throw Error('Output already exists: '+n+'; use --force only for an intended update');
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const values={__TITLE__:esc(config.title),__SUBTITLE__:esc(config.subtitle),__DATE__:esc(config.date||'方向讨论稿'),__CONFIG__:JSON.stringify(config).replace(/</g,'\\u003c'),__RUNTIME__:fs.readFileSync(path.join(__dirname,'../assets/runtime.js'),'utf8')};
const html=fs.readFileSync(path.join(__dirname,'../assets/template.html'),'utf8').replace(/__TITLE__|__SUBTITLE__|__DATE__|__CONFIG__|__RUNTIME__/g,k=>values[k]);
for(const m of html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g))new Function(m[1]);
function mdNode(n,level){let s='<a id="'+esc(n.id)+'"></a>\n\n'+'#'.repeat(Math.min(6,level))+' '+n.title+(n.recommended?'【推荐】':'')+(n.priority?'（优先级'+n.priority+'）':'')+'\n\n';if(n.subtitle)s+=n.subtitle+'\n\n';if(n.provenance?.kind==='analysis')s+='新增建议'+(n.provenance.note?'：'+n.provenance.note:'')+'\n\n';if(n.provenance?.kind==='pending')s+='待补充'+(n.provenance.note?'：'+n.provenance.note:'')+'\n\n';if(n.items.length)s+=n.items.map(x=>'- '+x).join('\n')+'\n\n';for(const r of n.related||[])s+='关联：['+(r.label||ids.get(r.targetId).title)+'](#'+encodeURIComponent(r.targetId)+')\n\n';if(config.showEvidence&&n.evidence?.length)s+='依据与来源：\n\n'+n.evidence.map(x=>'- '+x).join('\n')+'\n\n';if(config.showEvidence&&n.provenance?.kind==='source'&&n.provenance.note)s+='材料说明：'+n.provenance.note+'\n\n';for(const im of n.images||[])s+='!['+im.title+']('+im.src+')\n\n';for(const m of n.modules||[])s+='**功能模块｜'+m.title+'**\n\n'+m.items.join('\n\n')+'\n\n';for(const c of n.entries||n.children||[])s+=mdNode(c,level+1);return s;}
const md='# '+config.title+'\n\n'+config.subtitle+'\n\n'+config.groups.map(g=>mdNode(g,2)).join('');
fs.mkdirSync(dest,{recursive:true});if(imageCopies.size)fs.mkdirSync(path.join(dest,'assets'),{recursive:true});for(const [name,bytes] of imageCopies)fs.writeFileSync(path.join(dest,'assets',name),bytes);
fs.writeFileSync(path.join(dest,names[0]),html);fs.writeFileSync(path.join(dest,names[1]),md);fs.writeFileSync(path.join(dest,names[2]),JSON.stringify(config,null,2)+'\n');
console.log(JSON.stringify({output:dest,files:names,...counts,images:imageCopies.size}));
