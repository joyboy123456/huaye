// 使用临时授权进行一次只读连通性测试。仅在隔离演练库中创建测试画框。
import { createHash, randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { request as http } from 'node:http'
import { request as https } from 'node:https'
import { join } from 'node:path'
import { homedir } from 'node:os'

const stage = process.argv[2] === 'stage'
const external = process.argv[2] === 'public'
if (!stage && !external && process.argv[2] !== 'live') throw Error('请选择 stage、live 或 public')
const name = 'huaye.xmyin.com'
const origin = 'https://' + name
const resource = origin + '/mcp'
function check(ok, reason) { if (!ok) throw Error(reason) }
function send(path, headers = {}, payload = null) {
  return new Promise((resolve, reject) => {
    const transport = external ? https : http
    const req = transport({
      host: external ? name : '127.0.0.1', port: external ? 443 : stage ? 42867 : 41867,
      method: payload === null ? 'GET' : 'POST', path, signal: AbortSignal.timeout(75000),
      headers: { host: name, ...(!external && {'x-forwarded-proto':'https'}), ...headers,
        ...(payload !== null && {'content-length':Buffer.byteLength(payload)}) },
    }, res => {
      const chunks=[]
      res.on('data',c=>chunks.push(c))
      res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,raw:Buffer.concat(chunks)}))
    })
    req.on('error',()=>reject(Error('连接画页失败')))
    req.end(payload)
  })
}
function json(response, code=200) {
  check(response.status===code, 'HTTP 状态异常 '+response.status+'，期望 '+code)
  return JSON.parse(response.raw)
}
const form = (path,values,headers={}) => send(path,{'content-type':'application/x-www-form-urlencoded',...headers},new URLSearchParams(values).toString())
const landing=await send('/')
check(landing.status===200 && landing.raw.includes('登录画页') && landing.raw.includes('个人画库'),'登录入口不匹配')
const tablet = '/download/huaye-tablet.apk'
check(landing.raw.includes('href="'+tablet+'"'),'登录页缺少安卓下载入口')
const apk = await send(tablet)
check(apk.status===200 && apk.headers['content-type']==='application/vnd.android.package-archive' &&
  apk.raw.equals(readFileSync('dist/huaye-tablet-debug.apk')),'安卓安装包不一致')
console.log('PASS 安卓安装包下载')
const unauthorized=await send('/mcp')
check(unauthorized.status===401 && unauthorized.headers['www-authenticate']?.includes(origin+'/.well-known/oauth-protected-resource/mcp'),'缺少授权发现')
check(json(await send('/.well-known/oauth-protected-resource/mcp')).resource===resource,'资源地址异常')
check(json(await send('/.well-known/oauth-authorization-server')).issuer===origin,'颁发者异常')
for (const path of ['/api/list','/download/huaye-desktop.zip','/auth/mcp']) check((await send(path)).status===401,'匿名访问未被拦截')
console.log('PASS 公开发现、匿名拦截')
const redirect='http://127.0.0.1:41239/callback'
const scope='mcp offline_access'
const reg=json(await send('/oauth/register',{'content-type':'application/json'},JSON.stringify({
  client_name:'Huaye release verification',redirect_uris:[redirect],scope,token_endpoint_auth_method:'none',
  grant_types:['authorization_code','refresh_token'],response_types:['code'],application_type:'native',
})),201)
const client_id=reg.client_id
const state=randomBytes(16).toString('hex')
const verifier=randomBytes(32).toString('base64url')
const challenge=createHash('sha256').update(verifier).digest('base64url')
const authorize='/oauth/authorize?'+new URLSearchParams({client_id,redirect_uri:redirect,response_type:'code',scope,state,resource,code_challenge:challenge,code_challenge_method:'S256'})
const login=await send(authorize)
const path=login.raw.toString().match(/action="(\/login\?next=[^"]+)"/)?.[1]
check(login.status===200 && path && new URL(path,origin).searchParams.get('next')===authorize,'授权登录页面异常')
// 公网检查复用仅在本机网关建立的一次性测试会话，不将管理员密码发往外部地址。
const password=readFileSync(stage?join(process.argv[3],'staging/test-pass'):join(homedir(),'.huaye/画页访问码.txt'),'utf8').trim()
async function signIn() {
  if(!external) return await form(path,{username:'admin',password},{origin})
  const data = new URLSearchParams({username:'admin',password}).toString()
  return new Promise((ok,fail)=>{
    const req=http({host:'127.0.0.1',port:41867,method:'POST',path,headers:{host:name,origin,'x-forwarded-proto':'https',
      'content-type':'application/x-www-form-urlencoded','content-length': Buffer.byteLength(data)}},r=>{
      r.resume()
      ok({status:r.statusCode,headers:r.headers})
    })
    req.on('error',fail)
    req.end(data)
  })
}
const signed=await signIn()
check(signed.status===303&&signed.headers.location===authorize,'登录后授权流程未保留')
const cookie=signed.headers['set-cookie'][0].split(';')[0]
let token
try {
  const consent=await send(authorize,{cookie})
  const csrf=consent.raw.toString().match(/name="csrf" value="([^"]+)"/)?.[1]
  check(consent.status===200&&csrf,'授权确认页异常')
  const response=await form('/oauth/authorize',{csrf,decision:'allow'},{cookie,origin})
  check(response.status===303,'授权回调失败')
  const redirectUrl=new URL(response.headers.location)
  const params=redirectUrl.searchParams
  check(params.get('state')===state&&params.get('iss')===origin,'回调不匹配')
  token=json(await form('/oauth/token',{client_id,resource,code:params.get('code'),redirect_uri:redirect,code_verifier:verifier,grant_type:'authorization_code'}))
  check(token.access_token && token.refresh_token,'换码失败')
  console.log('PASS 登录、确认、PKCE、换码')
  const editor=await send('/',{cookie})
  check(editor.raw.includes('data-huaye-live data-huaye-auth data-huaye-reference'),'画布未启用远程浏览器')
  const boards=json(await send('/api/list',{cookie}))
  check(boards.length>0,'画库为空')
  for(const name of ['huaye-codex.zip','huaye-desktop.zip']){
    const pack=await send('/download/'+name,{cookie})
    check(pack.status===200&&pack.raw.equals(readFileSync(join('dist',name))),'插件包不一致')
  }
  check((await send('/mcp',{cookie})).status===401,'浏览器 cookie 不应授权 MCP')
  const auth=json(await send('/auth/mcp',{cookie}))
  check(auth.enabled,'远程 MCP 已停用')
  let session
  const rpc=async(method,params,credential=token.access_token)=>{
    const r=await send('/mcp',{'content-type':'application/json',authorization:'Bearer '+credential,
      accept:'application/json, text/event-stream',...(session&&{'mcp-session-id':session})},
      JSON.stringify({jsonrpc:'2.0',id:1,method,params}))
    session??=r.headers['mcp-session-id']
    return json(r).result
  }
  await rpc('initialize',{protocolVersion:'2025-06-18',clientInfo:{name:'Codex verification',version:'1'},capabilities:{}})
  check(session,'光标会话缺失')
  check((await rpc('tools/list',{})).tools.length===11,'工具清单异常')
  check((await rpc('tools/list',{},auth.token)).tools.length===11,'旧凭据兼容异常')
  const call=async(name,args)=>{
    const r=await rpc('tools/call',{name:'canvas_'+name,arguments:args})
    check(!r.isError,name+' 操作失败')
    return JSON.parse(r.content[0].text)
  }
  const list=await call('list',{})
  check(list.total===boards.length && list.boards.every(b=>b.url.startsWith(origin+'/?id=')),'画库数据不一致')
  console.log('PASS 云端插件包、会话、旧连接和 11 个工具，画布数量',list.total)
  const bad=await rpc('tools/call',{name:'canvas_browser',arguments:{action:'open',url:'http://127.0.0.1:41866/',width:390,height:844}})
  check(bad.isError,'未拦截非公网网址')
  const browser=await call('browser',{action:'open',url:'https://example.com/',width:1200,height:740})
  const nodes=await call('inspect',{session:browser.session,view:'elements'})
  check(nodes.items.length>0,'没有可见元素')
  if(stage){
    const {captureId,dir}=await call('browser',{action:'capture',session:browser.session})
    check(captureId&&!dir,'云端采集 ID 异常')
    const id='stage'+Date.now(), frame='index'
    const {rev,layerCount}=await call('rebuild',{id,frame,title:'隔离测试',captureId,base:0})
    const diff=await call('compare',{id,frame,captureId,rev})
    check(Number.isFinite(diff.meanAbsDiff),'缺少对照结果')
    console.log('PASS 演练库还原', layerCount, '图层，差异像素',diff.changed)
  }
  await call('browser',{action:'close',session:browser.session})
  console.log('PASS 隔离浏览器和元素读取')
  token=json(await form('/oauth/token',{client_id,resource,grant_type:'refresh_token',refresh_token:token.refresh_token}))
  check((await rpc('tools/list',{})).tools.length===11,'刷新令牌失败')
} finally {
  if(token) {
    await form('/oauth/revoke',{client_id,token:token.refresh_token||token.access_token})
    check((await send('/mcp',{authorization:'Bearer '+token.access_token})).status===401,'测试授权撤销失败')
  }
  await form('/logout',{},{cookie,origin})
}
console.log('PASS 刷新及测试授权撤销')
