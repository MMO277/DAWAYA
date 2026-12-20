import {useEffect,useState} from 'react';
import {clearOfflineDatabase,downloadOfflineDatabase,isInstalledApp,offlineDbStatus,OfflineDbStatus} from './offlineDatabase';
const mb=(n?:number|null)=>n==null?'—':`${(n/1048576).toFixed(1)} MB`;
export default function OfflineDatabaseControl({lang}:{lang:string}){
 const ar=lang==='ar';const [s,setS]=useState<OfflineDbStatus|null>(null);const [busy,setBusy]=useState(false);const [prog,setProg]=useState('');const [err,setErr]=useState('');
 const refresh=()=>offlineDbStatus().then(setS).catch(()=>{});
 useEffect(()=>{refresh();const h=()=>refresh();window.addEventListener('dawaya_offline_db_changed',h);return()=>window.removeEventListener('dawaya_offline_db_changed',h)},[]);
 const download=async()=>{setBusy(true);setErr('');try{await downloadOfflineDatabase((d,t,b)=>setProg(`${d}/${t} · ${mb(b)}`));await refresh()}catch{setErr(ar?'التحميل مكملش. اتأكد من النت والمساحة وحاول تاني.':'Download incomplete. Check connection/storage and retry.')}finally{setBusy(false);setProg('')}};
 useEffect(()=>{if(!s||busy||!isInstalledApp()||!navigator.onLine)return;if(s.complete&&s.meta&&Date.now()-new Date(s.meta.downloadedAt).getTime()<86400000)return;const c=(navigator as any).connection;if(c?.saveData||['slow-2g','2g'].includes(c?.effectiveType))return;const t=setTimeout(()=>void download(),2500);return()=>clearTimeout(t)},[s?.complete]);
 if(!s?.supported)return null;
 return <div dir={ar?'rtl':'ltr'} style={{background:'#0D1F38',color:'#fff',padding:'8px 14px',display:'flex',gap:10,alignItems:'center',justifyContent:'center',flexWrap:'wrap',fontSize:'.84rem',fontWeight:700}}>
  <span>{s.complete?(ar?`قاعدة الأدوية كاملة محفوظة على الجهاز (${s.files}/${s.totalFiles}) وتشتغل بدون نت`:`Full medicine database saved on device (${s.files}/${s.totalFiles}) and works offline`):(ar?'احفظ قاعدة الأدوية كاملة على الجهاز عشان البحث والبدائل يشتغلوا بدون نت (حوالي 9 MB تحميل مضغوط)':'Save the full medicine database for offline search/alternatives (about 9 MB compressed)')}</span>
  {prog&&<span>{prog}</span>}{err&&<span role="alert">{err}</span>}
  <button disabled={busy} onClick={download} style={{border:0,borderRadius:999,padding:'6px 12px',fontWeight:800,cursor:'pointer'}}>{busy?(ar?'بيتحمل…':'Downloading…'):s.complete?(ar?'تحديث القاعدة':'Update database'):(ar?'تحميل القاعدة كاملة':'Download full database')}</button>
  {s.complete&&<button disabled={busy} onClick={async()=>{await clearOfflineDatabase();refresh()}} style={{border:'1px solid #94a3b8',background:'transparent',color:'#fff',borderRadius:999,padding:'5px 11px',fontWeight:800,cursor:'pointer'}}>{ar?'مسح من الجهاز':'Remove from device'}</button>}
  {s.usage!=null&&<span style={{opacity:.8}}>{ar?'مساحة التطبيق':'App storage'}: {mb(s.usage)}{s.quota?` / ${mb(s.quota)}`:''}</span>}
 </div>
}
