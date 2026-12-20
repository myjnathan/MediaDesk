// Electron launched with a clean HOME still needs xvfb-run's display and cookie path.
export function smokeDisplay(env=process.env){
  return Object.fromEntries(["DISPLAY","XAUTHORITY"].filter(key=>env[key]).map(key=>[key,env[key]]));
}
