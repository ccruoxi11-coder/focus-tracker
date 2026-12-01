(function () {
  var framed = false;
  try { framed = window.top !== window.self; }
  catch (error) { framed = true; }
  if (framed) {
    document.documentElement.classList.add('is-framed');
    var style = document.createElement('style');
    style.textContent = 'html.is-framed body{display:none!important}html.is-framed::before{content:"Focus Lab 拒绝在其他网页的框架中显示。请直接打开本页。";display:block;padding:24px;font:16px/1.6 sans-serif;color:#1a2836;background:#e7f3f4}';
    document.head.appendChild(style);
    try { window.top.location = window.location; }
    catch (error) { /* a sandboxed frame stays blank */ }
  }
  var route = (location.hash || '').replace(/^#/, '').split(/[?#&\s]/)[0];
  var showLanding = !route || route === 'home';
  var shell = document.querySelector('.app-shell');
  var page = document.querySelector('#landing');
  if (shell) shell.hidden = showLanding;
  if (page) page.hidden = !showLanding;
  document.body.classList.toggle('is-landing', showLanding);
})();
