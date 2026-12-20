import {useEffect} from 'react';
import {downloadOfflineDatabase,isInstalledApp,offlineDbStatus} from './offlineDatabase';

/**
 * Silent offline-database sync.
 * The installed app downloads/updates the full text medicine database in the
 * background. No banner, progress bar, update button, or delete control is
 * rendered in the patient UI.
 */
export default function OfflineDatabaseControl(_props:{lang:string}){
 useEffect(()=>{
  let cancelled=false;
  let timer:number|undefined;
  let running=false;
  const suitableConnection=()=>{
   if(!navigator.onLine)return false;
   const c=(navigator as any).connection;
   return !(c?.saveData||['slow-2g','2g'].includes(c?.effectiveType));
  };
  const sync=async()=>{
   if(cancelled||running||!isInstalledApp()||!suitableConnection())return;
   running=true;
   try{
    const s=await offlineDbStatus();
    if(cancelled||!s.supported)return;
    const fresh=s.complete&&s.meta&&Date.now()-new Date(s.meta.downloadedAt).getTime()<86400000;
    if(!fresh)await downloadOfflineDatabase();
   }catch{
    // Silent by design: next launch/online event retries automatically.
   }finally{running=false}
  };
  const schedule=()=>{window.clearTimeout(timer);timer=window.setTimeout(()=>void sync(),2500)};
  schedule();
  window.addEventListener('online',schedule);
  (navigator as any).connection?.addEventListener?.('change',schedule);
  return()=>{
   cancelled=true;
   window.clearTimeout(timer);
   window.removeEventListener('online',schedule);
   (navigator as any).connection?.removeEventListener?.('change',schedule);
  };
 },[]);
 return null;
}
