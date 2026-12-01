// Choose the initial shell before loading the application modules.
{
  const route = location.hash.slice(1);
  const showLanding = !route || route === 'home';
  document.querySelector('.app-shell').hidden = showLanding;
  document.querySelector('#landing').hidden = !showLanding;
  document.body.classList.toggle('is-landing', showLanding);
  document.body.dataset.page = showLanding ? 'home' : route;
}
