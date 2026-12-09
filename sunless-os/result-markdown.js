/* View-only Markdown formatting. Stored responses remain the source of truth. */
(function(root,factory){
 'use strict';
 if(typeof module==='object'&&module.exports)module.exports=factory(require('./markdown-it.min.js'));
 else root.SunlessMarkdown=factory(root.markdownit);
})(globalThis,function(markdownit){
 'use strict';
 const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 function linkTarget(value){
  if(typeof value!=='string'||!value||/[\u0000-\u0020\u007f\\]/.test(value))return null;
  if(value.startsWith('/')){
   let path;try{path=decodeURIComponent(value);}catch{return null;}
   if(!path.startsWith('/')||path.startsWith('//')||/[\u0000-\u001f\u007f\\]/.test(path))return null;
   return {kind:'local',path};
  }
  if(!/^(https?:|mailto:)/i.test(value))return null;
  let url;try{url=new URL(value);}catch{return null;}
  if(url.username||url.password)return null;
  let decoded;try{decoded=decodeURIComponent(value);}catch{return null;}
  if(/[\u0000-\u001f\u007f\\]/.test(decoded))return null;
  if(['http:','https:'].includes(url.protocol)){
   if(!/^https?:\/\//i.test(value)||!url.hostname)return null;
  }else if(url.protocol==='mailto:'){
   if(!url.pathname||value.startsWith('mailto://'))return null;
  }else return null;
  return {kind:'external',url:value};
 }
 function anchor(target,label,title){
  const tooltip=title?` title="${escape(title)}"`:'';
  if(!target)return label;
  return target.kind==='local'
   ?`<a href="#" data-result-path="${escape(target.path)}"${tooltip}>${label}</a>`
   :`<a href="${escape(target.url)}" data-result-url="${escape(target.url)}" rel="noopener noreferrer"${tooltip}>${label}</a>`;
 }
 if(typeof markdownit!=='function')return Object.freeze({render:text=>`<p>${escape(text)}</p>`,linkTarget});
 const md=markdownit({html:false,linkify:false,typographer:false,breaks:false});
 md.validateLink=url=>!!linkTarget(url);
 md.renderer.rules.link_open=(tokens,index)=>{
  const token=tokens[index],target=linkTarget(token.attrGet('href'));
  const markup=anchor(target,'',token.attrGet('title'));
  return markup.endsWith('</a>')?markup.slice(0,-4):'';
 };
 md.renderer.rules.link_close=(tokens,index)=>{
  for(let i=index-1;i>=0;i--)if(tokens[i].type==='link_open')return linkTarget(tokens[i].attrGet('href'))?'</a>':'';
  return '';
 };
 md.renderer.rules.image=(tokens,index)=>{
  const token=tokens[index];
  // Images are explicit links, never network requests or embedded local files.
  const label=md.renderer.renderInlineAsText(token.children||[],md.options,{});
  const insideLink=tokens.slice(0,index).reduce((depth,item)=>depth+(item.type==='link_open'?1:item.type==='link_close'?-1:0),0)>0;
  if(insideLink)return escape(label||'View image');
  return anchor(linkTarget(token.attrGet('src')),escape(label||'View image'),token.attrGet('title'));
 };
 for(const kind of ['heading_open','heading_close'])md.renderer.rules[kind]=(tokens,index)=>{
  const level=Math.min(6,Number(tokens[index].tag.slice(1))+3);
  return kind==='heading_open'?`<h${level}>`:`</h${level}>\n`;
 };
 return Object.freeze({render:text=>md.render(String(text??'')),linkTarget});
});
