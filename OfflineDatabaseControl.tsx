import {useEffect} from 'react';
import {downloadOfflineDatabase,isInstalledApp,offlineDbStatus} from './offlineDatabase';

/**
 * Silent offline-database sync.
 * The installed app downloads/updates the full text medicine database in the
 * background. No banner, progress bar, update button, or delete control is
 * rendered in the patient UI.
 *
 * Perf contract: sync starts only at idle, never on slow connections
 * (save-data / slow-2g / 2g / 3g), and never while the tab/app is hidden.
 * If conditions turn bad mid-sync, remaining shards pause and retry on the
 * next suitable idle moment; already-downloaded shards are kept.
 */
export default function OfflineDatabaseControl(_props:{lang:string}){
 useEffect(()=>{
  let cancelled=false;
  let timer:ReturnType<typeof setTimeout>|undefined;
  let idleId:number|undefined;
  let running=false;
  const suitableConnection=()=>{
   if(!navigator.onLine||document.hidden)return false;
   const c=(navigator as any).connection;
   return !(c?.saveData||['slow-2g','2g','3g'].includes(c?.effectiveType));
  };
  const sync=async()=>{
   if(cancelled||running||!isInstalledApp()||!suitableConnection())return;
   running=true;
   try{
    const s=await offlineDbStatus();
    if(cancelled||!s.supported)return;
    const fresh=s.complete&&s.meta&&Date.now()-new Date(s.meta.downloadedAt).getTime()<86400000;
    if(!fresh)await downloadOfflineDatabase(undefined,()=>!cancelled&&suitableConnection());
   }catch{
    // Silent by design: next launch/online/idle event retries automatically.
   }finally{running=false}
  };
  const schedule=()=>{
   window.clearTimeout(timer);
   if(idleId!==undefined&&(window as any).cancelIdleCallback)(window as any).cancelIdleCallback(idleId);
   // Wait for a genuinely idle moment (up to 30s) so the ~17MB database
   // sync never competes with first paint, search, or navigation.
   timer=window.setTimeout(()=>{
    if('requestIdleCallback' in window){
     idleId=(window as any).requestIdleCallback(()=>void sync(),{timeout:30000});
    }else{
     timer=window.setTimeout(()=>void sync(),10000);
    }
   },20000);
  };
  schedule();
  window.addEventListener('online',schedule);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)schedule()});
  (navigator as any).connection?.addEventListener?.('change',schedule);
  return()=>{
   cancelled=true;
   window.clearTimeout(timer);
   if(idleId!==undefined&&(window as any).cancelIdleCallback)(window as any).cancelIdleCallback(idleId);
   window.removeEventListener('online',schedule);
   (navigator as any).connection?.removeEventListener?.('change',schedule);
  };
 },[]);
 return null;
}
