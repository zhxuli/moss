function paintStates(){
  paintRowStats();
  paintHistStats();
  paintActions(selObj());
}

function setTab(name){
  tab = name;

  /* 没有选中插件时，整个右侧是「概览」；它不属于详情页，也不该露出运行按钮。 */
  const tabbar = document.getElementById("tabs");
  if (tabbar) tabbar.hidden = (name === "home");

  /* 槽位里只显示当前这个包的帧：它没在跑就空着，绝不把别的包（还在后台跑着
     的）页面顶上来。embedSync 在 embed.js 里（本文件先加载，但调用发生在用户
     操作时，那时它一定已经在了）。 */
  if (typeof embedSync === "function") embedSync();
  else if (name === "embed" && cur && typeof embedRunning === "function" &&
           embedRunning(cur.id)) embedShow(cur.id);
  document.querySelectorAll(".tab").forEach(b =>
    b.classList.toggle("active", b.dataset.tab === name));

  ["home", "detail", "console", "file", "ai", "embed"].forEach(t =>
    $("#pane-" + t).classList.toggle("on", t === name));

  try{
    if (window.__aiVm && typeof window.__aiVm.setPageVisible === "function")
      window.__aiVm.setPageVisible(name === "ai");
  }catch(e){}
  hideCtx();

  if (name === "detail" && cur) refreshPkgState(cur);
  if (name === "console") paintConsole();
}
function stripAnsi(s){
  return String(s == null ? "" : s)
    .replace(/\x1b\[[0-9;?]*[ -\/]*[@-~]/g, "")
    .replace(/[\x1b][()][A-Za-z0-9]/g, "")
    .replace(/[\r\f]/g, "");
}
