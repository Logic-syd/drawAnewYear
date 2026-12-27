// Replay 0.9 integration tests using its sampler, then restore the current
// build even on failure. Never write into a player's exported question bank.
import {spawnSync} from "node:child_process";
function run(path,...args) {
  const result=spawnSync(process.execPath,[path,...args],{stdio:"inherit"});
  if(result.status!==0)throw result.error??Error(path+" 回归失败");
}
const task=process.argv[2]??"browser";
if(!["browser","portable","understanding"].includes(task))throw Error("未知测试");
try{
  run("studio/build.mjs","--framing09");
  if(task==="browser"){
    for(const n of [1,2])run("tests/understanding-browser.mjs","web/framing/run-"+n,"--keep-zip");
    run("tests/framing-delivery.mjs");
  }else if(task==="portable"){
    run("studio/pack.mjs","--framing09");
    run("tests/framing-portable.mjs");
  }else run("tests/understanding-browser.mjs",...process.argv.slice(3));
}finally{
  run("studio/build.mjs");
}
