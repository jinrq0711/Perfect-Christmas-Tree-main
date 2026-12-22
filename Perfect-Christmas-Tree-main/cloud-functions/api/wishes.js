// Public reads return only the text and optional signature. Admin actions require a server-side token.
const reply=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{
  'Content-Type':'application/json; charset=utf-8','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'
}});
const idPattern=/^[a-f0-9]{32}$/;
const bad=()=>{throw new TypeError('invalid input')};
function clean(value,max){
  if(typeof value!=='string')bad();
  const s=value.trim().replace(/\s+/gu,' ');
  if([...s].length>max||/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(s))bad();
  return s;
}
function letter(data,restore){
  const body=clean(data.body,80),name=clean(data.name??'',12);
  if(!body)bad();
  const id=restore?data.id:Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
  if(typeof id!=='string'||!idPattern.test(id))bad();
  const created=restore?data.created:Date.now();
  if(!Number.isSafeInteger(created)||created<0||created>8640000000000000)bad();
  if(restore&&typeof data.published!=='boolean')bad();
  return {id,body,name,created,published:restore&&data.published};
}
const recent=new Map();
async function ownerDigest(token){
  if(typeof token!=='string'||! /^[a-f0-9]{64}$/.test(token))return null;
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token));
  return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
}
async function handle(request,env,store){
  const fail=(status)=>reply({error:status},status);
  try{
    if(request.method==='GET'){
      const row=await store.draw();
      return reply({wish:row?.published?[row.body,row.name]:null});
    }
    if(request.method!=='POST')return fail(405);
    if(request.headers.get('content-type')?.split(';')[0]!=='application/json')return fail(415);
    if(+request.headers.get('content-length')>4096)return fail(413);
    const raw=await request.text();
    if(raw.length>4096)return fail(413);
    let d;
    try{d=JSON.parse(raw)}catch{return fail(400)}
    if(!d||typeof d!=='object')return fail(400);
    if(d.action==='removeMine'){
      const owner=await ownerDigest(d.token);
      if(!store.tree||!owner||typeof d.id!=='string'||!idPattern.test(d.id))return fail(400);
      const result=await store.tree('removeMine',{id:d.id,owner});
      return result.removed===true?reply({removed:true}):fail(404);
    }
    if(d.action==='unseal'){
      if(!store.tree||typeof d.id!=='string'||!idPattern.test(d.id))return fail(400);
      const result=await store.tree('unseal',{id:d.id});
      return reply(result);
    }
    if(d.action==='send'||d.action==='seal'){
      if(env.WISH_PAUSED==='1')return fail(503);
      let row;
      if(d.action==='seal'){
        if(!store.tree||typeof d.envelope!=='string'||!/^[A-Za-z0-9_-]{40,2048}$/.test(d.envelope)||
           !Number.isSafeInteger(d.opens)||d.opens<0)return fail(400);
      }else try{row=letter(d,false)}catch{return fail(400)}
      // Best effort per warm instance. Configure rate limiting at the site for production.
      const ip=request.headers.get('eo-connecting-ip')||request.headers.get('x-real-ip');
      if(ip){
        const bucket=d.action+':'+ip;
        if(Date.now()-(recent.get(bucket)||0)<5000)return fail(429);
        if(recent.size>=2048)recent.delete(recent.keys().next().value);
        recent.set(bucket,Date.now());
      }
      if(d.action==='seal'){
        const fingerprint=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(d.envelope+':'+d.opens));
        const id=Array.from(new Uint8Array(fingerprint,0,16),n=>n.toString(16).padStart(2,'0')).join('');
        const owner=await ownerDigest(d.token);
        if(d.token!==undefined&&!owner)return fail(400);
        const result=await store.tree('seal',{id,envelope:d.envelope,opens:d.opens,...(owner?{owner}:{})});
        return result.saved?reply({id},201):fail(result.invalidTime?400:503);
      }
      await store.add(row);
      return reply({pending:true},201);
    }
    if(!env.WISH_ADMIN||env.WISH_ADMIN.length<32||request.headers.get('authorization')!=='Bearer '+env.WISH_ADMIN)return fail(403);
    if(d.action==='treeStats'&&store.tree)return reply(await store.tree('stats',{}));
    if(d.action==='list'){
      if(typeof d.cursor!=='string'||d.cursor.length>1024)return fail(400);
      return reply(await store.list(d.cursor));
    }
    if(d.action==='restore'){
      let row;
      try{row=letter(d.row,true)}catch{return fail(400)}
      return reply({added:await store.add(row)});
    }
    if(typeof d.id!=='string'||!idPattern.test(d.id))return fail(400);
    if(d.action==='revokeTree'&&store.tree)return reply(await store.tree('revoke',{id:d.id}));
    if(d.action==='approve')await store.approve(d.id);
    else if(d.action==='delete')await store.remove(d.id);
    else return fail(400);
    return reply({ok:true});
  }catch{return fail(503)}
}


export async function onRequest({request,env}){
  async function rpc(op,item={},routine='winter_post'){
      const url=new URL(env.WISH_REST+'/rpc/'+routine);
      if(url.protocol!=='https:')throw Error();
      const res=await fetch(url,{method:'POST',redirect:'error',headers:{
        Authorization:'Bearer '+env.WISH_KEY,'Content-Type':'application/json'
      },body:JSON.stringify({op,item})});
      if(!res.ok)throw Error();
      return res.json();
  }
  return handle(request,env,{
    tree:(op,item)=>rpc(op,item,'winter_tree'),
    draw:()=>rpc('draw'),list:cursor=>rpc('list',{cursor}),add:item=>rpc('add',item),
    approve:id=>rpc('approve',{id}),remove:id=>rpc('remove',{id})
  });
}