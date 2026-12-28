import { defineConfig, Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { BUILD_MARKER } from './buildMarker';

// Forced update (تحديث إجباري): OFF by default. For a big APK release set
// IS_MANDATORY_UPDATE = true AND MIN_SUPPORTED_APP_VERSION to the oldest
// app version still allowed (e.g. '3.4.0'); older installed apps then get
// a blocking screen leading to dawaya.online/download. Set back to
// false / null to switch it off again.
const IS_MANDATORY_UPDATE = false;
const MIN_SUPPORTED_APP_VERSION: string | null = null;
const APP_VERSION = '3.3.8';

/**
 * Generates both:
 * 1) precache-manifest.json (only the shell/core chunks needed to boot offline)
 * 2) app-version.json (unique buildId + version + mandatory flag so installed apps automatically
 * detect new deployments and show the In-App Update prompt!)
 */
function offlineAndInAppUpdatePlugin(): Plugin {
 let outDir = 'dist';
 let bundleFiles = new Set<string>();
 return {
 name: 'offline-and-in-app-update-manifest',
 configResolved(config) {
 outDir = config.build.outDir;
 },
 generateBundle(_options, bundle) {
 const coreAssets: string[] = [];
 bundleFiles = new Set(Object.keys(bundle));

 for (const fileName of Object.keys(bundle)) {
 if (fileName.endsWith('.js') || fileName.endsWith('.css')) {
 const normalized = './'+ fileName.replace(/^\/+/, '');
 // Core = only what the anonymous boot graph statically needs: entry
 // JS/CSS + React/router. Every other chunk (Firebase, QR, seed data,
 // interactions, catalogue, route pages) is runtime-cached by the service
 // worker the first time a route actually requests it; it is never listed
 // for precache, so a phone does not download code it may never open.
 const isCoreStartup =
 (fileName.endsWith('.css') && fileName.includes('index-')) ||
 (fileName.endsWith('.js') && fileName.includes('index-')) ||
 fileName.includes('vendor-react') ||
 fileName.includes('vendor-router');
 if (isCoreStartup) coreAssets.push(normalized);
 }
 }
 coreAssets.sort();
 // Boot script is a public/ file, not a bundle chunk; precache it with core.
 if (!coreAssets.includes('./boot.js')) coreAssets.push('./boot.js');
 if (!coreAssets.includes('./route-preload.js')) coreAssets.push('./route-preload.js');
 if (!coreAssets.includes('./stale-asset-recovery.js')) coreAssets.push('./stale-asset-recovery.js');
 // Route chunks are lazy, so without this the browser only discovers the
 // page chunk after the entry chunk downloads and runs (serial on weak
 // networks). This tiny generated script modulepreloads exactly the chunk
 // for the current path, in parallel with the entry, and nothing else.
 // The chunk's static dependency closure rides along: preloading only the
 // page chunk still left its imports (data service, thumb, trackers...)
 // undiscovered until it had downloaded and executed, a second serial
 // waterfall before the drug name could render. Entry/React/router are
 // already modulepreloaded by index.html, so they are left out here.
 const routeChunkFiles: Record<string, string> = {};
 for (const fileName of Object.keys(bundle)) {
 if (/^assets\/Home-[^/]+\.js$/.test(fileName)) routeChunkFiles.home = fileName;
 if (/^assets\/MedicinePage-[^/]+\.js$/.test(fileName)) routeChunkFiles.medicine = fileName;
 if (/^assets\/Medicines-[^/]+\.js$/.test(fileName)) routeChunkFiles.medicines = fileName;
 }
 const alreadyInShell = (fileName: string) =>
 /^assets\/index-[^/]+\.js$/.test(fileName) ||
 fileName.includes('vendor-react') ||
 fileName.includes('vendor-router');
 const staticClosure = (start: string): string[] => {
 const seen = new Set<string>();
 const queue = [start];
 while (queue.length) {
 const fileName = queue.pop() as string;
 if (seen.has(fileName)) continue;
 seen.add(fileName);
 const chunk: any = (bundle as any)[fileName];
 for (const dep of chunk?.imports || []) {
 if (!seen.has(dep)) queue.push(dep);
 }
 }
 return [...seen].filter((fileName) => !alreadyInShell(fileName)).sort();
 };
 const routeChunks: Record<string, string[]> = {};
 for (const [route, fileName] of Object.entries(routeChunkFiles)) {
 routeChunks[route] = staticClosure(fileName);
 }
 // Returning signed-in devices only: modulepreload Firebase App/Auth beside
 // the entry chunk so session restore does not wait for React to mount and
 // then discover the Auth SDK serially. Anonymous visitors get no preload:
 // the generated script checks the same session hint as firebaseConfig.ts.
 const authChunks = Object.keys(bundle)
 .filter((fileName) => /vendor-firebase-(app|auth)-[^/]+\.js$/.test(fileName))
 .sort();
 this.emitFile({
 type: 'asset',
 fileName: 'route-preload.js',
 source:
 '(function(){try{var p=location.pathname;var c=' +
 JSON.stringify(routeChunks) +
 ';var a=' +
 JSON.stringify(authChunks) +
 ';var f=(p==="/"||p==="/index.html")?c.home:/^\\/medicine\\//.test(p)?c.medicine:/^\\/medicines\\/?$/.test(p)?c.medicines:null;' +
 'var base=document.currentScript&&document.currentScript.src?document.currentScript.src.replace(/route-preload\\.js.*$/,""):"/";' +
 'var add=function(list){if(!list)return;for(var i=0;i<list.length;i++){var l=document.createElement("link");l.rel="modulepreload";l.href=base+list[i];document.head.appendChild(l);}};' +
 'add(f);var hint=false;try{hint=localStorage.getItem("dawaya_auth_hint_v1")==="1";if(!hint){for(var i=0;i<localStorage.length;i++){var k=localStorage.key(i)||"";if(k.indexOf("firebase:authUser:")===0||k.indexOf("aa_cached_role_")===0){hint=true;break;}}}if(!hint){for(var j=0;j<sessionStorage.length;j++){var sk=sessionStorage.key(j)||"";if(sk.indexOf("firebase:authUser:")===0){hint=true;break;}}}}catch(e){}' +
 'if(hint)add(a);}catch(e){}})();' +
 // Async-CSS promotion: SSR medicine documents preload the app stylesheet
 // instead of blocking first paint on it (see functions/_seo/shell.js);
 // promote it to a real stylesheet as soon as it arrives.
 '(function(){try{var o=null;var promote=function(l){if(!l||l.rel==="stylesheet"||l.__dwCssPromoted)return;l.__dwCssPromoted=true;var apply=function(){l.rel="stylesheet";if(o)o.disconnect();};l.addEventListener("load",apply);if(l.sheet)apply();};var scan=function(){var ls=document.querySelectorAll("link[data-dw-async-css]");for(var i=0;i<ls.length;i++)promote(ls[i]);};scan();o=new MutationObserver(scan);o.observe(document.documentElement,{childList:true,subtree:true});}catch(e){}})();',
 });
 // Self-hosted font subsets used on first paint (Arabic 400/700 are
 // preloaded in index.html; 600 joins them so headings work offline).
 for (const font of [
 './fonts/ibm-plex-sans-arabic-400-arabic.woff2',
 './fonts/ibm-plex-sans-arabic-700-arabic.woff2',
 ]) {
 if (!coreAssets.includes(font)) coreAssets.push(font);
 }

 const nowTs = Date.now();
 // Deterministic manifest version: identical asset lists produce the same
 // version, so the service worker can skip re-precaching entirely when
 // nothing changed (previously Date.now() forced a full re-download).
 const manifestVersion = createHash('sha256')
 .update(JSON.stringify({ coreAssets }))
 .digest('hex')
 .slice(0, 16);

 this.emitFile({
 type: 'asset',
 fileName: 'precache-manifest.json',
 source: JSON.stringify(
 {
 version: manifestVersion,
 coreAssets,
 },
 null,
 2
 ),
 });

 this.emitFile({
 type: 'asset',
 fileName: 'app-version.json',
 source: JSON.stringify(
 {
 buildId: `build-${APP_VERSION}-${nowTs}`,
 marker: BUILD_MARKER,
 version: APP_VERSION,
 mandatory: IS_MANDATORY_UPDATE,
 minSupportedVersion: MIN_SUPPORTED_APP_VERSION,
 downloadUrl: 'https://dawaya.online/download',
 requiresNewApk: IS_MANDATORY_UPDATE && Boolean(MIN_SUPPORTED_APP_VERSION),
 titleAr: IS_MANDATORY_UPDATE
 ? `تحديث هام وإجباري لمنصة دوايا | DAWAYA (v${APP_VERSION})`
 : `تحديث شامل جديد متاح لمنصة دوايا | DAWAYA (v${APP_VERSION})`,
 titleEn: IS_MANDATORY_UPDATE
 ? `Critical Mandatory DAWAYA Update (v${APP_VERSION})`
 : `Comprehensive New DAWAYA Update (v${APP_VERSION})`,
 notesAr: [
 'دمج موسوعة الأدوية المصرية الشاملة (26,572+ مستحضر دوائي) مع البدائل والأسعار والتحذيرات السريرية الـ 7.',
 'محرك الأمان الدوائي المركزي لفحص الحساسية وتكرار المادة الفعالة والتداخلات الدوائية.',
 'لوحة المريض الموحدة (Patient Dashboard) ورادار الروشتات الذكي والروشتة الخضراء.',
 'منبه جرعات ذكي ومزامنة سحابية آمنة لحسابك الصحي.',
 ],
 notesEn: [
 'Full Egyptian medicine database (26,572+ medicines) with equivalents, indicative recorded prices, and 7-condition warnings.',
 'Central Medication Safety Engine for allergy, duplicate ingredient, and interaction screening.',
 'Unified Patient Dashboard, Smart Prescription Radar, and expanded Green Prescription.',
 'Smart dose alarm clock and secure cloud health profile sync.',
 ],
 publishedAt: new Date().toISOString().slice(0, 10),
 },
 null,
 2
 ),
 });
 },
 closeBundle() {
 // A stale copy of an old build sits in public/assets (139 hashed files);
 // Vite copies public/ verbatim, so without this the deploy ships dead
 // chunks forever. Remove anything in <outDir>/assets that this build did
 // not emit. (Deleting public/assets from the repo is also safe; this
 // guard keeps deploys clean either way.)
 try {
 const assetsDir = path.join(outDir, 'assets');
 if (!fs.existsSync(assetsDir)) return;
 for (const entry of fs.readdirSync(assetsDir)) {
 if (!bundleFiles.has(`assets/${entry}`)) {
 fs.rmSync(path.join(assetsDir, entry), { force: true });
 }
 }
 } catch {
 /* cleanup is best-effort; never fail a deploy for it */
 }
 },
 };
}

export default defineConfig({
 plugins: [react(), offlineAndInAppUpdatePlugin()],
 // Cloudflare Pages serves from the domain root; GitHub Pages serves from /DAWAYA/.
 // A relative base breaks deep links (e.g. /medicine/eg-1 would request /medicine/assets/...).
 base: process.env.CF_PAGES ? '/': './',
 esbuild: {
 drop: ['debugger', 'console'],
 legalComments: 'none',
 },
 build: {
 emptyOutDir: true,
 target: 'es2020',
 cssCodeSplit: true,
 chunkSizeWarningLimit: 900,
 modulePreload: {
 polyfill: false,
 // Belt-and-braces: the anonymous shell must never modulepreload the
 // intent-loaded Firebase / catalogue / interactions chunks. (The real
 // fix is the static-import split; this guards against regressions.)
 resolveDependencies: (_filename, deps) =>
 deps.filter(
 (dep) =>
 !dep.includes('vendor-firebase-') &&
 !dep.includes('egyptian-drug-db') &&
 !dep.includes('interactions-core')
 ),
 },
 minify: 'esbuild',
 rollupOptions: {
 output: {
 manualChunks(id) {
 if (id.includes('node_modules')) {
 if (id.includes('three')) return 'vendor-three';
 // Firebase split by product: storage (upload/delete only) must never ride
 // along with auth/firestore on the homepage/boot graph.
 if (id.includes('@firebase/storage') || id.includes('firebase/storage')) return 'vendor-firebase-storage';
 if (id.includes('@firebase/auth') || id.includes('firebase/auth')) return 'vendor-firebase-auth';
 if (id.includes('@firebase/firestore') || id.includes('firebase/firestore') || id.includes('webchannel-wrapper')) return 'vendor-firebase-firestore';
 if (id.includes('firebase')) return 'vendor-firebase-app';
 if (id.includes('html5-qrcode')) return 'vendor-qr-scanner';
 if (id.includes('qrcode')) return 'vendor-qr';
 if (id.includes('react-router')) return 'vendor-router';
 if (id.includes('react')) return 'vendor-react';
 }
 const shardMatch = id.match(/interactionsRulesShard(\d+)\.ts/);
 if (shardMatch) return `interactions-rules-${shardMatch[1]}`;
 if (id.includes('interactionsCore') || id.includes('interactionsShardIndex')) return 'interactions-core';
 if (id.includes('egyptianDrugDatabase')) return 'egyptian-drug-db';
 if (id.includes('interactionCatalogMap')) return 'interaction-catalog-map';
 if (id.includes('medicalMysteryData') || id.includes('nurseAcademyData') || id.includes('openWorldHospitalData')) return 'data-games';


 },
 },
 },
 },
});
