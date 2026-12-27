/** Builds an element. Text always goes in as text, never as HTML. */
export function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key in node && key !== 'list' && key !== 'form') node[key] = value;
    else node.setAttribute(key, value === true ? '' : value);
  }
  node.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}

const app = document.getElementById('app');
export const show = (...nodes) => app.replaceChildren(...nodes);

export const formatDate = (iso) => new Intl.DateTimeFormat('tr-TR', {
  weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit',
}).format(new Date(iso));

let toastTimer;
export function toast(text) {
  let node = document.querySelector('.toast');
  if (!node) {
    node = h('div', { className: 'toast', role: 'status' });
    document.body.append(node);
  }
  node.textContent = text;
  node.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => node.classList.remove('visible'), 5000);
}

/** Runs an action from a button: no double clicks, failures shown to the person. */
export const action = (run) => async (event) => {
  const button = event?.currentTarget;
  if (button) button.disabled = true;
  try {
    await run(event);
  } catch (error) {
    toast(error.message);
  } finally {
    if (button) button.disabled = false;
  }
};

export const card = (...children) => h('main', { className: 'centered' }, h('section', { className: 'card' }, ...children));
