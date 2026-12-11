import {CUSTOMER_RISK_KEY} from './orders/customer-risk.mjs';
import {SoftwareUpdate} from './core/software-update.mjs';
import {WebsiteProductBridge} from './inventory/website-product-bridge.mjs';
import {readMappingWorkspace} from './mapping/workspace.mjs';
import {InventoryBatchEdit} from './inventory/batch-edit.mjs';
import {SourceTaskReadback} from './inventory/source-task-readback.mjs';
import {SourceRenameService} from './mapping/source-rename.mjs';
import {PriceTaskVerification} from './inventory/price-task-verification.mjs';
import {sameSourceIdentity} from './sync/source-changes.mjs';
import {ProductSyncWorkflow} from './inventory/sync-workflow.mjs';
import {ManualChat} from './manual-chat.mjs';
import {translateManualReply,backTranslateManualReply,generateFacebookReplyDraft,generateManualAssistantDraft,recognizeImageText,ChatTranslationCache,translateChatMessages} from './manual-translation.mjs';
import {AdsPowerInboxScanner,AdsPowerScanSessions} from './adspower-inbox.mjs';
import {ManualProductImages} from './manual-product-images.mjs';
import {WhatsAppWebClient} from './orders/whatsapp-web-client.mjs';
import {WhatsAppStructuredBrowser as WhatsAppBrowser} from './orders/whatsapp-structured-browser.mjs';
import {AssistantSettings} from './orders/assistant-settings.mjs';
import {asyncSecretStorage} from './core/async-secret-storage.mjs';
import {promptForApiKey} from './core/native-secret-prompt.mjs';
import {createReadyOpener} from './core/ready-opener.mjs';
import {openExternalWebLink} from './core/external-link.mjs';
import {QuickReplies} from './quick-replies.mjs';
import {fictionalAssistantConnectors} from './orders/assistant-test-fixture.mjs';
import {loadAssistantConnectors} from './orders/assistant-connectors.mjs';
import {app,BrowserWindow,ipcMain,safeStorage,shell,dialog,screen,session,Tray,Menu,nativeImage,clipboard} from 'electron';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {mkdtemp,cp,writeFile,readFile,unlink,mkdir} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import os from 'node:os';
import {zipDiagnosticDirectory} from './core/diagnostic-zip.mjs';
import {ensureDirectories,copyProfileIfEmpty,readJSON,writeDiagnosticZipManifest,appendLog} from './core/files.mjs';
import {publicError} from './core/errors.mjs';
import {DesktopOAuth} from './google/oauth.mjs';
import {SheetsClient} from './google/sheets.mjs';
import {Orchestrator} from './services/orchestrator.mjs';
import {runDailyInventorySync} from './inventory/daily-sync.mjs';
import {createAvailableWebsiteProducts} from './inventory/website-bulk-create.mjs';
import {configureGoogleNetwork} from './core/network.mjs';
import {APP_NAME,SECURE_STORAGE_APP_NAME,DISPLAY_NAME,SOURCE_URL,TARGET_SPREADSHEET_ID,TARGET_SPREADSHEET_URL,TARGET_TITLE} from './config.mjs';
import {openOrderDatabase,orderDatabasePath} from './orders/database.mjs';
import {OrderAppService} from './orders/order-app-service.mjs';
import {validateExtraction} from './orders/order-assistant.mjs';
import {cachedCustomerProfileMessages} from './orders/customer-profile-messages.mjs';
import {CURRENT_ORDER_SCHEMA_VERSION} from './orders/migrations/index.mjs';
import {createVerifiedBackup,createAutomaticBackup,validateOrderDatabaseFile,replaceDatabaseAtomically,finalizeDatabaseReplacement,rollbackDatabaseReplacement,manualBackupName,recordOrderDataAudit} from './orders/order-data-protection.mjs';
import {buildProfitWorkbookBuffer} from './orders/profit-export.mjs';
import {googleMapsSearchUrl} from './orders/google-maps-link.mjs';
import {AddressDeliveryVerifier,loadAddressVerificationConfiguration,normalizeDeliveryRange} from './orders/address-delivery-verification.mjs';
import {closeKdocsWorkspace} from './source/browser.mjs';
import {LocalWebServer} from './local-web-server.mjs';
import {SHOPPLUS_FILE_FILTER_EXTENSIONS,shopPlusExtension,validateShopPlusUpload} from './orders/shopplus-file.mjs';
import {ShopPlusConnection} from './orders/shopplus-api.mjs';
import {ShopPlusProductCatalog} from './inventory/shopplus-product-catalog.mjs';
import {checkLocalPrice} from './inventory/product-master.mjs';
import {LocalProducts,encodeLocalProductImage} from './inventory/local-products.mjs';
import {createInventoryPageView} from './inventory/page-view.mjs';
import {UnifiedInventory} from './inventory/unified-inventory.mjs';
import {posterCandidates,decodePosterExport,readPosterTemplate} from './inventory/product-poster.mjs';
import {projectChatProductCatalog} from './orders/chat-product-catalog.mjs';
const directory=path.dirname(fileURLToPath(import.meta.url)),PRODUCTION_WEB_PORT=43877;
const wait=milliseconds=>new Promise(resolve=>setTimeout(resolve,milliseconds));
app.setName(APP_NAME);const testMode=process.env.NODE_ENV==='test'||process.argv.includes('--orders-test-browser-workspace');const testUserData=testMode&&process.argv.find(value=>value.startsWith('--orders-test-user-data=')),testExcel=testMode&&process.argv.find(value=>value.startsWith('--orders-test-excel=')),testSaveDirectory=testMode&&process.argv.find(value=>value.startsWith('--orders-test-save-directory=')),testDataDirectory=testMode&&process.argv.find(value=>value.startsWith('--orders-test-data-directory=')),testRestoreFile=testMode&&process.argv.find(value=>value.startsWith('--orders-test-restore-file=')),testCancelSave=testMode&&process.argv.includes('--orders-test-cancel-save'),testCancelDataSave=testMode&&process.argv.includes('--orders-test-cancel-data-save'),testAddressDeliverable=testMode&&process.argv.includes('--orders-test-address-deliverable'),testBrowserWorkspace=testMode&&process.argv.includes('--orders-test-browser-workspace'),testBrowserUrlFile=testMode&&process.argv.find(value=>value.startsWith('--orders-test-browser-url-file=')),testTrayBoundsFile=testMode&&process.argv.find(value=>value.startsWith('--orders-test-tray-bounds-file='));app.setPath('userData',testUserData?path.resolve(testUserData.slice('--orders-test-user-data='.length)):path.join(app.getPath('appData'),APP_NAME));
// Set after the production data path is fixed and before app ready, so changing
// the Keychain service does not move or duplicate any user-owned application data.
app.setName(SECURE_STORAGE_APP_NAME);
const isolatedUserData=process.argv.find(value=>value.startsWith('--isolated-user-data='));if(isolatedUserData){const selected=path.resolve(isolatedUserData.slice('--isolated-user-data='.length)),production=path.join(app.getPath('appData'),APP_NAME);if(selected===production||selected.startsWith(production+path.sep))throw new Error('隔离目录不能是正式应用数据目录');app.setPath('userData',selected);}
let window,paths,orchestrator,startupLogFile,orderDatabase,orderApp,orderDatabaseError,addressVerifier,webServer,tray,priceCheckTimer,orderSyncTimer,orderSyncRunning=false,manualChat,quitting=false,suppressCloseActivation=false,suppressCloseActivationTimer;const excelSelections=new Map(),uploadedPreviewFiles=new Map(),restoreSelections=new Map(),operations=new Map();
async function clearExcelSelections(){const temporary=[];for(const selection of excelSelections.values())if(selection?.temporary)temporary.push(selection.filePath);temporary.push(...uploadedPreviewFiles.values());excelSelections.clear();uploadedPreviewFiles.clear();await Promise.all(temporary.map(filePath=>unlink(filePath).catch(error=>{if(error.code!=='ENOENT')throw error;})));}
function lifecycle(stage,message,metrics={}){
  console.error(`[${stage}] ${message}`);if(startupLogFile)appendLog(startupLogFile,{timestamp:new Date().toISOString(),stage,message,metrics}).catch(error=>console.error('[startup-log]',error.message));
}
function nativeFailure(title,error){const safe=publicError(error);lifecycle('fatal',safe.message,{code:safe.code,stage:safe.stage});if(app.isReady())dialog.showErrorBox(title,`${safe.stage}：${safe.message}`);}
function revealWindow(){
  if(!window||window.isDestroyed())return false;
  if(window.isMinimized())window.restore();
  const bounds=window.getBounds(),visible=screen.getAllDisplays().some(display=>{const area=display.workArea;return bounds.x<area.x+area.width&&bounds.x+bounds.width>area.x&&bounds.y<area.y+area.height&&bounds.y+bounds.height>area.y;});
  if(!visible)window.center();window.show();window.moveTop();app.focus({steal:true});window.focus();lifecycle('window','主窗口已显示并获得焦点',{bounds:window.getBounds(),visible:window.isVisible()});return true;
}
const rendererUrl=new URL('../renderer/index.html',import.meta.url);
function allowedSender(event){
  try{
    if(!window||window.isDestroyed()||event.sender!==window.webContents||event.senderFrame!==window.webContents.mainFrame)return false;
    const sender=new URL(event.senderFrame.url);
    if(sender.protocol===rendererUrl.protocol&&sender.host===rendererUrl.host&&sender.pathname===rendererUrl.pathname)return true;
    return Boolean(webServer?.origin&&sender.origin===webServer.origin&&sender.pathname==='/'&&sender.searchParams.get('token')===webServer.token);
  }
  catch{return false;}
}
let softwareUpdater,activeOperations=0;
async function dispatch(channel,payload){const updateOperation=channel.startsWith('app:update-'),flushOperation=channel==='app:assistant-flushed'||channel==='orders:saveAssistantWorkspace';if(softwareUpdater?.busy&&!updateOperation&&!flushOperation)return {ok:false,error:{message:'正在准备软件更新，请稍候；当前工作将先保存',code:'UPDATE_BUSY'}};const operation=operations.get(channel);if(!operation)return {ok:false,error:{stage:'安全检查',message:'未知本地操作',code:'UNKNOWN_OPERATION'}};if(!updateOperation)activeOperations++;try{return {ok:true,data:await operation(payload)}}catch(error){return {ok:false,error:publicError(error)}}finally{if(!updateOperation)activeOperations--;};}
function handler(channel,operation){operations.set(channel,operation);ipcMain.handle(channel,async(event,payload)=>allowedSender(event)?dispatch(channel,payload):{ok:false,error:{stage:'安全检查',message:'拒绝未知页面请求',code:'INVALID_SENDER'}});}
const openDialog=options=>window&&!window.isDestroyed()?dialog.showOpenDialog(window,options):dialog.showOpenDialog(options);
const saveDialog=options=>window&&!window.isDestroyed()?dialog.showSaveDialog(window,options):dialog.showSaveDialog(options);
const openDashboard=createReadyOpener(()=>app.whenReady().then(bootstrap),async()=>{if(process.argv.some(value=>value.startsWith('--verify-packaged-startup=')))return true;if(process.env.NODE_ENV==='test'&&!testBrowserWorkspace)return createWindow();if(!webServer?.url)throw new Error('本地管理页面尚未就绪');if(testBrowserUrlFile){await writeFile(path.resolve(testBrowserUrlFile.slice('--orders-test-browser-url-file='.length)),webServer.url,{encoding:'utf8',mode:0o600});return true;}await createWindow(webServer.url);lifecycle('local-web','桌面管理窗口已打开');return true;});
function createTray(){if(tray)return tray;const openFromTray=()=>openDashboard().catch(error=>nativeFailure('无法打开管理页面',error)),quitFromTray=()=>{quitting=true;lifecycle('lifecycle','收到菜单栏退出请求');app.quit();};const source=nativeImage.createFromPath(path.resolve(app.getAppPath(),'assets/app-icon-1024.png'));if(source.isEmpty())throw new Error('菜单栏图标无法加载');const icon=source.resize({width:18,height:18,quality:'best'});tray=new Tray(icon);tray.setToolTip(DISPLAY_NAME);tray.setContextMenu(Menu.buildFromTemplate([{label:'打开管理页面',click:openFromTray},{type:'separator'},{label:'退出',click:quitFromTray}]));tray.on('click',openFromTray);if(testMode)Object.defineProperty(app,'__liaodanTrayTest',{configurable:true,value:Object.freeze({labels:Object.freeze(['打开管理页面','退出']),invoke:label=>{if(label==='打开管理页面')return openFromTray();if(label==='退出')return quitFromTray();throw new Error('未知菜单栏测试操作');}})});return tray;}
let assistantConnectors={},assistantSettings,shopPlusConnection,shopPlusProductCatalog,whatsappBrowser,secureStorage;
const encodeChatThumbnail=dataUrl=>{const source=nativeImage.createFromDataURL(dataUrl);if(source.isEmpty())throw new Error('图片无法生成缩略图');const size=source.getSize(),scale=Math.min(1,1600/Math.max(size.width,size.height));const resized=scale<1?source.resize({width:Math.max(1,Math.round(size.width*scale)),height:Math.max(1,Math.round(size.height*scale)),quality:'good'}):source;return 'data:image/jpeg;base64,'+resized.toJPEG(80).toString('base64');};
function updateSettingsConnector(){const state=assistantSettings?.state,p=state?.providers[state.activeProvider];if(assistantSettings?.saved){assistantConnectors.extractor=p?.key&&p?.model?{mode:"configured",extract:input=>assistantSettings.extract(input)}:null;if(orderApp)orderApp.assistant.extractor=assistantConnectors.extractor;}}
const emitOrderSync=value=>{if(window&&!window.isDestroyed())window.webContents.send('app:orders-synced',value);webServer?.emit('orders-synced',value);};
const emitProgress=value=>{if(window&&!window.isDestroyed())window.webContents.send('app:progress',value);webServer?.emit('progress',value);};
async function syncShopPlusOrders({automatic=false}={}){
  if(softwareUpdater?.busy)throw new Error('正在准备软件更新');if(!orderApp||!shopPlusConnection)throw new Error('订单服务尚未准备好');
  if(orderSyncRunning)throw new Error('订单同步正在进行，请稍候');
  orderSyncRunning=true;
  try{
    const sync=orderApp.shopPlusSyncStatus(),response=await shopPlusConnection.listLatestOrders({updatedAtMin:sync.lastSuccessfulAt||null});
    await shopPlusConnection.markVerified('已通过 ShopPlus 订单读取验证');
    const result=await orderApp.syncShopPlusApiOrders({orders:response.orders,fetchedAt:new Date().toISOString(),truncated:response.truncated});
    const value={automatic,result,response};
    if(result.imported)emitOrderSync(value);
    return value;
  }catch(error){await shopPlusConnection.markFailed(`同步失败：${String(error?.message||error)}`).catch(()=>{});throw error;}
  finally{orderSyncRunning=false;}
}
function scheduleShopPlusOrderSync(){
  clearInterval(orderSyncTimer);orderSyncTimer=null;
  const schedule=orderApp?.orderSyncSchedule();
  if(!schedule?.enabled)return schedule;
  const run=()=>syncShopPlusOrders({automatic:true}).catch(error=>lifecycle('shopplus-order-sync','定时订单更新未完成',{message:String(error?.message||error)}));
  orderSyncTimer=setInterval(run,schedule.intervalMinutes*60*1000);orderSyncTimer.unref?.();
  return schedule;
}
function installOrderApp(){orderApp=new OrderAppService({...assistantConnectors,database:orderDatabase,aiGateway:assistantConnectors.aiGateway||assistantSettings,userDataPath:paths.base,addressVerifier,beforeCommit:()=>createAutomaticBackup(orderDatabase,{userDataPath:paths.base,reason:'before_import',maxVersion:CURRENT_ORDER_SCHEMA_VERSION})});orderDatabaseError=null;if(testMode&&testUserData){const interval=process.argv.find(v=>v.startsWith('--orders-test-online-interval='));if(interval)orderApp.assistant.online.intervalMs=Math.max(100,Number(interval.split('=')[1])||15000);}orderApp.assistant.online.subscribe?.(value=>{if(window&&!window.isDestroyed())window.webContents.send('app:assistant-changed',value);webServer?.emit('assistant-changed',value);});orderApp.assistant.online.start();scheduleShopPlusOrderSync();clearInterval(priceCheckTimer);if(!testMode){const check=()=>orderApp?.checkProductPrices().then(result=>{if(result.pending&&window&&!window.isDestroyed())window.webContents.send('app:assistant-changed',{kind:'product-price',pending:result.pending});}).catch(error=>lifecycle('product-price','网站售价检查暂未完成',{message:error.message}));setTimeout(check,5000).unref?.();priceCheckTimer=setInterval(check,24*60*60*1000);priceCheckTimer.unref?.();}}
async function ensureDailyOrderBackup(){const day=new Date().toISOString().slice(0,10),saved=orderDatabase.prepare("SELECT value FROM order_app_metadata WHERE key='last_daily_backup_day'").get()?.value;if(saved===day)return false;await createAutomaticBackup(orderDatabase,{userDataPath:paths.base,reason:'daily',maxVersion:CURRENT_ORDER_SCHEMA_VERSION});orderDatabase.prepare("INSERT INTO order_app_metadata(key,value) VALUES('last_daily_backup_day',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(day);return true;}
async function restoreOrdersDatabase(backupFile){let retainedRisk;validateOrderDatabaseFile(backupFile,{maxVersion:CURRENT_ORDER_SCHEMA_VERSION});await orderApp.assistant.online.stop();const databaseFile=orderDatabasePath(paths.base);try{await createAutomaticBackup(orderDatabase,{userDataPath:paths.base,reason:'before_restore',maxVersion:CURRENT_ORDER_SCHEMA_VERSION});orderApp.invalidatePreviews();const checkpoint=orderDatabase.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get();if(Number(checkpoint?.busy||0)!==0)throw new Error('SQLite WAL检查点未完成，已停止恢复');}catch(error){orderApp.assistant.online.start();throw error;}try{orderApp.customerRisk.read();retainedRisk=orderDatabase.prepare('SELECT value FROM app_preferences WHERE key=?').get(CUSTOMER_RISK_KEY)?.value;}catch(error){if(error.code!=='CUSTOMER_RISK_UNAVAILABLE')throw error;}orderDatabase.close();orderDatabase=null;await unlink(`${databaseFile}-wal`).catch(()=>{});await unlink(`${databaseFile}-shm`).catch(()=>{});let replacement;
  try{replacement=await replaceDatabaseAtomically({databaseFile,sourceFile:backupFile,maxVersion:CURRENT_ORDER_SCHEMA_VERSION});orderDatabase=await openOrderDatabase({userDataPath:paths.base,skipMigrationBackup:true});if(retainedRisk!==undefined)orderDatabase.prepare('INSERT INTO app_preferences(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at').run(CUSTOMER_RISK_KEY,retainedRisk,new Date().toISOString());installOrderApp();recordOrderDataAudit(orderDatabase,'database_restored',{schemaVersion:replacement.schemaVersion});await finalizeDatabaseReplacement(replacement.rollbackFile);return {restored:true,orderCount:replacement.orderCount,itemCount:replacement.itemCount,schemaVersion:replacement.schemaVersion};}
  catch(error){if(orderDatabase){orderDatabase.close();orderDatabase=null;}if(replacement?.rollbackFile)await rollbackDatabaseReplacement({databaseFile,rollbackFile:replacement.rollbackFile});orderDatabase=await openOrderDatabase({userDataPath:paths.base,skipMigrationBackup:true});installOrderApp();throw error;}}
async function exportDiagnostics(){
  const destination=await saveDialog({title:'导出诊断报告',defaultPath:path.join(app.getPath('downloads'),`KDocs诊断-${Date.now()}.zip`),filters:[{name:'ZIP',extensions:['zip']}]});if(destination.canceled)return {canceled:true};
  const temp=await mkdtemp(path.join(app.getPath('temp'),'kdocs-diagnostic-')),bundle=path.join(temp,'KDocs诊断');
  await cp(paths.logs,path.join(bundle,'logs'),{recursive:true});await cp(paths.failed,path.join(bundle,'failed'),{recursive:true});await cp(paths.plans,path.join(bundle,'sync-plans'),{recursive:true});
  await writeFile(path.join(bundle,'说明.txt'),'本诊断不包含Google令牌、密码、Cookie或KDocs浏览器profile。\n');await writeDiagnosticZipManifest(paths,path.join(bundle,'included-files.txt'));
  return zipDiagnosticDirectory(bundle,destination.filePath);
}
async function createWindow(dashboardUrl=null){
  if(revealWindow())return window;
  window=new BrowserWindow({width:1280,height:820,minWidth:820,minHeight:640,title:DISPLAY_NAME,show:false,backgroundColor:'#f4f6f8',
    ...(process.platform==='darwin'?{titleBarStyle:'hidden',trafficLightPosition:{x:14,y:9}}:{}),
    webPreferences:{preload:path.join(directory,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true,webSecurity:true}});
  const layoutWindow=window;
  let previousDisplay='';
  const notifyDisplay=()=>{
    if(layoutWindow.isDestroyed())return;
    const profile=orderLayoutDisplay(layoutWindow),identity=JSON.stringify(profile);
    if(previousDisplay===identity)return;previousDisplay=identity;
    layoutWindow.webContents.send('order-layout:display-changed',profile);
  };
  layoutWindow.on('move',notifyDisplay);
  screen.on('display-metrics-changed',notifyDisplay);
  screen.on('display-removed',notifyDisplay);
  layoutWindow.once('closed',()=>{screen.removeListener('display-metrics-changed',notifyDisplay);screen.removeListener('display-removed',notifyDisplay);});
  const rendererFile=path.join(directory,'../renderer/index.html');lifecycle('window','BrowserWindow已创建',{rendererFile,bounds:window.getBounds()});
  window.once('ready-to-show',()=>{lifecycle('window','收到ready-to-show');revealWindow();});
  window.on('close',event=>{if(quitting)return;event.preventDefault();const target=window;suppressCloseActivation=true;clearTimeout(suppressCloseActivationTimer);suppressCloseActivationTimer=setTimeout(()=>{suppressCloseActivation=false;},500);setTimeout(()=>{if(quitting||window!==target||target.isDestroyed())return;target.hide();lifecycle('window','主窗口已隐藏至菜单栏',{visible:target.isVisible()});void target.webContents.executeJavaScript('window.flushAssistantWorkspaces?.()').catch(error=>lifecycle('window','窗口隐藏后的工作区保存暂未完成',{message:error.message}));},100);});
  window.on('show',()=>lifecycle('window','收到show事件',{visible:window?.isVisible()}));window.on('closed',()=>{lifecycle('window','主窗口已关闭');window=null;});
  window.webContents.setWindowOpenHandler(()=>({action:'deny'}));window.webContents.on('will-navigate',event=>event.preventDefault());
  window.webContents.on('did-start-navigation',(_event,_url,isInPlace,isMainFrame)=>{if(!isMainFrame||isInPlace)return;void clearExcelSelections();restoreSelections.clear();orderApp?.invalidatePreviews();});
  window.webContents.on('did-finish-load',()=>lifecycle('renderer','主页面加载完成',{url:window?.webContents.getURL()}));
  window.webContents.on('did-fail-load',(_event,errorCode,errorDescription,validatedURL,isMainFrame)=>{if(!isMainFrame)return;lifecycle('renderer','主页面加载失败',{errorCode,errorDescription,validatedURL});dialog.showErrorBox('聊单助手页面加载失败',`${errorCode}: ${errorDescription}\n${validatedURL}`);});
  window.webContents.on('preload-error',(_event,preloadPath,error)=>{lifecycle('preload','preload加载失败',{preloadPath,error:publicError(error)});dialog.showErrorBox('聊单助手启动失败',`preload加载失败：${publicError(error).message}`);});
  let rendererRecoveryTimer,rendererRecoveryAttempts=[];
  const recoverRenderer=details=>{
    if(quitting||!window||window.isDestroyed())return;
    const now=Date.now();rendererRecoveryAttempts=rendererRecoveryAttempts.filter(time=>now-time<60000);
    if(rendererRecoveryAttempts.length>=2){lifecycle('renderer','渲染进程连续退出，已暂停自动恢复',{...details,attempts:rendererRecoveryAttempts.length});dialog.showErrorBox('聊单助手界面连续异常退出','已连续两次自动恢复失败。请从菜单栏图标选择“退出”后重新打开，并导出诊断报告。');return;}
    rendererRecoveryAttempts.push(now);const attempt=rendererRecoveryAttempts.length;
    lifecycle('renderer','将在后台自动恢复界面',{...details,attempt});
    clearTimeout(rendererRecoveryTimer);rendererRecoveryTimer=setTimeout(()=>{if(quitting||!window||window.isDestroyed())return;window.loadURL(dashboardUrl||webServer?.url||rendererUrl.href).then(()=>revealWindow()).catch(error=>nativeFailure('聊单助手界面恢复失败',error));},1000);
  };
  window.webContents.on('render-process-gone',(_event,details)=>{lifecycle('renderer','渲染进程退出',details);recoverRenderer(details);});
  try{if(dashboardUrl)await window.loadURL(dashboardUrl);else await window.loadFile(rendererFile);lifecycle('window',dashboardUrl?'loadURL成功，执行显示兜底':'loadFile成功，执行显示兜底');revealWindow();return window;}
  catch(error){lifecycle('window','loadFile抛出异常',{error:publicError(error),rendererFile});nativeFailure('聊单助手页面加载失败',error);if(window&&!window.isDestroyed())window.destroy();throw error;}
}
function orderLayoutDisplay(target){
  const display=screen.getDisplayMatching(target.getBounds());
  return {id:String(display.id),label:display.label||`显示器 ${display.id}`,workArea:{width:display.workArea.width,height:display.workArea.height},scaleFactor:display.scaleFactor};
}
async function bootstrap(){
  let chatTranslationCache;const customerSuggestions=new Map(),adsPowerSessions=new AdsPowerScanSessions({
    scanner:new AdsPowerInboxScanner(),
    translate:messages=>{
      if(!assistantSettings)throw new Error('请先在“助手配置”保存翻译服务和 API 密钥');
      return translateChatMessages(assistantSettings,{messages});
    }
  });
  ipcMain.handle('order-layout:chrome',(event,enabled)=>{
    if(process.platform!=='darwin'||typeof enabled!=='boolean'||!window||window.isDestroyed()||event.sender!==window.webContents||event.senderFrame!==window.webContents.mainFrame)return false;
    window.setWindowButtonPosition(enabled?{x:22,y:21}:{x:14,y:9});return true;
  });
  ipcMain.handle('order-layout:toggle-maximize',event=>{
    if(!window||window.isDestroyed()||event.sender!==window.webContents||event.senderFrame!==window.webContents.mainFrame)return false;
    if(window.isMaximized())window.unmaximize();else window.maximize();return window.isMaximized();
  });
  ipcMain.handle('order-layout:window-bounds',event=>{
    if(!window||window.isDestroyed()||event.sender!==window.webContents||event.senderFrame!==window.webContents.mainFrame)return null;
    const {x,y}=window.getBounds();return {x,y};
  });
  ipcMain.handle('order-layout:move-window',(event,position)=>{
    if(!window||window.isDestroyed()||event.sender!==window.webContents||event.senderFrame!==window.webContents.mainFrame||!position||!Number.isFinite(position.x)||!Number.isFinite(position.y))return false;
    window.setPosition(Math.round(position.x),Math.round(position.y));return true;
  });
  ipcMain.handle('order-layout:display',event=>{
    if(!window||window.isDestroyed()||event.sender!==window.webContents||event.senderFrame!==window.webContents.mainFrame)return null;
    return orderLayoutDisplay(window);
  });
  const handleManualReplyTranslation=async request=>{
    if(!assistantSettings)return {ok:false,error:'无法访问翻译服务'};
    try{
      const {action,payload}=request||{};
      const chatCache=(translate)=>{
        const binding=manualChat?.bindings.get(payload?.token);if(!binding)throw new Error('请先关联并核对客户聊天');
        chatTranslationCache??=new ChatTranslationCache(path.join(paths.base,'orders','manual-chat'));
        return chatTranslationCache[translate?'translate':'lookup'](assistantSettings,{messages:payload.messages,scope:{accountId:binding.accountId,chatId:binding.chatId}});
      };
      const recognizeMessageImage=async()=>{
        if(typeof payload?.messageId!=='string'||!payload.messageId||payload.messageId.length>200)throw new Error('图片消息标识无效');
        const row=await manualChat?.media({token:payload.token,messageId:payload.messageId});
        const dataUrl=row?.metadata?.media?.find(item=>item.status==='cached'&&typeof item.dataUrl==='string')?.dataUrl;
        if(!dataUrl)throw new Error('图片尚未读取完成，请等图片显示后重试');
        return recognizeImageText(assistantSettings,{dataUrl});
      };
      const draftAssistantReply=async()=>{
        if(typeof payload?.token!=='string'||!payload.token)throw new Error('请先关联并核对客户聊天');
        if(!manualChat)throw new Error('请先关联并核对客户聊天');
        const bound=await manualChat.target(payload.token),page=await manualChat.recent({token:payload.token,limit:20});
        const messages=page.messages.filter(message=>typeof message?.id==='string'&&typeof message?.text==='string'&&['customer','merchant'].includes(message.direction)&&typeof message?.sentAt==='string'&&message.text.trim()).map(({id,direction,text,sentAt})=>({id,direction,text,sentAt}));
        if(!messages.length)throw new Error('当前会话没有可用于 AI 草稿的文字消息');
        // The renderer supplies only intent/reference; the bounded conversation comes from
        // this still-valid binding, so a different chat cannot be injected into the request.
        if(!bound.accountId||!bound.chatId)throw new Error('当前会话核对失效，请重新选择客户');
        return generateManualAssistantDraft(assistantSettings,{intent:payload.intent,referenceMessageId:payload.referenceMessageId,messages});
      };
      // FB replies remain a separate, copy-only workflow.  Its explicit AI action is
      // deliberately limited to the merchant text in payload and never reads any scan
      // result or WhatsApp conversation context.
      const operations={translate:()=>translateManualReply(assistantSettings,payload),'translate-draft':()=>backTranslateManualReply(assistantSettings,payload),'fb-assist-draft':()=>generateFacebookReplyDraft(assistantSettings,payload),'assist-draft':draftAssistantReply,'chat-translate':()=>chatCache(true),'chat-cache':()=>chatCache(false),'image-text':recognizeMessageImage,settings:()=>assistantSettings.get(),save:()=>assistantSettings.save(payload),key:()=>assistantSettings.changeKey(payload),usage:()=>assistantSettings.setUsageMode(payload)};
      if(!Object.hasOwn(operations,action))return {ok:false,error:'未知翻译操作'};
      return {ok:true,data:await operations[action]()};
    }catch(error){return {ok:false,error:publicError(error).message};}
  };
  ipcMain.handle('manual-reply-translation',async(event,request)=>{
    if(!window||window.isDestroyed()||event.sender!==window.webContents||event.senderFrame!==window.webContents.mainFrame)return {ok:false,error:'无法访问翻译服务'};
    return handleManualReplyTranslation(request);
  });
  // The local dashboard bridge reaches this same bounded handler only after its
  // loopback origin and per-instance token checks; it never receives raw IPC.
  operations.set('manual-reply-translation',async request=>{const result=await handleManualReplyTranslation(request);if(!result.ok)throw new Error(result.error||'翻译失败');return result.data;});
  handler('adspower:scan',()=>adsPowerSessions.scan());
  handler('adspower:translate',payload=>adsPowerSessions.translateRows(payload));
  handler('adspower:clear',payload=>adsPowerSessions.clear(payload?.token));
  ipcMain.handle('order-template:export',async(event,payload)=>{
    if(!window||window.isDestroyed()||event.sender!==window.webContents||event.senderFrame!==window.webContents.mainFrame)return {ok:false,error:'无法导出订单'};
    try{
      if(typeof payload?.content!=='string'||!payload.content.trim()||payload.content.length>500000||typeof payload.filename!=='string')throw new Error('订单内容无效');
      const filename=path.basename(payload.filename).replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').slice(0,120).replace(/\.txt$/i,'')+'.txt';
      const result=testCancelSave?{canceled:true}:testSaveDirectory?{canceled:false,filePath:path.join(path.resolve(testSaveDirectory.slice('--orders-test-save-directory='.length)),filename)}:await saveDialog({title:'导出订单 TXT',defaultPath:path.join(app.getPath('downloads'),filename),filters:[{name:'TXT 文本',extensions:['txt']}]});
      if(result.canceled||!result.filePath)return {ok:true,canceled:true};
      const destination=path.extname(result.filePath).toLowerCase()==='.txt'?result.filePath:result.filePath+'.txt';
      await writeFile(destination,'\uFEFF'+payload.content.replace(/\r?\n/g,'\r\n'),{encoding:'utf8',mode:0o600});return {ok:true,canceled:false,filename:path.basename(destination)};
    }catch(error){return {ok:false,error:publicError(error).message};}
  });
  const handleManualChat=async request=>{
    if(!whatsappBrowser||!paths)return {ok:false,error:'聊天服务尚未准备好'};
    try{
      manualChat??=new ManualChat({adapter:whatsappBrowser,directory:path.join(paths.base,'orders','manual-chat'),thumbnailEncoder:encodeChatThumbnail});
      const {action,payload={}}=request||{};
      const orderBinding=()=>{
        const orderId=typeof payload.orderId==='string'?payload.orderId:'';
        if(!orderId)throw new Error('请先选择订单');
        const detail=orders().detail({id:orderId});if(!detail||detail.lifecycleState!=='active')throw new Error('订单不存在或已移除');
        return {orderId,detail};
      };
      const verifyOrderPhone=(orderId,detail,chatId)=>{
        if(!String(detail.customer.phone||'').trim())return;
        const check=orders().assistant.phoneCheck(orderId,chatId);
        if(!check.matches)throw new Error(check.status==='unverified'?'订单电话缺少可核实的国家区号，请核对并更正为完整号码':'订单电话与目标 WhatsApp 号码不同，请先人工核对并修正订单资料');
      };
      const bindOrder=async()=>{
        const {orderId,detail}=orderBinding();
        verifyOrderPhone(orderId,detail,payload.chatId);
        const result=await manualChat.bind(payload);
        try{
          await orders().assistant.bind({orderId,accountId:result.accountId,chatId:result.chatId,candidateToken:payload.candidateToken,scopeStart:new Date(Date.now()-86400000).toISOString(),endMode:'latest',confirmed:true});
          await orders().assistant.read({orderId,limit:100,from:new Date(Date.now()-86400000).toISOString()});
        }catch(error){manualChat.bindings.delete(result.token);throw error;}
        return result;
      };
      const restoreOrder=async()=>{
        const {orderId,detail}=orderBinding(),saved=orders().assistant.row(orderId);
        if(!saved.account_id||!saved.chat_id||!saved.browser_binding)throw new Error('本单尚未关联已核对的聊天');
        verifyOrderPhone(orderId,detail,saved.chat_id);
        return manualChat.restore({accountId:saved.account_id,chatId:saved.chat_id,binding:JSON.parse(saved.browser_binding)});
      };
      const sendOrder=async()=>{
        if(payload.orderId){const {orderId,detail}=orderBinding(),saved=orders().assistant.row(orderId),bound=manualChat.bindings.get(payload.token);
          if(!bound||saved.account_id!==bound.accountId||saved.chat_id!==bound.chatId)throw new Error('发送目标不是当前订单已核对的聊天，请重新关联');
          verifyOrderPhone(orderId,detail,bound.chatId);}
        return manualChat.send(payload);
      };
      const historyOrder=async()=>{if(payload.orderId){const {orderId,detail}=orderBinding(),saved=orders().assistant.row(orderId),bound=manualChat.bindings.get(payload.token);if(!bound||saved.account_id!==bound.accountId||saved.chat_id!==bound.chatId)throw new Error('当前订单与聊天关联已变化，请重新核对');verifyOrderPhone(orderId,detail,bound.chatId);await orders().assistant.read({orderId,limit:100,from:new Date(Date.now()-86400000).toISOString()});}return manualChat.history(payload);};
      const extractCustomer=async()=>{const {orderId,detail}=orderBinding(),bound=await manualChat.target(payload.token);verifyOrderPhone(orderId,detail,bound.chatId);const rows=await cachedCustomerProfileMessages({history:manualChat.chatHistory,binding:bound,messageIds:payload.messageIds});const extracted=await assistantSettings.extract({messages:rows}),validated=validateExtraction(extracted,rows),labels={fullName:'客户姓名',phone:'联系电话',country:'国家/地区',province:'省/州',city:'城市',street:'街道',residence:'详细地址'},current={fullName:detail.customer.fullName||'',phone:detail.customer.phone||'',country:detail.customer.country||'',province:detail.customer.province||'',city:detail.customer.city||'',street:detail.customer.street||'',residence:detail.customer.residence||''},suggestions=Object.entries(validated.fields).filter(([field,claim])=>Object.hasOwn(labels,field)&&current[field]!==claim.value).map(([field,claim])=>({id:randomUUID(),field,label:labels[field],current:current[field]||'未填写',proposed:claim.value,evidence:claim.evidence,source:'ai'}));customerSuggestions.set(payload.token,{orderId,accountId:bound.accountId,chatId:bound.chatId,suggestions});return {suggestions,issues:validated.issues};};
      const applyCustomerSuggestion=async()=>{const bound=await manualChat.target(payload.token),stored=customerSuggestions.get(payload.token),suggestion=stored?.suggestions.find(item=>item.id===payload.suggestionId);if(!suggestion||stored.orderId!==payload.orderId||stored.accountId!==bound.accountId||stored.chatId!==bound.chatId)throw new Error('AI 建议已失效，请重新识别当前会话');const source=suggestion.evidence.map(item=>item.id).join('、').slice(0,220),detail=await orders().applyChatSuggestion({orderId:stored.orderId,field:suggestion.field,value:suggestion.proposed,reason:`AI聊天建议已人工确认；来源消息：${source}`});stored.suggestions=stored.suggestions.filter(item=>item.id!==suggestion.id);return {detail,appliedId:suggestion.id};};
      const inbox=async()=>{if(typeof whatsappBrowser.inbox!=='function')throw new Error('当前 WhatsApp 连接不支持统一会话列表');const hiddenChatIds=await manualChat.hiddenChats(manualChat.status().accountId);const page=await whatsappBrowser.inbox({...payload,hiddenChatIds,hiddenOnly:payload.hiddenOnly===true});return {...page,hiddenChatCount:hiddenChatIds.length};};
      const operations={status:()=>manualChat.status(),inbox,setInboxHidden:()=>manualChat.setInboxHidden(payload),openInbox:()=>manualChat.openInbox(payload),recent:()=>manualChat.recent(payload),markSeen:()=>manualChat.markSeen(payload),media:()=>manualChat.media(payload),connect:()=>manualChat.connect(),inspect:()=>manualChat.inspect(payload),bind:()=>payload.orderId?bindOrder():manualChat.bind(payload),restore:restoreOrder,history:historyOrder,send:sendOrder,extractCustomer,applyCustomerSuggestion};
      if(!Object.hasOwn(operations,action))return {ok:false,error:'未知聊天操作'};
      return {ok:true,data:await operations[action]()};
    }catch(error){const safe=publicError(error);return {ok:false,error:request?.action==='media'?{message:safe.message,code:safe.code,retryable:error?.retryable!==false}:safe.message};}
  };
  ipcMain.handle('manual-chat',async(event,request)=>{
    if(!window||window.isDestroyed()||event.sender!==window.webContents||event.senderFrame!==window.webContents.mainFrame)return {ok:false,error:'聊天服务尚未准备好'};
    return handleManualChat(request);
  });
  operations.set('manual-chat',handleManualChat);
  let manualImages;
  ipcMain.handle('manual-images',async(event,payload)=>{
    if(!window||window.isDestroyed()||event.sender!==window.webContents||event.senderFrame!==window.webContents.mainFrame||!paths)return {ok:false,error:'无法访问图片库'};
    try{
      manualImages??=new ManualProductImages(path.join(paths.base,'orders','product-media'),{profiles:()=>orderApp?.productProfiles()||[],encode:data=>{const image=nativeImage.createFromDataURL(data);if(image.isEmpty())throw new Error('图片无效');return image.resize({width:Math.min(1600,image.getSize().width)}).toJPEG(82);}});
      const action=payload?.action;
      const data=action==='list'?await manualImages.list(payload.query):action==='add'?await manualImages.add(payload.image):action==='remove'?await manualImages.remove(payload.id):null;
      return {ok:true,data};
    }catch(error){return {ok:false,error:error.message};}
  });
  lifecycle('startup','正在准备应用目录');
  paths=await ensureDirectories(app.getPath('userData'));
  const quickReplies=new QuickReplies(paths.base);
  handler('quick-replies:list',()=>quickReplies.list());
  handler('quick-replies:save',payload=>quickReplies.save(payload));
  handler('quick-replies:remove',payload=>quickReplies.remove(payload));
  const addressConfiguration=await loadAddressVerificationConfiguration(paths.base);addressVerifier=testAddressDeliverable?new AddressDeliveryVerifier({apiKey:'test-only',range:{cities:['Example City','Dubai']},fetchImpl:async()=>({ok:true,json:async()=>({status:'OK',results:[{formatted_address:'Fictional normalized address',geometry:{location:{lat:25.2,lng:55.3},location_type:'ROOFTOP'},address_components:[{long_name:'Example City',short_name:'Example City',types:['locality']}]}]})})}):new AddressDeliveryVerifier(addressConfiguration);
  startupLogFile=path.join(paths.logs,`startup-${new Date().toISOString().slice(0,10)}.jsonl`);lifecycle('startup','启动日志已启用',{packaged:app.isPackaged,version:app.getVersion(),platform:process.platform,arch:process.arch,osVersion:os.release(),osEdition:os.version(),userData:app.getPath('userData')});
  assistantConnectors=testMode?{}:await loadAssistantConnectors(paths.base);
  const settingsFixtureArg=testMode&&testUserData&&process.argv.find(value=>value.startsWith('--orders-test-settings='));
  const settingsFixture=settingsFixtureArg?JSON.parse(await readFile(settingsFixtureArg.slice('--orders-test-settings='.length),'utf8')):null;
  const fixtureUsesMatchingIsolatedData=Boolean(settingsFixture&&isolatedUserData&&path.resolve(isolatedUserData.slice('--isolated-user-data='.length))===path.resolve(testUserData.slice('--orders-test-user-data='.length)));
  // Only a fixture with exactly matching isolated test data may bypass a macOS
  // Keychain prompt. Normal starts and non-isolated tests retain secure storage.
  const fixtureSecretStorage=fixtureUsesMatchingIsolatedData?{isEncryptionAvailable:()=>true,encryptString:value=>Buffer.from(value,'utf8'),decryptString:value=>Buffer.from(value).toString('utf8')}:null;
  // All connectors share one native request. A pending OS authorization cannot
  // be cancelled by a JS timeout, so never create a second independent queue.
  secureStorage=fixtureSecretStorage?(settingsFixture.nativeWait?asyncSecretStorage({isAsyncEncryptionAvailable:()=>new Promise(()=>{})},{timeoutMs:100}):fixtureSecretStorage):asyncSecretStorage(safeStorage);
  const settingsDataArg=testMode&&testUserData&&process.argv.find(value=>value.startsWith('--orders-test-settings-data='));
  assistantSettings=new AssistantSettings({userDataPath:settingsDataArg?path.resolve(settingsDataArg.slice('--orders-test-settings-data='.length)):paths.base,verificationOnly:Boolean(settingsDataArg),safeStorage:secureStorage,onChanged:updateSettingsConnector,promptKey:settingsFixture?async()=>settingsFixture.key??null:promptForApiKey,...(settingsFixture?{simulation:true,fetchImpl:async(_url,options)=>{if(settingsFixture.delayMs)await new Promise(resolve=>setTimeout(resolve,Math.min(settingsFixture.delayMs,3000)));const request=JSON.parse(options.body),input=JSON.parse(request.messages[1].content);const result=input.language==='zh'?{translations:input.messages.map(m=>({id:m.id,text:(settingsFixture.translationPrefix||'模拟中文：')+m.text}))}:input.english?{text:input.english,chinese:settingsFixture.backTranslationChinese||'模拟英文回译中文'}:input.intent&&!input.mode?{text:settingsFixture.translationText||'Thank you for your support.',chinese:settingsFixture.translationChinese||'感谢你的支持。'}:input.mode?{text:settingsFixture.reply||'Fictional AI draft. Please confirm the address.',chinese:'模拟中文对照'}:{fields:{fullName:{value:'Avery Example',messageIds:['probe-customer-1']}},items:[],quotes:[]};return {ok:true,status:200,text:async()=>JSON.stringify({choices:[{finish_reason:'stop',message:{content:JSON.stringify(result)}}]})};}}:{})});
  shopPlusConnection=new ShopPlusConnection({userDataPath:paths.base,safeStorage:secureStorage,promptCredential:promptForApiKey});
  shopPlusProductCatalog=new ShopPlusProductCatalog({directory:path.join(paths.base,'orders','shopplus-product-pilot'),thumbnailEncoder:async({bytes})=>{const source=nativeImage.createFromBuffer(bytes);if(source.isEmpty())throw new Error('图片格式无法生成缩略图');const size=source.getSize(),scale=Math.min(1,1600/Math.max(size.width,size.height)),resized=scale<1?source.resize({width:Math.max(1,Math.round(size.width*scale)),height:Math.max(1,Math.round(size.height*scale)),quality:'good'}):source;let output=resized.toJPEG(82);if(output.length>=3*1024*1024)output=resized.resize({width:Math.max(1,Math.round(resized.getSize().width*.7)),height:Math.max(1,Math.round(resized.getSize().height*.7)),quality:'good'}).toJPEG(72);return {bytes:output};}});
  // Never probe macOS Keychain merely because the app launches. Access is
  // deferred to an explicit AI/settings action, so a normal workbench launch
  // cannot repeatedly surface a system password dialog. Manual AI operations
  // load the same encrypted settings on demand; automatic sending stays off.
  const whatsappScopeArg=testMode&&testUserData&&process.argv.find(value=>value.startsWith('--orders-test-whatsapp-scope='));
  const whatsappScope=whatsappScopeArg?JSON.parse(await readFile(whatsappScopeArg.slice('--orders-test-whatsapp-scope='.length),'utf8')):null;
  const liveFixtureArg=testMode&&testUserData&&process.argv.find(v=>v.startsWith('--orders-test-live-fixture='));
  whatsappBrowser=(!testMode||process.argv.includes('--orders-test-wwebjs'))?new WhatsAppWebClient({userDataPath:paths.base,restriction:whatsappScope,...(liveFixtureArg?{clientFactory:async()=>{const {fictionalLiveClient}=await import('./orders/assistant-live-fixture.mjs');return fictionalLiveClient(liveFixtureArg.slice('--orders-test-live-fixture='.length));},reconnectDelays:[100,200,400]}:{})}):new WhatsAppBrowser({userDataPath:paths.base,...(whatsappScope?{restriction:whatsappScope,launch:async options=>{const {chromium}=await import('playwright-core');return chromium.launchPersistentContext(whatsappScope.profile,options);}}:{})});
  // Keep verified direct chats even when no order is linked or the workbench is hidden.
  manualChat=new ManualChat({adapter:whatsappBrowser,directory:path.join(paths.base,'orders','manual-chat'),thumbnailEncoder:encodeChatThumbnail});
  let lastWhatsAppStatus;whatsappBrowser.subscribe?.(e=>{if(e.kind==='orphaned-browser-reclaimed')lifecycle('WhatsApp自动连接','已清理上次异常退出遗留的 WhatsApp 浏览器进程，正在恢复连接',{count:e.count});if(e.kind==='state'&&e.state.status!==lastWhatsAppStatus){lastWhatsAppStatus=e.state.status;lifecycle('WhatsApp自动连接',e.state.message,{status:e.state.status,provider:e.state.provider,hasQR:Boolean(e.state.qr),failureCode:e.state.lastError?.code||null,failureMessage:e.state.lastError?.message||null});}});
  void whatsappBrowser.checkDependency?.().catch(()=>{});
  if(!assistantConnectors.chatAdapter)assistantConnectors.chatAdapter=whatsappBrowser;
  const assistantFixture=testMode&&testUserData&&process.argv.find(value=>value.startsWith('--orders-test-assistant='));if(assistantFixture)assistantConnectors=fictionalAssistantConnectors(JSON.parse(await readFile(assistantFixture.slice('--orders-test-assistant='.length),'utf8')));
  if(settingsDataArg){assistantConnectors.extractor=null;updateSettingsConnector();}
  try{orderDatabase=await openOrderDatabase({userDataPath:paths.base});installOrderApp();if(!testMode)await ensureDailyOrderBackup().catch(error=>lifecycle('orders-backup','每日备份暂未完成',{message:error.message}));lifecycle('orders','订单数据库已安全初始化');}
  catch(error){orderDatabaseError=publicError(error);lifecycle('orders','订单数据库初始化失败',{code:orderDatabaseError.code,stage:orderDatabaseError.stage});}
  const packagedStartupArg=testMode&&isolatedUserData&&process.argv.find(value=>value.startsWith('--verify-packaged-startup='));
  if(packagedStartupArg){const reportFile=path.resolve(packagedStartupArg.slice('--verify-packaged-startup='.length)),index=await readFile(path.resolve(app.getAppPath(),'renderer/index.html'),'utf8'),script=await readFile(path.resolve(app.getAppPath(),'renderer/app.js'),'utf8'),report={ok:Boolean(orderDatabase&&!orderDatabaseError&&index.includes('app.js')&&script.includes('liaodan-assistant-next-ui')),packaged:app.isPackaged,version:app.getVersion(),schemaVersion:orderDatabase?CURRENT_ORDER_SCHEMA_VERSION:null,platform:process.platform,arch:process.arch};await writeFile(reportFile,JSON.stringify(report,null,2),{encoding:'utf8',mode:0o600});await orderApp?.assistant.online.stop();orderDatabase?.close();orderDatabase=null;console.log(JSON.stringify(report));app.exit(report.ok?0:1);return;}
  lifecycle('startup','正在检查聊单助手独立登录资料');
  lifecycle('startup','正在准备应用服务');
  const network=await configureGoogleNetwork(session.defaultSession);lifecycle('network',network.proxy?'已启用macOS系统代理':'使用直接网络连接',{mode:network.mode,proxyConfigured:Boolean(network.proxy)});
  const oauth=new DesktopOAuth({paths,safeStorage:secureStorage,shell,proxy:network.proxy,log:lifecycle,onStatus:value=>{lifecycle('Google OAuth',value.message,{event:value.event,...value.metrics});if(window&&!window.isDestroyed())window.webContents.send('app:oauth-status',value);webServer?.emit('oauth',value);}}),bundledOauth=app.isPackaged?path.join(process.resourcesPath,'google-oauth.json'):path.resolve(app.getAppPath(),'resources/google-oauth.json');
  const oauthSetup=await oauth.ensureBundledConfiguration(bundledOauth);lifecycle('startup',oauthSetup.copied?'已从App Resources初始化OAuth配置':'已保留现有OAuth配置',{copied:oauthSetup.copied});const sheets=new SheetsClient(oauth);
  const restoreArg=process.argv.find(value=>value.startsWith('--restore-google-backup='));
  if(restoreArg){const backupFile=restoreArg.slice('--restore-google-backup='.length),backup=JSON.parse(await readFile(backupFile,'utf8'));
    if(backup.spreadsheetId!==TARGET_SPREADSHEET_ID||backup.title!==TARGET_TITLE)throw new Error('恢复备份与固定目标表格不一致');
    const metadata=await sheets.metadata(TARGET_SPREADSHEET_ID),inventorySheet=metadata.sheets.find(value=>value.properties.title==='库存情况'),mappingSheet=metadata.sheets.find(value=>value.properties.title==='商品映射');
    if(!inventorySheet||!mappingSheet)throw new Error('恢复目标工作表不存在');
    const ranges=await sheets.batchGet(TARGET_SPREADSHEET_ID,["'库存情况'!A:ZZ","'商品映射'!A:E"]),currentInventory=ranges[0]?.values||[],currentMapping=ranges[1]?.values||[];
    const cell=value=>value===''?{}:{userEnteredValue:{stringValue:String(value)}},matrix=(sheetId,values,rowCount,columnCount)=>({updateCells:{start:{sheetId,rowIndex:0,columnIndex:0},rows:Array.from({length:rowCount},(_,r)=>({values:Array.from({length:columnCount},(_,c)=>cell(values[r]?.[c]||''))})),fields:'userEnteredValue'}});
    const inventoryId=inventorySheet.properties.sheetId,mappingId=mappingSheet.properties.sheetId,currentColumns=inventorySheet.properties.gridProperties.columnCount||backup.inventory[0].length,difference=currentColumns-backup.inventory[0].length,requests=[];
    if(difference>0)requests.push({deleteDimension:{range:{sheetId:inventoryId,dimension:'COLUMNS',startIndex:6,endIndex:6+difference}}});
    requests.push(matrix(inventoryId,backup.inventory,Math.max(currentInventory.length,backup.inventory.length),backup.inventory[0].length),matrix(mappingId,backup.mapping,Math.max(currentMapping.length,backup.mapping.length),5));
    await sheets.batchUpdate(TARGET_SPREADSHEET_ID,requests);const verify=await sheets.batchGet(TARGET_SPREADSHEET_ID,[`'库存情况'!A1:J${backup.inventory.length}`,`'商品映射'!A1:E${backup.mapping.length}`]);
    const normalize=values=>values.map(row=>Array.from({length:Math.max(...values.map(item=>item.length))},(_,i)=>String(row[i]||''))).map(row=>{while(row.at(-1)==='')row.pop();return row;});
    if(JSON.stringify(normalize(verify[0]?.values||[]))!==JSON.stringify(normalize(backup.inventory))||JSON.stringify(normalize(verify[1]?.values||[]))!==JSON.stringify(normalize(backup.mapping)))throw new Error('Google备份恢复回读不一致');
    console.log(JSON.stringify({restored:true,backup:backupFile,inventoryRows:backup.inventory.length-1,mappingRows:backup.mapping.length-1}));app.quit();return;}
  if(process.argv.includes('--test-google-read')){const started=Date.now(),metadata=await sheets.metadata(TARGET_SPREADSHEET_ID);console.log(JSON.stringify({passed:metadata.properties?.title===TARGET_TITLE,
    elapsedMs:Date.now()-started,network:{mode:network.mode,proxy:network.proxy},title:metadata.properties?.title,sheets:metadata.sheets.map(value=>value.properties.title)}));app.quit();return;}
  orchestrator=new Orchestrator({paths,oauth,sheets,notify:value=>{window?.webContents.send('app:progress',value);webServer?.emit('progress',value);}});
  if(process.argv.includes('--sync-latest-source')){const source=await orchestrator.latestSource();if(!source)throw new Error('没有可用的KDocs来源快照');const pending=await orchestrator.preparePending(source);
    if(pending.plan.requiresInput||pending.mappingState.firstRun)throw new Error('最新来源仍需商品映射确认，已停止写入');const result=await orchestrator.executePending();console.log(JSON.stringify({completed:true,sourceCapturedAt:source.capturedAt,action:result.action,result:result.result}));app.quit();return;}
  for(const [method,operation] of Object.entries({'usage-mode':p=>assistantSettings.setUsageMode(p),get:()=>assistantSettings.get(),recheck:()=>assistantSettings.recheck(),save:p=>assistantSettings.save(p),'change-key':p=>assistantSettings.changeKey(p),'remove-key':p=>assistantSettings.removeKey(p),test:p=>assistantSettings.test(p)}))handler('assistant-settings:'+method,operation);
  handler('app:open-external-link',payload=>openExternalWebLink(payload?.url,url=>shell.openExternal(url)));
  const testArg=name=>testMode?process.argv.find(v=>v.startsWith(name+'='))?.slice(name.length+1):null;
  const updateState=testArg('--orders-test-update-state')||path.join(paths.base,'software-update');
  softwareUpdater=new SoftwareUpdate({version:app.getVersion(),schemaVersion:CURRENT_ORDER_SCHEMA_VERSION,appPath:path.resolve(app.getAppPath(),'../../..'),channelRoot:testArg('--orders-test-update-channel')||path.join(app.getPath('home'),'聊单更新'),stateRoot:updateState,publicKeyFile:path.join(app.getAppPath(),'assets/update-public.pem'),quit:()=>app.quit(),canInstall:()=>!activeOperations&&!orderSyncRunning&&!orchestrator.running,testMode,healthTimeout:testMode?Number(testArg('--orders-test-update-timeout')||30):75,launchArgs:testMode?process.argv.slice(1).filter(v=>v.startsWith('--orders-test-')&&!v.startsWith('--software-update-')):[]});
  handler('app:update-status',()=>softwareUpdater.status());
  handler('app:update-check',()=>softwareUpdater.check());
  handler('app:update-install',payload=>softwareUpdater.install(payload?.id));
  handler('app:update-ready',async()=>{
    if(!orderDatabase||orderDatabaseError)throw new Error('订单资料连接未就绪');
    if(Object.values(orderDatabase.prepare('PRAGMA quick_check').get())[0]!=='ok')throw new Error('订单资料完整性检查未通过');
    await orchestrator.localStore.read();
    const receipt=process.argv.find(v=>v.startsWith('--software-update-health='))?.slice('--software-update-health='.length),token=process.argv.find(v=>v.startsWith('--software-update-token='))?.slice('--software-update-token='.length);
    if(receipt&&token&&/^[a-f0-9-]{36}$/.test(token)&&path.resolve(receipt)===path.join(updateState,'health-'+token)&&!(testMode&&process.argv.includes('--orders-test-update-no-health'))){await writeFile(receipt,token,{mode:0o600});}
    return {ready:true};
  });
  handler('app:status',()=>orchestrator.status());handler('kdocs:open-external',async()=>{await shell.openExternal(SOURCE_URL);return {opened:true};});handler('shopplus:open-product',async payload=>{const productId=String(payload?.remoteProductId||'').trim();if(!/^[A-Za-z0-9_-]{1,80}$/.test(productId))throw new Error('ShopPlus 商品 ID 无效，无法打开商品后台');const url=`https://portal.shoplus.net/admin/products/${encodeURIComponent(productId)}`;await shell.openExternal(url);return {opened:true,url};});handler('kdocs:login',()=>orchestrator.login());handler('kdocs:login-status',()=>orchestrator.kdocsLoginStatus());
  const refreshOrderInventory=async()=>{const view=await orchestrator.localInventory();orderApp?.syncInventoryProducts(view?.current?.products||[]);return view;};
  handler('google:connect',()=>orchestrator.connectGoogle());handler('google:open',async()=>{await shell.openExternal(TARGET_SPREADSHEET_URL);return {opened:true,url:TARGET_SPREADSHEET_URL};});handler('sync:start',async()=>{const result=await orchestrator.sync();await refreshOrderInventory();return result;});handler('source:sync-local',async()=>{const result=await orchestrator.syncSourceLocal();await refreshOrderInventory();return result;});handler('sync:mapping',async p=>{const result=await orchestrator.submitMapping(p?.answers,p||{});await refreshOrderInventory();return result;});
  handler('mapping:workspace',async p=>{if(p?.localOnly!==true)await sourceRenameService.reconcile();return readMappingWorkspace({orchestrator,store:orchestrator.localStore,catalog:shopPlusProductCatalog,renameService:sourceRenameService,localOnly:p?.localOnly===true});});
  handler('mapping:status',async p=>{const relations=await sourceRenameService.reconcile(),value=await orchestrator.mappingStatus(p||{});if(value.mapping)value.mapping.retired=(await orchestrator.localStore.read()).sourceRelationHistory?.filter(r=>!r.reappearedAt).map(r=>({...r,inactive:true}))||[];return {...value,relationUpdates:{automatic:relations.receipts.length,warnings:relations.warnings}};});handler('inventory:local',refreshOrderInventory);
  handler('app:recent',()=>orchestrator.recent());handler('app:diagnostics',exportDiagnostics);handler('app:renderer-error',value=>{lifecycle('renderer-js','渲染页面JavaScript异常',{message:String(value?.message||'未知错误').slice(0,800),source:String(value?.source||'').slice(0,500),line:Number(value?.line)||0});return true;});
  const orders=()=>{if(!orderApp)throw Object.assign(new Error(orderDatabaseError?.message||'订单数据库不可用'),{code:'ORDER_DATABASE_UNAVAILABLE',stage:'订单数据库'});return orderApp;};
  for(const [method,operation] of Object.entries({linkAssistantOnlineMessages:p=>orders().assistant.online.linkPending(p),assistantOnlineSync:p=>orders().assistant.online.state(p),setAssistantOnlineSync:p=>orders().assistant.online.configure(p),refreshAssistantChat:p=>orders().assistant.history.refresh(p),assistantHistory:p=>orders().assistant.history.state(p),syncAssistantHistory:p=>orders().assistant.history.sync(p),cancelAssistantHistory:p=>orders().assistant.history.cancel(p),importAssistantHistory:p=>orders().assistant.history.import(p),applyAssistantHistory:p=>orders().assistant.history.apply(p),assistantPolicy:()=>orders().assistant.policy.state(),saveAssistantPolicy:p=>orders().assistant.policy.save(p),assistantWorkflow:p=>orders().assistant.policy.workflow(p.orderId),saveAssistantStage:p=>orders().assistant.policy.records.save(p),assistantReminders:()=>orders().assistant.policy.records.reminders(),assistantWorkspace:p=>orders().assistant.workspace.state(p),saveAssistantWorkspace:p=>orders().assistant.workspace.save(p),assistantMessages:p=>orders().assistant.workspace.messages(p),assistantActivity:p=>orders().assistant.workspace.activity(p),assistantTranslations:p=>orders().assistant.ai.translations(p),generateAssistantReply:p=>orders().assistant.ai.generate(p)}))handler('orders:'+method,operation);
  handler('orders:copyAssistantReply',async payload=>{
    const text=orders().assistant.workspace.replyForCopy(payload);try{clipboard.writeText(text);}catch{throw Object.assign(new Error('复制失败，英文草稿已保留，请重试或手动复制。'),{stage:'回复草稿',code:'ASSISTANT_CLIPBOARD_FAILED'});}
    if(process.env.NODE_ENV==='test')return {copied:true,opened:false,message:'英文草稿已复制（测试环境未打开外部聊天）。'};
    try{if(whatsappBrowser.live){const chatId=orders().assistant.row(payload.orderId).chat_id;if(!/^wa-phone:[1-9]\d{6,14}$/.test(chatId||''))throw new Error('本单未关联可核对的 WhatsApp 电话，请手动切换聊天。');await shell.openExternal('https://web.whatsapp.com/send?phone='+chatId.slice('wa-phone:'.length));}else await whatsappBrowser.open();return {copied:true,opened:true,message:'英文草稿已复制。请核对 WhatsApp 聊天后手动粘贴、发送。'};}
    catch(error){return {copied:true,opened:false,message:`英文草稿已复制；${error.code?.startsWith('WHATSAPP')?error.message:'WhatsApp 暂时无法打开，请手动切换到对应聊天。'}`};}
  });
  for(const [method,operation] of Object.entries({assistantConnection:()=>whatsappBrowser.status(),retryAssistantMedia:p=>orders().assistant.online.retryMedia(p),openWhatsApp:()=>whatsappBrowser.open(),inspectWhatsApp:p=>whatsappBrowser.inspect(p),draftCatalog:async()=>{const catalog=await orders().costCatalogLoader(paths.base);return catalog.list?.()||[];},createDraft:p=>orders().drafts.create(p),matchDraftCosts:p=>orders().drafts.matchCosts(p),saveDraft:p=>orders().drafts.save(p),assistantStatus:p=>orders().assistant.status(p),bindChat:p=>orders().assistant.bind(p),readChat:p=>orders().assistant.read(p),extractChat:p=>orders().assistant.extract(p),undoAssistant:p=>orders().assistant.undo(p),resolveAssistant:p=>orders().assistant.resolve(p)}))handler('orders:'+method,operation);
  handler('orders:select-excel',async()=>{const result=testExcel?{canceled:false,filePaths:[path.resolve(testExcel.slice('--orders-test-excel='.length))]}:await openDialog({title:'选择ShopPlus订单文件',properties:['openFile'],filters:[{name:'ShopPlus订单文件',extensions:SHOPPLUS_FILE_FILTER_EXTENSIONS}]});if(result.canceled||!result.filePaths[0])return {canceled:true};const filePath=result.filePaths[0],filename=path.basename(filePath);shopPlusExtension(filePath);await clearExcelSelections();orders().invalidatePreviews();const token=randomUUID();excelSelections.set(token,{filePath,filename,temporary:false});return {canceled:false,token,filename};});
  handler('orders:upload-excel',async payload=>{const filename=typeof payload?.filename==='string'?path.basename(payload.filename):'',content=payload?.content,extension=validateShopPlusUpload(filename,content);await clearExcelSelections();orders().invalidatePreviews();const token=randomUUID(),filePath=path.join(paths.state,`.shopplus-${token}${extension}`);await writeFile(filePath,content,{mode:0o600,flag:'wx'});excelSelections.set(token,{filePath,filename,temporary:true});return {canceled:false,token,filename};});
  handler('orders:preview-import',async payload=>{const token=typeof payload?.token==='string'?payload.token:'';const selection=excelSelections.get(token);if(!selection)throw Object.assign(new Error('文件选择已失效，请重新选择'),{code:'SHOPPLUS_SELECTION_EXPIRED',stage:'订单导入'});excelSelections.delete(token);try{const preview=await orders().previewFile(selection.filePath,{originalFilename:selection.filename});if(selection.temporary)uploadedPreviewFiles.set(preview.token,selection.filePath);return preview;}catch(error){if(selection.temporary)await unlink(selection.filePath).catch(unlinkError=>{if(unlinkError.code!=='ENOENT')throw unlinkError;});throw error;}});
  handler('orders:review-import',payload=>orders().review(payload));handler('orders:commit-import',async payload=>{const result=await orders().commit(payload),filePath=uploadedPreviewFiles.get(payload?.token);uploadedPreviewFiles.delete(payload?.token);if(filePath)await unlink(filePath).catch(error=>{if(error.code!=='ENOENT')throw error;});return result;});handler('orders:summary',()=>orders().summary());handler('orders:list',payload=>orders().list(payload));handler('orders:detail',payload=>orders().detail(payload));
  const shopPlusStatus=async()=>({...await shopPlusConnection.status(),sync:orders().shopPlusSyncStatus(),schedule:orders().orderSyncSchedule()});
  handler('orders:shopplus-status',shopPlusStatus);
  handler('orders:configure-shopplus',async()=>{const configured=await shopPlusConnection.configure();if(configured.canceled)return {...configured,state:{...configured.state,sync:orders().shopPlusSyncStatus()}};const state=await shopPlusConnection.verify();return {canceled:false,state:{...state,sync:orders().shopPlusSyncStatus()}};});
  handler('orders:sync-shopplus',async()=>({...await syncShopPlusOrders(),status:await shopPlusStatus()}));
  handler('orders:order-sync-schedule',()=>orders().orderSyncSchedule());
  handler('orders:configure-order-sync-schedule',payload=>{const schedule=orders().configureOrderSyncSchedule(payload);scheduleShopPlusOrderSync();return schedule;});
  handler('orders:shopplus-sync-attention',()=>orders().shopPlusSyncAttention());
  handler('orders:acknowledge-shopplus-sync-attention',payload=>orders().acknowledgeShopPlusSyncAttention(payload));
  const productSyncWorkflow=new ProductSyncWorkflow(paths),priceTaskVerification=new PriceTaskVerification({store:orchestrator.localStore,catalog:shopPlusProductCatalog,readProduct:id=>shopPlusConnection.productDetail(id)});
  const inventoryBatch=new InventoryBatchEdit({store:orchestrator.localStore,catalog:shopPlusProductCatalog,connection:shopPlusConnection});
  const localProducts=new LocalProducts({directory:path.join(paths.base,'orders','local-products'),sourceRows:async()=>((await orchestrator.localStore.read()).latestCollection?.products||[]),encodeImage:(bytes,max)=>encodeLocalProductImage(nativeImage,bytes,max)});
  const unifiedInventory=new UnifiedInventory({batch:inventoryBatch,catalog:shopPlusProductCatalog,localProducts,localMediaUrl:(id,file)=>webServer?`${webServer.origin}/local-product-media/${id}/${file}?token=${webServer.token}`:null});
  inventoryBatch.localProducts=localProducts;
  const websiteBridge=new WebsiteProductBridge({unified:unifiedInventory,localProducts,catalog:shopPlusProductCatalog,connection:shopPlusConnection});
  handler('local-products:request',async payload=>{
    const action=payload?.action;
    const bridgeActions={'master-save':'masterSave','master-read':'masterRead','master-sync':'masterSync','website-unlink':'unlink','website-read':'read','website-info':'info','website-link':'link','website-plan':'plan','website-import':'execute','website-recover':'recover','website-edit':'edit','website-action':'action'};
    if(Object.hasOwn(bridgeActions,action))return websiteBridge[bridgeActions[action]](payload);
    if(action==='inventory-view')return unifiedInventory.view();
    if(action==='poster-template')return readPosterTemplate(path.join(app.getAppPath(),'assets','product-poster-footer.jpg'));
    if(action==='poster-plan')return posterCandidates(await unifiedInventory.view());
    if(action==='poster-export'){
      const current=posterCandidates(await unifiedInventory.view());
      const images=decodePosterExport(payload,current);
      const stamp=new Date().toISOString().replace(/[:.]/gu,'-').slice(0,19)+'-'+randomUUID().slice(0,8);
      if(testMode&&testSaveDirectory){const folder=path.resolve(testSaveDirectory.slice('--orders-test-save-directory='.length));await mkdir(folder,{recursive:true});const files=[];for(let i=0;i<images.length;i++){const file=path.join(folder,`现货商品合集-${stamp}-${String(i+1).padStart(2,'0')}.jpg`);await writeFile(file,images[i],{flag:'wx'});files.push(file);}return {canceled:false,files};}
      if(images.length===1){const choice=await saveDialog({title:'保存商品合集图',defaultPath:path.join(app.getPath('downloads'),`现货商品合集-${stamp}.jpg`),filters:[{name:'JPEG 图片',extensions:['jpg']}]});if(choice.canceled||!choice.filePath)return {canceled:true};await writeFile(choice.filePath,images[0]);return {canceled:false,files:[choice.filePath]};}
      const choice=await openDialog({title:`选择保存 ${images.length} 张合集图的文件夹`,properties:['openDirectory','createDirectory']});if(choice.canceled||!choice.filePaths?.[0])return {canceled:true};
      const files=[];for(let i=0;i<images.length;i++){const file=path.join(choice.filePaths[0],`现货商品合集-${stamp}-${String(i+1).padStart(2,'0')}.jpg`);await writeFile(file,images[i],{flag:'wx'});files.push(file);}return {canceled:false,files};
    }
    if(action==='inventory-detail')return unifiedInventory.detail(payload.key);
    if(action==='inventory-save')return unifiedInventory.save(payload);
    if(action==='inventory-select-media'){
      const selected=await openDialog({title:'添加商品图片和视频',properties:['openFile','multiSelections'],filters:[{name:'商品图片和视频',extensions:['jpg','jpeg','png','webp','gif','bmp','heic','heif','mp4','mov','m4v','webm']}]});
      if(selected.canceled||!selected.filePaths?.length)return {canceled:true};
      const target=await unifiedInventory.mediaTarget(payload);return localProducts.addMedia(target.id,selected.filePaths);
    }
    if(action==='view')return localProducts.view();
    if(action==='plan-folder'){
      const selected=await openDialog({title:'选择包含各商品子文件夹的总文件夹',properties:['openDirectory']});
      if(selected.canceled||!selected.filePaths[0])return {canceled:true};
      return localProducts.planFolder(selected.filePaths[0]);
    }
    if(action==='start-import')return localProducts.startImport({token:payload.token});
    if(action==='progress')return localProducts.progress({id:payload.id});
    if(action==='save'){const p=payload.product||{};if(p.salePriceAed!==null&&p.salePriceAed!==undefined&&String(p.salePriceAed).trim()!=='')checkLocalPrice(p.salePriceAed,p.costPriceAed,payload.priceApproval);return localProducts.save(p);}
    if(action==='export-missing')return localProducts.missingImagesTxt();
    if(action==='retry-media')return localProducts.retryMedia(payload.id);
    if(action==='select-media'){
      await localProducts.detail(payload.id);
      const selected=await openDialog({title:'添加商品图片和视频',properties:['openFile','multiSelections'],filters:[{name:'商品图片和视频',extensions:['jpg','jpeg','png','webp','gif','bmp','heic','heif','mp4','mov','m4v','webm']}]});
      if(selected.canceled)return {canceled:true};
      return localProducts.addMedia(payload.id,selected.filePaths);
    }
    if(action==='detail'){
      const product=await localProducts.detail(payload.id),mediaBase=webServer?`${webServer.origin}/local-product-media/${product.id}/`:null;
      const mediaUrl=file=>mediaBase?`${mediaBase}${file}?token=${webServer.token}`:null;
      return {...product,images:product.images.map(m=>({...m,url:mediaUrl(m.file)})),videos:product.videos.map(m=>({...m,url:mediaUrl(m.file)}))};
    }
    throw new Error('不支持的本机商品操作');
  });
  handler('local-products:dropped-media',async payload=>{
    const files=Array.isArray(payload?.paths)?payload.paths:[];if(!files.length||files.length>200||files.some(file=>typeof file!=='string'||!file||file.length>4096))throw new Error('没有收到可添加的图片或视频');
    const target=await unifiedInventory.mediaTarget(payload);return localProducts.addMedia(target.id,files);
  });
  const sourceChangesWithCurrent=async(catalog,websiteCheck=null,options={})=>{const batch=options.priceCompletions?null:await inventoryBatch.view();return orchestrator.sourceChanges(catalog,websiteCheck,{...(batch?{verifiedReads:batch.verifiedReads,priceCompletions:batch.priceCompletions}:{}),...options});};
  handler('inventory:batch-view',()=>inventoryBatch.view());
  handler('inventory:pending-new-refresh',()=>inventoryBatch.refreshPendingNew());
  handler('inventory:pending-new-export',()=>inventoryBatch.exportPendingNew());
  handler('inventory:batch-progress',payload=>inventoryBatch.progress(payload));
  handler('inventory:batch-refresh',async payload=>{const result=await inventoryBatch.refresh(payload);const catalog=await shopPlusProductCatalog.getView({includeImages:false});return {...result,catalog,sourceChanges:await sourceChangesWithCurrent(catalog,null,{verifiedReads:result.verifiedReads,priceCompletions:result.priceCompletions})};});
  handler('inventory:batch-execute',async payload=>{const result=await inventoryBatch.execute(payload);const catalog=await shopPlusProductCatalog.getView({includeImages:false});return {...result,catalog,sourceChanges:await sourceChangesWithCurrent(catalog,null,{verifiedReads:result.verifiedReads,priceCompletions:result.priceCompletions})};});
  const shopPlusProductStatus=createInventoryPageView({catalog:shopPlusProductCatalog,batch:inventoryBatch,store:orchestrator.localStore,sourceChanges:sourceChangesWithCurrent,workflow:productSyncWorkflow,connection:shopPlusConnection,pendingFile:orchestrator.pendingFile,unified:unifiedInventory});
  handler('source:changes',async()=>{const batch=await inventoryBatch.view();return sourceChangesWithCurrent(await shopPlusProductCatalog.getView(),null,{verifiedReads:batch.verifiedReads,priceCompletions:batch.priceCompletions});});
  handler('source:refresh-reminders',async()=>{await sourceChangesWithCurrent(await shopPlusProductCatalog.getView());return orchestrator.localStore.refreshReviewedReminders();});
  handler('source:review-task',async payload=>{if(payload?.operation==='close'){const document=await orchestrator.localStore.read(),task=document.sourceChanges?.tasks?.find(t=>t.id===payload.taskId&&!t.resolved);if(task?.kind==='price'){const result=await priceTaskVerification.confirm(payload);if(!result.closed)throw new Error(result.reason||'单品价格尚未核验通过，提醒保留');return result.changes;}}return orchestrator.localStore.reviewSourceTask(payload||{});});
  const sourceRenameService=new SourceRenameService({store:orchestrator.localStore,catalog:shopPlusProductCatalog,afterSaved:()=>{orchestrator.pending=null;}});
  orchestrator.reconcileSourceRelations=async()=>{const result=await sourceRenameService.reconcile();return result.changed;};
  handler('source:retired-mapping',payload=>orchestrator.localStore.changeRetiredSource(payload||{}));
  handler('source:rename-options',payload=>sourceRenameService.options(payload||{}));
  handler('source:confirm-rename',payload=>sourceRenameService.confirm(payload||{}));
  const sourceTaskReadback=new SourceTaskReadback({store:orchestrator.localStore,catalog:shopPlusProductCatalog,readProduct:id=>shopPlusConnection.productDetail(id)});
  handler('source:read-task-record',payload=>sourceTaskReadback.read(payload||{}));
  handler('source:read-price-task',payload=>priceTaskVerification.read(payload||{}));
  handler('source:confirm-price-task',payload=>priceTaskVerification.confirm(payload||{}));
  handler('source:decide-replacement',async payload=>{await orchestrator.localStore.decideReplacement(payload||{});return sourceChangesWithCurrent(await shopPlusProductCatalog.getView());});
  handler('orders:shopplus-product-catalog',shopPlusProductStatus);
  handler('orders:shopplus-product-local-media',payload=>shopPlusProductCatalog.getLocalMedia(payload||{}));
  handler('orders:chat-product-catalog',async payload=>{
    const token=typeof payload?.token==='string'?payload.token:'',bound=manualChat?.bindings.get(token);
    if(!bound||bound.identityVerified!==true)throw new Error('请先选择并完成当前客户会话身份核对，再调取商品资料');
    const {token:ignored,...request}=payload||{};
    return projectChatProductCatalog(await shopPlusProductCatalog.getView(),request);
  });
  handler('orders:sync-shopplus-products',payload=>productSyncWorkflow.run('website',async()=>{try{
    const listPage=request=>shopPlusConnection.listProductsPage(request);let catalog=payload?.scope==='published-in-stock'?await shopPlusProductCatalog.collectPublishedInStock({listPage}):await shopPlusProductCatalog.collect({target:payload?.target,listPage});
    // A full matching read also checks unlisted/zero-stock products; a filtered list cannot prove completion.
    catalog=await shopPlusProductCatalog.syncMappingCatalog({listPage});
    const sourceChanges=await sourceChangesWithCurrent(catalog,'verified',{applyReviewed:true});
    await shopPlusConnection.markProductVerified('已通过 ShopPlus 商品读取验证');return {catalog,sourceChanges,status:await shopPlusConnection.status(),collected:true};
  }catch(error){await shopPlusConnection.markProductFailed(`商品读取失败：${String(error?.message||error)}`).catch(()=>{});throw error;}}));
  handler('orders:sync-shopplus-mapping-catalog',async()=>{try{const catalog=await shopPlusProductCatalog.syncMappingCatalog({listPage:request=>shopPlusConnection.listProductsPage(request)});await shopPlusConnection.markProductVerified('已通过 ShopPlus 商品匹配目录读取验证');return {catalog,status:await shopPlusConnection.status(),synced:true};}catch(error){await shopPlusConnection.markProductFailed(`商品匹配目录读取失败：${String(error?.message||error)}`).catch(()=>{});throw error;}});
  handler('orders:refresh-shopplus-products',()=>productSyncWorkflow.run('details',async()=>{try{
    let catalog=await shopPlusProductCatalog.refresh({listPage:request=>shopPlusConnection.listProductsPage(request)});
    const confirmed=await orchestrator.confirmedSourceProducts(),local=await orchestrator.localInventory();
    const sourceProducts=confirmed.flatMap(row=>{const matches=(local.latestCollection?.products||[]).filter(item=>sameSourceIdentity(row,item));return !row.removed&&!row.identityUncertain&&matches.length===1?[{...matches[0],businessId:row.businessId}]:[];});
    if(sourceProducts.length)catalog=await shopPlusProductCatalog.integrateSourcePricing({sourceProducts,sourceUpdatedAt:local.latestCollection?.capturedAt});
    const sourceChanges=await sourceChangesWithCurrent(catalog);
    await shopPlusConnection.markProductVerified('已通过 ShopPlus 商品资料更新验证');return {catalog,sourceChanges,status:await shopPlusConnection.status(),refreshed:true};
  }catch(error){await shopPlusConnection.markProductFailed(`商品资料更新失败：${String(error?.message||error)}`).catch(()=>{});throw error;}}));
  handler('orders:sync-shopplus-product-media',async payload=>{try{const catalog=await shopPlusProductCatalog.collectMedia({listPage:request=>shopPlusConnection.listProductsPage(request),remoteProductIds:payload?.remoteProductIds,includeArchived:payload?.includeArchived===true});await shopPlusConnection.markProductVerified('已通过 ShopPlus 商品图片只读采集验证');return {catalog,status:await shopPlusConnection.status(),collected:true};}catch(error){await shopPlusConnection.markProductFailed(`商品图片读取失败：${String(error?.message||error)}`).catch(()=>{});throw error;}});
  handler('orders:import-shopplus-product-media',async payload=>{const remoteProductId=String(payload?.remoteProductId||'').trim();if(!remoteProductId)throw new Error('未选择需要导入图片的商品');const selected=await openDialog({title:'从电脑导入商品图片',properties:['openFile','multiSelections'],filters:[{name:'商品图片',extensions:['jpg','jpeg','png','webp','gif']}]});if(selected.canceled)return {catalog:await shopPlusProductCatalog.getView(),canceled:true};const images=[];for(const file of selected.filePaths.slice(0,20)){const original=await readFile(file),source=nativeImage.createFromPath(file);if(source.isEmpty())continue;const size=source.getSize(),large=original.length>3*1024*1024,limit=large?1600:2400,scale=Math.min(1,limit/Math.max(size.width,size.height)),resized=scale<1?source.resize({width:Math.max(1,Math.round(size.width*scale)),height:Math.max(1,Math.round(size.height*scale)),quality:'good'}):source;let bytes=resized.toJPEG(large?80:86);if(bytes.length>3*1024*1024)bytes=resized.resize({width:Math.max(1,Math.round(resized.getSize().width*.7)),height:Math.max(1,Math.round(resized.getSize().height*.7)),quality:'good'}).toJPEG(72);images.push({sourceName:path.basename(file),originalByteLength:original.length,thumbnail:large||bytes.length<original.length,data:bytes.toString('base64')});}const catalog=await shopPlusProductCatalog.importLocalMedia({remoteProductId,images});return {catalog,status:await shopPlusConnection.status(),imported:images.length};});
  handler('orders:integrate-shopplus-source-pricing',async()=>{const local=await orchestrator.localInventory(),catalog=await shopPlusProductCatalog.integrateSourcePricing({sourceProducts:local?.current?.products||[],sourceUpdatedAt:local?.current?.savedAt||local?.updatedAt||null});return {catalog,status:await shopPlusConnection.status(),sourcePricing:true};});
  handler('orders:reconcile-shopplus-source-data',async()=>{const local=await orchestrator.localInventory();if(!local?.current?.capturedAt||local.current.capturedAt!==local?.latestCollection?.capturedAt)throw new Error('最新来源资料尚未完成本机映射确认；请先保存对应关系后再核对网站变化');const catalog=await shopPlusProductCatalog.reconcileSourceAndWebsite({sourceProducts:local.current.products||[],sourceSnapshotProducts:local.latestCollection?.products||[],sourceUpdatedAt:local.current.savedAt||local.updatedAt||null,listPage:request=>shopPlusConnection.listProductsPage(request)});await shopPlusConnection.markProductVerified('已通过 ShopPlus 已映射商品资料核对验证');return {catalog,status:await shopPlusConnection.status(),reconciled:true};});
  handler('orders:apply-shopplus-source-reconciliation',async()=>({catalog:await shopPlusProductCatalog.applyReconciliation(),status:await shopPlusConnection.status(),applied:true}));
  handler('inventory:daily-source-sync',()=>productSyncWorkflow.run('source',async()=>{
    let login=await orchestrator.kdocsLoginStatus();
    if(login?.state!=='ready'){
      emitProgress({stage:'来源登录',message:'来源资料尚未登录，正在打开登录窗口…',phase:'open-login'});
      login=await orchestrator.login();
      const deadline=Date.now()+5*60*1000;
      while(login?.state!=='ready'&&Date.now()<deadline){
        if(['closed','failed'].includes(String(login?.state||'')))return {outcome:'login_required',login,reason:login?.reason||'来源资料登录窗口已关闭'};
        emitProgress({stage:'来源登录',message:'请在已打开的来源资料窗口完成登录；完成后系统会自动继续…',phase:'waiting-login'});
        await wait(1000);login=await orchestrator.kdocsLoginStatus();
      }
      if(login?.state!=='ready')return {outcome:'login_required',login,reason:'等待来源资料登录超过 5 分钟，请重新点击一键同步'};
    }
    emitProgress({stage:'一键同步',message:'来源资料登录已确认，正在同步来源资料…',phase:'source-sync'});
    return runDailyInventorySync({orchestrator,catalog:shopPlusProductCatalog,connection:shopPlusConnection,progress:emitProgress,refreshInventory:refreshOrderInventory,closeSource:closeKdocsWorkspace,recordAutomation:run=>inventoryBatch.recordAutomationRun(run),createWebsiteProducts:options=>createAvailableWebsiteProducts({orchestrator,catalog:shopPlusProductCatalog,unified:unifiedInventory,bridge:websiteBridge,...options})});
  }));
  handler('orders:update-shopplus-product',async payload=>({catalog:await shopPlusProductCatalog.update(payload),status:await shopPlusConnection.status()}));
  const detailProduct=detail=>detail?.productVO||detail?.product||detail;
  const catalogProduct=async remoteProductId=>{
    const view=await shopPlusProductCatalog.getView(),product=view.products.find(item=>String(item.remoteProductId)===String(remoteProductId))||view.archivedProducts.find(item=>String(item.remoteProductId)===String(remoteProductId));
    if(!product)throw Object.assign(new Error('商品不在本机采集目录中，请先刷新商品资料'),{code:'SHOPPLUS_PRODUCT_NOT_FOUND',stage:'商品库存'});
    return product;
  };
  const requireListingConfirmation=payload=>{if(payload?.confirmed!==true)throw Object.assign(new Error('请在页面中明确确认后再执行网站上架/下架'),{code:'SHOPPLUS_LISTING_CONFIRM_REQUIRED',stage:'网站上下架'});};
  handler('orders:update-shopplus-publish-status',async payload=>{
    requireListingConfirmation(payload);
    const product=await catalogProduct(payload?.remoteProductId),desired=Number(payload?.publishStatus);
    if(![0,1].includes(desired))throw Object.assign(new Error('上架状态无效'),{code:'SHOPPLUS_PUBLISH_STATUS_INVALID',stage:'网站上下架'});
    const before=detailProduct(await shopPlusConnection.productDetail(product.remoteProductId));
    if([0,1].includes(Number(payload?.expectedPublishStatus))&&Number(before?.publishStatus)!==Number(payload.expectedPublishStatus))throw Object.assign(new Error('网站上架状态已变化，请刷新后再确认'),{code:'SHOPPLUS_PUBLISH_STATUS_STALE',stage:'网站上下架'});
    const after=detailProduct(await shopPlusConnection.updateProductPublishStatus({productId:product.remoteProductId,publishStatus:desired}));
    if(Number(after?.publishStatus)!==desired)throw Object.assign(new Error('网站回读未确认上架状态，已停止后续操作'),{code:'SHOPPLUS_PUBLISH_READBACK_FAILED',stage:'网站上下架'});
    const catalog=await shopPlusProductCatalog.recordWebsiteUpdate({remoteProductId:product.remoteProductId,raw:after,manualLock:payload?.manual!==false,action:{type:desired===1?'publish':'unpublish',beforePublishStatus:Number(before?.publishStatus),targetPublishStatus:desired,at:new Date().toISOString()}});
    return {catalog,status:await shopPlusConnection.status(),updated:true};
  });
  handler('orders:update-shopplus-variant-inventory',async payload=>{
    if(payload?.confirmed!==true)throw Object.assign(new Error('请在页面中明确确认库存数量后再更新网站'),{code:'SHOPPLUS_INVENTORY_CONFIRM_REQUIRED',stage:'网站库存'});
    const product=await catalogProduct(payload?.remoteProductId),variantId=String(payload?.variantId||''),before=detailProduct(await shopPlusConnection.productDetail(product.remoteProductId));
    const variants=Array.isArray(before?.productVariantDTOs)?before.productVariantDTOs:Array.isArray(before?.variants)?before.variants:[];
    const found=variants.find(variant=>String(variant?.id??variant?.variantId)===variantId);
    if(!found)throw Object.assign(new Error('指定的商品变体不存在，未写入网站库存'),{code:'SHOPPLUS_VARIANT_NOT_FOUND',stage:'网站库存'});
    const after=detailProduct(await shopPlusConnection.updateVariantInventory({productId:product.remoteProductId,variantId,stockQuantity:payload?.stockQuantity}));
    const updated=Array.isArray(after?.productVariantDTOs)?after.productVariantDTOs:Array.isArray(after?.variants)?after.variants:[];
    const readback=updated.find(variant=>String(variant?.id??variant?.variantId)===variantId),quantity=Number(payload?.stockQuantity),readbackQuantity=Number(readback?.productVariantInventoryDTO?.availableStockQuantity??readback?.availableStockQuantity);
    if(!Number.isSafeInteger(quantity)||readbackQuantity!==quantity)throw Object.assign(new Error('网站库存回读未确认，已停止后续操作'),{code:'SHOPPLUS_INVENTORY_READBACK_FAILED',stage:'网站库存'});
    const catalog=await shopPlusProductCatalog.recordWebsiteUpdate({remoteProductId:product.remoteProductId,raw:after,manualLock:undefined,action:{type:'inventory',variantId,beforeStockQuantity:Number(found?.productVariantInventoryDTO?.availableStockQuantity??found?.availableStockQuantity),targetStockQuantity:quantity,at:new Date().toISOString()}});
    return {catalog,status:await shopPlusConnection.status(),updated:true};
  });
  handler('orders:traffic-state',()=>orders().trafficState());handler('orders:traffic-save',payload=>orders().saveTrafficState(payload));handler('orders:product-profiles',()=>orders().productProfiles());handler('orders:save-product-profile',payload=>orders().saveProductProfile(payload));handler('orders:check-product-prices',payload=>orders().checkProductPrices(payload));handler('orders:confirm-product-price',payload=>orders().confirmProductPrice(payload));handler('orders:profit-dashboard',payload=>orders().profitDashboard(payload));handler('orders:daily-profit',payload=>orders().dailyProfit(payload));handler('orders:save-daily-costs',payload=>orders().saveDailyCosts(payload));handler('orders:remove-order',payload=>orders().removeOrder(payload));handler('orders:restore-order',payload=>orders().restoreOrder(payload));handler('orders:delete-draft',payload=>orders().deleteDraft(payload));handler('orders:permanently-delete-order',payload=>orders().permanentlyDeleteOrder(payload));handler('orders:app-lock-status',()=>orders().appLockStatus());handler('orders:configure-app-lock',payload=>orders().configureAppLock(payload));handler('orders:unlock-app',payload=>orders().unlockApp(payload));
  handler('orders:select-product-images',async()=>{const selected=await openDialog({title:'选择商品图片',properties:['openFile','multiSelections'],filters:[{name:'商品图片',extensions:['jpg','jpeg','png','webp']} ]});if(selected.canceled)return {canceled:true,images:[]};const directory=path.join(paths.base,'orders','product-media');await ensureDirectories([directory]);const images=[];for(const file of selected.filePaths.slice(0,20)){const source=nativeImage.createFromPath(file);if(source.isEmpty())continue;const size=source.getSize(),scale=Math.min(1,900/Math.max(size.width,size.height)),resized=scale<1?source.resize({width:Math.max(1,Math.round(size.width*scale)),height:Math.max(1,Math.round(size.height*scale)),quality:'good'}):source,filename=`product-${randomUUID()}.jpg`,target=path.join(directory,filename);await writeFile(target,resized.toJPEG(72),{mode:0o600});images.push({storageKey:`product-media:${filename}`,filename,width:resized.getSize().width,height:resized.getSize().height});}return {canceled:false,images};});
  handler('orders:confirm-order',payload=>orders().confirmOrder(payload));handler('orders:confirm-customer-information',payload=>orders().confirmCustomerInformation(payload));handler('orders:confirm-report-review',payload=>orders().confirmReportReview(payload));handler('orders:confirm-report-item',payload=>orders().confirmReportItem(payload));handler('orders:update-report-number',payload=>orders().updateReportNumber(payload));handler('orders:update-item-discount',payload=>orders().updateItemDiscount(payload));handler('orders:update-recipient',payload=>orders().updateRecipient(payload));handler('orders:restore-recipient',payload=>orders().restoreRecipient(payload));handler('orders:confirm-full-name',payload=>orders().confirmFullNameAsName(payload));handler('orders:update-package-status',payload=>orders().updatePackageStatus(payload));handler('orders:edit-order',payload=>orders().editOrder(payload));handler('orders:correct-order-status',payload=>orders().correctOrderStatus(payload));handler('orders:confirm-package-fee',payload=>orders().confirmPackageFee(payload));handler('orders:preview-package-txt',payload=>orders().previewPackageTxt(payload));handler('orders:profit-report',payload=>orders().profitReport(payload));
  handler('orders:update-package-discount',payload=>orders().updatePackageDiscount(payload));handler('orders:correct-package-status',payload=>orders().correctPackageStatus(payload));handler('orders:verify-address',payload=>orders().verifyAddress(payload));
  handler('orders:open-google-maps',async payload=>{const detail=orders().detail({id:payload?.orderId}),url=googleMapsSearchUrl(detail?.customer||{});if(process.env.NODE_ENV!=='test')await shell.openExternal(url);return {opened:true};});
  handler('orders:decide-delivery-city',async payload=>{const orderId=String(payload?.orderId||''),decision=String(payload?.decision||'');if(!orderId||!['deliverable','out_of_range'].includes(decision))throw new Error('配送确认参数无效');const detail=orders().detail({id:orderId}),city=String(detail?.customer?.city||'').trim();if(!city)throw new Error('请先补全客户城市，再确认配送范围');const configuration=await loadAddressVerificationConfiguration(paths.base),range=normalizeDeliveryRange(configuration.range),normalizedCity=city.replace(/\s+/gu,' ').toLocaleLowerCase('en-US');if(decision==='deliverable'){range.cities=[...new Set([...range.cities,normalizedCity])];range.blockedCities=range.blockedCities.filter(value=>value!==normalizedCity);}else{range.blockedCities=[...new Set([...range.blockedCities,normalizedCity])];range.cities=range.cities.filter(value=>value!==normalizedCity);}await mkdir(path.dirname(configuration.rangeFile),{recursive:true});await writeFile(configuration.rangeFile,JSON.stringify(normalizeDeliveryRange(range),null,2),{encoding:'utf8',mode:0o600});addressVerifier.range=normalizeDeliveryRange(range);return orders().recordAddressVerification({orderId,status:decision==='deliverable'?'matched':'not_matched',detailConfirmed:decision==='deliverable'});});
  handler('orders:record-address-verification',payload=>orders().recordAddressVerification(payload));
  handler('orders:customer-risk-list',()=>orders().customerRisk.view());
  handler('orders:customer-risk-add',payload=>orders().customerRisk.add(payload));
  handler('orders:customer-risk-unblock',payload=>orders().customerRisk.unblock(payload));
  handler('orders:record-remittance',payload=>orders().recordRemittance(payload));
  handler('orders:save-package-txt',async payload=>{const report=orders().reportForSave(payload?.token),result=testCancelSave?{canceled:true}:testSaveDirectory?{canceled:false,filePath:path.join(path.resolve(testSaveDirectory.slice('--orders-test-save-directory='.length)),report.filename)}:await saveDialog({title:'保存报单TXT',defaultPath:path.join(app.getPath('downloads'),report.filename),filters:[{name:'TXT文本',extensions:['txt']}]});if(result.canceled||!result.filePath)return {canceled:true};const destination=path.extname(result.filePath).toLowerCase()==='.txt'?result.filePath:`${result.filePath}.txt`;orders().reportForSave(payload.token);await writeFile(destination,report.content,{encoding:'utf8',mode:0o600});const detail=orders().reportSaved(payload.token);return {canceled:false,filename:path.basename(destination),detail};});
  handler('orders:download-package-txt',payload=>{const report=orders().reportForSave(payload?.token),detail=orders().reportSaved(payload.token);return {filename:report.filename,content:report.content,detail};});
  handler('orders:data-status',()=>({lastManualBackupAt:orderDatabase.prepare("SELECT value FROM order_app_metadata WHERE key='last_manual_backup_at'").get()?.value||null,schemaVersion:CURRENT_ORDER_SCHEMA_VERSION}));
  handler('orders:create-backup',async()=>{const result=testCancelDataSave?{canceled:true}:testDataDirectory?{canceled:false,filePath:path.join(path.resolve(testDataDirectory.slice('--orders-test-data-directory='.length)),'orders-backup-test.sqlite')}:await saveDialog({title:'创建订单数据备份',defaultPath:path.join(app.getPath('downloads'),manualBackupName()),filters:[{name:'订单数据库备份',extensions:['sqlite']}]});if(result.canceled||!result.filePath)return {canceled:true};const destination=path.extname(result.filePath).toLowerCase()==='.sqlite'?result.filePath:`${result.filePath}.sqlite`,verified=await createVerifiedBackup(orderDatabase,destination,{maxVersion:CURRENT_ORDER_SCHEMA_VERSION}),createdAt=new Date().toISOString();orderDatabase.prepare("INSERT INTO order_app_metadata(key,value) VALUES('last_manual_backup_at',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(createdAt);recordOrderDataAudit(orderDatabase,'manual_backup_created',{schemaVersion:verified.schemaVersion});return {canceled:false,filename:path.basename(destination),createdAt,schemaVersion:verified.schemaVersion};});
  handler('orders:select-restore',async()=>{const result=testRestoreFile?{canceled:false,filePaths:[path.resolve(testRestoreFile.slice('--orders-test-restore-file='.length))]}:await openDialog({title:'选择订单数据备份',properties:['openFile'],filters:[{name:'订单数据库备份',extensions:['sqlite']}]});if(result.canceled||!result.filePaths[0])return {canceled:true};const file=result.filePaths[0],verified=validateOrderDatabaseFile(file,{maxVersion:CURRENT_ORDER_SCHEMA_VERSION}),token=randomUUID();restoreSelections.clear();restoreSelections.set(token,file);return {canceled:false,token,filename:path.basename(file),schemaVersion:verified.schemaVersion,orderCount:verified.orderCount,itemCount:verified.itemCount};});
  handler('orders:restore-backup',async payload=>{const token=typeof payload?.token==='string'?payload.token:'',file=restoreSelections.get(token);if(!file)throw Object.assign(new Error('恢复确认已失效，请重新选择备份'),{code:'ORDER_RESTORE_TOKEN_INVALID',stage:'订单数据恢复'});restoreSelections.delete(token);try{return await restoreOrdersDatabase(file);}finally{orderApp?.assistant.online.start();}});
  handler('orders:export-profit',async payload=>{const includePending=payload?.includePending===true,filters=payload?.filters&&typeof payload.filters==='object'?payload.filters:{},report=orders().profitReport(filters),result=testCancelDataSave?{canceled:true}:testDataDirectory?{canceled:false,filePath:path.join(path.resolve(testDataDirectory.slice('--orders-test-data-directory='.length)),'profit-export-test.xlsx')}:await saveDialog({title:'导出利润登记表',defaultPath:path.join(app.getPath('downloads'),`profit-report-${new Date().toISOString().slice(0,10)}.xlsx`),filters:[{name:'Excel工作簿',extensions:['xlsx']}]});if(result.canceled||!result.filePath)return {canceled:true};const destination=path.extname(result.filePath).toLowerCase()==='.xlsx'?result.filePath:`${result.filePath}.xlsx`,generated=await buildProfitWorkbookBuffer({report,includePending});await writeFile(destination,generated.buffer,{mode:0o600});return {canceled:false,filename:path.basename(destination),rows:generated.rows.length,summary:generated.summary};});
  if(process.env.NODE_ENV==='test'&&!testBrowserWorkspace){lifecycle('startup','正在创建验收窗口');await createWindow();}
  else{webServer=new LocalWebServer({rendererDirectory:path.resolve(app.getAppPath(),'renderer'),sourceDirectory:path.resolve(app.getAppPath(),'src'),productMediaDirectory:path.join(paths.base,'orders','product-media'),localProductMediaDirectory:localProducts.mediaDirectory,dispatch,log:lifecycle,preferredPort:(testMode||isolatedUserData)?0:PRODUCTION_WEB_PORT,tokenFile:testMode?null:path.join(paths.base,'local-web-token')});await webServer.start();if(!testBrowserWorkspace||testTrayBoundsFile){createTray();if(testTrayBoundsFile){await new Promise(resolve=>setTimeout(resolve,250));await writeFile(path.resolve(testTrayBoundsFile.slice('--orders-test-tray-bounds-file='.length)),JSON.stringify(tray.getBounds()),{encoding:'utf8',mode:0o600});}}}
  lifecycle('startup','应用启动完成');
}
const instanceLockAcquired=testMode||app.requestSingleInstanceLock();
if(!instanceLockAcquired)app.quit();else{
  process.on('uncaughtException',error=>nativeFailure('聊单助手发生未捕获错误',error));process.on('unhandledRejection',error=>nativeFailure('聊单助手发生未处理错误',error));
  app.on('second-instance',()=>{lifecycle('lifecycle','检测到第二次启动，打开管理页面');openDashboard().catch(error=>nativeFailure('无法打开管理页面',error));});
  openDashboard().catch(error=>nativeFailure('聊单助手启动失败',error));
  app.on('activate',()=>{if(suppressCloseActivation){lifecycle('lifecycle','忽略关闭窗口引发的激活事件');return;}lifecycle('lifecycle','收到macOS激活事件');openDashboard().catch(error=>nativeFailure('无法打开管理页面',error));});let quitReady=false,quitSaving=false;app.on('before-quit',event=>{if(!quitReady){event.preventDefault();if(quitSaving)return;quitSaving=true;Promise.all([window&&!window.isDestroyed()?window.webContents.executeJavaScript('window.flushAssistantWorkspaces?.()'):Promise.resolve(),webServer?.flushAssistantWorkspaces()]).then(async()=>{await Promise.all([orderApp?.assistant.online.stop(),whatsappBrowser?.close()]);await manualChat?.captureQueue;}).then(()=>{quitReady=true;app.quit();}).catch(error=>{quitting=false;lifecycle('lifecycle','安全退出失败，已取消退出',{message:String(error?.message||error)});revealWindow();nativeFailure('退出未完成',error);}).finally(()=>{quitSaving=false;});return;}quitting=true;clearTimeout(suppressCloseActivationTimer);clearInterval(priceCheckTimer);clearInterval(orderSyncTimer);void whatsappBrowser?.close().catch(()=>{});void clearExcelSelections();restoreSelections.clear();orderApp?.invalidatePreviews();webServer?.close();closeKdocsWorkspace().catch(error=>lifecycle('KDocs工作区','关闭浏览器工作区失败',{message:error.message}));if(orderDatabase){orderDatabase.close();orderDatabase=null;}if(secureStorage?.hasPending?.()){lifecycle('lifecycle','资料已保存，退出以取消未完成的系统安全存储请求');app.exit(0);}});app.on('window-all-closed',()=>{if((process.env.NODE_ENV==='test'&&!testBrowserWorkspace)||quitting)app.quit();});
}
