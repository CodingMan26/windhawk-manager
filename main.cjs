const {app,BrowserWindow,ipcMain,dialog,screen}=require('electron');
const {execFile}=require('node:child_process');
const {promisify}=require('node:util');
const fs=require('node:fs/promises');
const path=require('node:path');
const YAML=require('yaml');
const run=promisify(execFile);
const root='HKLM\\SOFTWARE\\Windhawk\\Engine\\Mods';
const reg=async (...args)=>(await run('reg.exe',[...args,'/reg:64'],{windowsHide:true,maxBuffer:16*1024*1024})).stdout;
const key=id=>{if(!/^[\w@.-]+$/.test(id))throw Error('Invalid mod ID');return root+'\\'+id};
function values(s){return Object.fromEntries(s.split(/\r?\n/).map(l=>l.match(/^\s+(.+?)\s+(REG_\w+)\s*(.*?)\s*$/)).filter(Boolean).map(([,name,type,value])=>[name,{type,value}]))}
async function read(k){try{return values(await reg('query',k))}catch(e){if(/unable to find|cannot find/i.test(e.stderr||''))return {};throw e}}
async function source(id){for(const base of [process.env.ProgramData,process.env.LOCALAPPDATA]){if(!base)continue;for(const dir of ['Engine\\ModsSource','ModsSource']){try{return await fs.readFile(path.join(base,'Windhawk',dir,id+'.wh.cpp'),'utf8')}catch{}}}return ''}
function schema(src) {
    const match = src.match(/^\s*\/\/\s*==WindhawkModSettings==[ \t]*\r?\n([\s\S]*?)^\s*\/\/\s*==\/WindhawkModSettings==[ \t]*$/m);
    if (!match) return [];
    const yaml = match[1].trim().replace(/^\/\*\s*/, '').replace(/\s*\*\/$/, '');
    const result = YAML.parse(yaml) || [];
    if (!Array.isArray(result)) throw Error('Expected a Windhawk settings list');
    return result;
}
ipcMain.handle('list',async()=>{const s=await reg('query',root);return Promise.all(s.split(/\r?\n/).filter(l=>/^HKEY_/i.test(l)&&l.split('\\').length===6).map(async l=>{const id=l.split('\\').pop();const v=await read(key(id));const src=await source(id);return {id,name:src.match(/^\/\/\s*@name\s+(.+)$/m)?.[1]||id,disabled:Number(v.Disabled?.value||0)!==0}}))});
ipcMain.handle('load',async(_,id)=>{const src=await source(id);let definition=[],warning='';try{definition=schema(src)}catch(e){warning=e.message}return {definition,warning:warning||(!src?'Source not found; raw registry settings only.':''),values:await read(key(id)+'\\Settings'),meta:await read(key(id)),src}});
ipcMain.handle('save',async(_,id,payload)=>{const {changes,deletes=[]}=payload;if (!await isElevated()) throw Error('Administrator privileges are required. No settings were written.');const k=key(id), sk=k+'\\Settings';const before=await read(sk);const dir=path.join(app.getPath('userData'),'backups');await fs.mkdir(dir,{recursive:true});await fs.writeFile(path.join(dir,id+'-'+Date.now()+'.json'),JSON.stringify({id,values:before,meta:await read(k)},null,2));for(const name of deletes){if(typeof name!=='string'||!Object.hasOwn(before,name)||!name.match(/\[\d+\]/))throw Error('Invalid array deletion: '+name)}for(const [name,v] of Object.entries(changes)){if(v.value !== null && typeof v.value === 'object')throw Error('Invalid structured value: '+name);if(!['REG_SZ','REG_DWORD'].includes(v.type))throw Error('Unsupported registry type');if(v.type==='REG_DWORD'&&(!Number.isInteger(Number(v.value))||Number(v.value)<-2147483648||Number(v.value)>4294967295))throw Error('Invalid integer: '+name)}for(const [name,v] of Object.entries(changes)){await reg('add',sk,'/v',name,'/t',v.type,'/d',v.type==='REG_DWORD'?String(Number(v.value)>>>0):String(v.value),'/f')}for(const name of deletes)await reg('delete',sk,'/v',name,'/f');await reg('add',k,'/v','SettingsChangeTime','/t','REG_DWORD','/d',String(Math.floor(Date.now()/1000)),'/f');return true});
ipcMain.handle('source-file',async()=>{const r=await dialog.showOpenDialog({properties:['openFile'],filters:[{name:'Windhawk source',extensions:['cpp']}]});if(r.canceled)return null;return schema(await fs.readFile(r.filePaths[0],'utf8'))});
// Persist normal bounds separately from maximized state.
const disk = require('node:fs');
function createWindow() {
    const statePath = path.join(app.getPath('userData'), 'window-state.json');
    let state = {};
    try { state = JSON.parse(disk.readFileSync(statePath, 'utf8')) || {}; } catch {}
    const b = state.bounds;
    const valid = b && ['x','y','width','height'].every(k => Number.isFinite(b[k])) && b.width >= 400 && b.height >= 300;
    const area = (valid ? screen.getDisplayMatching(b) : screen.getPrimaryDisplay()).workArea;
    const width = Math.min(valid ? b.width : 1150, area.width);
    const height = Math.min(valid ? b.height : 800, area.height);
    const x = Math.max(area.x, Math.min(valid ? b.x : area.x + (area.width-width)/2, area.x+area.width-width));
    const y = Math.max(area.y, Math.min(valid ? b.y : area.y + (area.height-height)/2, area.y+area.height-height));
    const iconPath = ['default.ico', 'default.png']
        .map(name => path.join(__dirname, name))
        .find(filename => disk.existsSync(filename));
    const w = new BrowserWindow({x:Math.round(x), y:Math.round(y), width, height,
        ...(iconPath ? { icon: iconPath } : {}),
        webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false}});
    let timer;
    let maximized = !!state.maximized;
    function save() {
        clearTimeout(timer);
        if (w.isDestroyed()) return;
        if (!w.isMinimized()) maximized = w.isMaximized();
        try {
            disk.mkdirSync(path.dirname(statePath), {recursive:true});
            disk.writeFileSync(statePath, JSON.stringify({bounds:w.getNormalBounds(), maximized}, null, 2));
        } catch (err) { console.warn('Unable to save window state:', err.message); }
    }
    function schedule() { clearTimeout(timer); timer = setTimeout(save, 250); }
    for (const event of ['resize','move','maximize','unmaximize','restore']) w.on(event, schedule);
    w.on('close', save);
    w.on('closed', () => clearTimeout(timer));
    if (maximized) w.maximize();
    w.loadFile(path.join(__dirname, 'index.html'));
}
// Check the actual Windows access token, not group membership alone.
const powershell = path.join(process.env.SystemRoot || 'C:\\Windows',
    'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');

async function runPowerShell(script, extraEnv = {}) {
    const encoded = Buffer.from(script, 'utf16le').toString('base64');
    return run(powershell, ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], {
        windowsHide: true,
        env: { ...process.env, ...extraEnv }
    });
}

async function isElevated() {
    const { stdout } = await runPowerShell(`
        $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
        $principal = New-Object Security.Principal.WindowsPrincipal($identity)
        $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
    `);
    return stdout.trim().toLowerCase() === 'true';
}

async function ensureElevation() {
    if (await isElevated()) return true;
    if (process.argv.includes('--windhawk-elevated')) {
        throw new Error('The elevated process did not receive administrator privileges.');
    }

    // Pass paths through environment variables to avoid shell interpolation.
    await runPowerShell(`
        $ErrorActionPreference = 'Stop'
        $arguments = '--windhawk-elevated'
        if ($env:WH_APP_PATH) {
            $arguments = '"' + $env:WH_APP_PATH + '" ' + $arguments
        }
        Start-Process -FilePath $env:WH_ELECTRON_EXE -ArgumentList $arguments -WorkingDirectory $env:WH_WORK_DIR -Verb RunAs
    `, {
        WH_ELECTRON_EXE: process.execPath,
        WH_APP_PATH: app.isPackaged ? '' : __dirname,
        WH_WORK_DIR: app.isPackaged ? path.dirname(process.execPath) : __dirname
    });
    return false;
}

app.whenReady().then(async () => {
    try {
        if (!await ensureElevation()) {
            app.quit();
            return;
        }
        if (!app.isPackaged) {
            process.chdir(__dirname);
            require('./setup.cjs');
        }
        createWindow();
    } catch (error) {
        dialog.showErrorBox('Windhawk Configuration Manager',
            'Administrator access or startup failed. No settings were written.\n\n' + error.message);
        app.quit();
    }
});
app.on('window-all-closed', () => app.quit());
