import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const here=path.dirname(fileURLToPath(import.meta.url));
const root=path.resolve(process.argv[2] || path.join(here,'../..'));
const revision='027dea1d9cbb5cccee208e64e324481257137f38';
execFileSync('git',['cat-file','-e',`${revision}^{commit}`],{cwd:root});
const readCommitted=file=>execFileSync('git',['show',`${revision}:${file}`],{cwd:root,encoding:'utf8',maxBuffer:8*1024*1024});
const chapters=JSON.parse(fs.readFileSync(path.join(here,'chapters.json'),'utf8'));
const sourceFiles=execFileSync('git',['ls-tree','-r','--name-only',revision,'--','design/canvas'],{cwd:root,encoding:'utf8'}).trim().split('\n').filter(f=>f.endsWith('.dc.html'));
const sources=Object.fromEntries(sourceFiles.map(f=>[path.basename(f).slice(0,-8),readCommitted(f)]));
function render(name, supplied={}, trail=[]){
 if(trail.includes(name))throw Error('Circular import '+name);
 const src=sources[name];if(!src)throw Error('Missing '+name);
 const logic=src.match(/<script type="text\/x-dc"[^>]*data-props='([^']*)'[^>]*>([\s\S]*?)<\/script>/);
 const schema=JSON.parse(logic[1]);
 const props=Object.fromEntries(Object.entries(schema).filter(([k])=>!k.startsWith('$')).map(([k,v])=>[k,v.default]));
 Object.assign(props,supplied);
 const values=vm.runInNewContext(`class DCLogic { constructor(){this.props=props;} } ${logic[2]}; new Component().renderVals()`,{props},{timeout:1000});
 const evaluate=expression=>vm.runInNewContext(expression,values,{timeout:1000});
 let body=src.match(/<x-dc>([\s\S]*?)<\/x-dc>/)[1];
 // Evaluate inner conditionals first, so hidden branches cannot leak into the drawing.
 const cond=/<sc-if\b([^>]*)>((?:(?!<sc-if\b)[\s\S])*?)<\/sc-if>/g;
 while(body.includes('<sc-if')){
  const old=body;body=body.replace(cond,(_,attrs,content)=>{
   const exp=attrs.match(/value="\{\{([\s\S]*?)\}\}"/);if(!exp)throw Error('Unknown condition '+name);
   return evaluate(exp[1])?content:'';
  });if(body===old)throw Error('Unparsed condition '+name);
 }
 body=body.replace(/\{\{([\s\S]*?)\}\}/g,(_,expr)=>String(evaluate(expr)??''));
 body=body.replace(/<dc-import\b([^>]*)><\/dc-import>/g,(_,attrs)=>{
  const args=Object.fromEntries([...attrs.matchAll(/([\w-]+)="([^"]*)"/g)].map(([,k,v])=>[k,v==='true'?true:v==='false'?false:v]));
  const child=args.name;delete args.name;delete args['hint-size'];return render(child,args,[...trail,name]);
 });
 return body.replace(/<\/?helmet>/g,'');
}
const chevron='data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%2212%22 height=%2212%22 viewBox=%220 0 24 24%22 fill=%22none%22 stroke=%22%23606972%22 stroke-width=%221.6%22%3E%3Cpath d=%22m6 9 6 6 6-6%22/%3E%3C/svg%3E';
const bridge=`<script>document.addEventListener('click',e=>{const a=e.target.closest('a');if(a){e.preventDefault();parent.postMessage({type:'screen',name:(a.getAttribute('href')||'').replace('.dc.html','')},'*');}else if(e.target.closest('button')){e.preventDefault();parent.postMessage({type:'example'},'*');}},true);document.addEventListener('submit',e=>e.preventDefault());document.addEventListener('change',()=>parent.postMessage({type:'example'},'*'));<\/script>`;
const screens={};
for(const [name,src]of Object.entries(sources)){
 const body=render(name).replaceAll('/_blob/6de67599c7c5d719bba71e3ae53a6245',chevron);
 if(/\{\{|<dc-import|<sc-if|\/_blob/.test(body))throw Error('Unresolved source '+name);
 for(const [,link]of body.matchAll(/href="([^"]+\.dc\.html)"/g))if(!sources[link.slice(0,-8)])throw Error('Broken screen link '+link);
 screens[name]={title:src.match(/<title>(.*?)<\/title>/s)[1].replace(/\s*[–—]\s*CoSec Workspace$/,''),html:`<!doctype html><html lang="en"><head><meta charset="utf-8"><style>html,body{margin:0}x-dc{display:contents}</style></head><body>${body}${bridge}</body></html>`};
}
// Keep named variants from the PR's component props available for learning.
for(const [key,base,props] of [['PeopleOrganisations','People',{kind:'organisations'}],['NewOrganisation','PeopleNewPerson',{organisation:true}],['ResolutionCompleted','ResolutionFinish',{completed:true}],['SignInClean','SignIn',{failed:false}]]){

 screens[key]={title:({PeopleOrganisations:'People: organisations',NewOrganisation:'New organisation',ResolutionCompleted:'Completed resolution',SignInClean:'Sign in: ready'})[key],html:`<!doctype html><html lang="en"><head><meta charset="utf-8"></head><body>${render(base,props).replaceAll('/_blob/6de67599c7c5d719bba71e3ae53a6245',chevron)}${bridge}</body></html>`};
}
for(const c of chapters)for(const [,name]of c.steps)if(!screens[name])throw Error('Missing chapter screen '+name);
const serialize=value=>JSON.stringify(value).replaceAll('<','\\u003c');
let html=fs.readFileSync(path.join(here,'shell.html'),'utf8').replace('/* GUIDE_DATA */',`const chapters=${serialize(chapters)};const screens=${serialize(screens)};`);
fs.writeFileSync(path.join(here,'index.html'),html);
fs.writeFileSync(path.join(here,'source.json'),JSON.stringify({edition:'3 Dec 2026',pullRequest:'https://github.com/yeeliang94/CoSec/pull/2',revision,chapters:chapters.length,sourceScreens:Object.keys(sources).length,canvasTree:execFileSync('git',['rev-parse',`${revision}:design/canvas`],{cwd:root,encoding:'utf8'}).trim(),notes:'Original PR canvas markup, evaluated imports and props. Missing canvas chevron blob replaced by an embedded chevron. Navigation is simulated; data actions do not run.'},null,2)+'\n');
console.log(`Built ${chapters.length} chapters with ${Object.keys(sources).length} original PR screens. All imports, expressions and screen links resolved.`);
