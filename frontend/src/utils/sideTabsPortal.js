let container = null;

export function getSideTabsContainer() {
  if (container && document.body.contains(container)) return container;
  container = document.getElementById('bloop-side-tabs');
  if (!container) {
    container = document.createElement('div');
    container.id = 'bloop-side-tabs';
    Object.assign(container.style, {
      position: 'fixed',
      right: '0',
      bottom: '110px',
      zIndex: '1050',
      display: 'flex',
      flexDirection: 'column',
      pointerEvents: 'none',
    });
    document.body.appendChild(container);
  }
  return container;
}