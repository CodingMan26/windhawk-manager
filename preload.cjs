const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('windhawk',{list:()=>ipcRenderer.invoke('list'),load:id=>ipcRenderer.invoke('load',id),save:(id,v)=>ipcRenderer.invoke('save',id,v),sourceFile:()=>ipcRenderer.invoke('source-file')});
