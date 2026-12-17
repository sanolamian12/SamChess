// 한 단계를 돌리고 서버 · DB의 CPU를 함께 잰다 — node tools/load/stage.mjs <drive|war> <N> <재는 초> <첫 계정> (환경은 up.sh)
import { execFileSync as ex, spawn } from 'node:child_process';
import { appendFileSync } from 'node:fs';
const D=import.meta.dirname.replaceAll('\\','/'),S=D+'/.tmp';process.env.MSYS_NO_PATHCONV='1';
const [script,N,sec,from]=process.argv.slice(2);
const cpu=()=>{const g=c=>Number(/usage_usec (\d+)/.exec(ex('docker',['exec',c,'cat','/sys/fs/cgroup/cpu.stat']).toString())[1]);
 const procs=ex('docker',['exec','lt-server','sh','-c','for p in /proc/[0-9]*; do tr "\\0" " " < $p/cmdline; echo; cut -d" " -f14,15 $p/stat; done 2>/dev/null']).toString().split('\n');
 const p=k=>{const i=procs.findIndex(l=>l.includes(k)&&l.startsWith('node'));const [a,b]=(procs[i+1]??'0 0').split(' ').map(Number);return (a+b)*1e4;};
 return {t:Date.now(),server:g('lt-server'),pg:g('lt-pg'),api:p('server-api/src/main.ts'),battle:p('packages/server/src/main.ts')};};
const c=spawn('docker',['run','--rm','--network','lt','--env-file',S+'/env','--cpuset-cpus','8-15','-v','lt-app:/app','-v',D+':/app/tools/load:ro','-v',S+'/keys:/keys','-w','/app','node:22-slim','node','--no-warnings','--max-old-space-size=6000','--experimental-strip-types',`tools/load/${script}.ts`,N,sec,from]);
let a=null,b=null,buf='';const err=[];
c.stderr.on('data',d=>err.push(String(d)));
c.stdout.on('data',d=>{buf+=d;let i;while((i=buf.indexOf('\n'))>=0){const l=buf.slice(0,i);buf=buf.slice(i+1);
 if(l.startsWith('MEASURE'))a=cpu();else if(l.startsWith('END')){b=cpu();}else if(l.startsWith('{')){const u=k=>Math.round((b[k]-a[k])/((b.t-a.t)*10))/1;
  const r={...JSON.parse(l),cpuPct:{server:u('server'),api:u('api'),battle:u('battle'),pg:u('pg')}};appendFileSync(S+`/out-${script}.jsonl`,JSON.stringify(r)+'\n');
  const {routes,...head}=r;console.log(JSON.stringify(head));for(const [k,v] of Object.entries(routes??{}).slice(0,16))console.log('  ',k.padEnd(28),JSON.stringify(v));}}});
c.on('close',()=>{if(err.length)console.log('STDERR',err.join('').slice(0,1500));});
