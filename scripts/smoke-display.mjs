// Electron launched with a clean HOME still needs xvfb-run's display and cookie path.
export function smokeDisplay(env=process.env){
  return Object.fromEntries(["DISPLAY","XAUTHORITY"].filter(key=>env[key]).map(key=>[key,env[key]]));
}

// Hidden BrowserWindows have a zero-sized capture surface under X11.
export async function showWorkspace(app,page){
  if(process.platform!=="linux")return;
  await app.evaluate(({BrowserWindow})=>{
    const win=BrowserWindow.getAllWindows()[0];
    win.show();
    win.focus();
    win.webContents.focus();
  });
  await page.waitForFunction(()=>document.visibilityState==="visible"&&innerWidth>0&&innerHeight>0&&document.hasFocus());
}
