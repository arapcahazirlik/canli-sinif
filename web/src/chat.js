import { h, toast } from './ui.js';

export function createChat({ api, lessonPath, onMessage = () => {} }) {
  const seen = new Set();
  const list = h('ol', { className: 'messages', 'aria-live': 'polite' });
  const input = h('input', { placeholder: 'Mesaj yaz', maxLength: 500, 'aria-label': 'Mesaj', autocomplete: 'off', enterKeyHint: 'send' });

  function add(message) {
    if (seen.has(message.id)) return false;
    seen.add(message.id);
    const nearEnd = list.scrollHeight - list.scrollTop - list.clientHeight < 60;
    list.append(h('li', { className: message.from === 'teacher' ? 'from-teacher' : '' },
      h('b', {}, message.name), h('span', {}, message.text)));
    if (list.childElementCount > 300) list.firstElementChild.remove();
    if (nearEnd) list.scrollTop = list.scrollHeight;
    return true;
  }

  const form = h('form', {
    className: 'chat-form',
    async onsubmit(event) {
      event.preventDefault();
      const text = input.value.trim();
      if (!text) return;
      input.value = '';
      try {
        add(await api('POST', `${lessonPath}/chat`, { text }));
        list.scrollTop = list.scrollHeight;
      } catch (error) {
        if (!input.value) input.value = text;
        toast(error.message);
      }
    },
  }, input, h('button', { className: 'primary' }, 'Gönder'));

  return {
    root: h('div', { className: 'chat' }, list, form),
    async load() {
      (await api('GET', `${lessonPath}/chat`)).forEach(add);
    },
    receive(payload, topic) {
      if (topic !== 'chat') return;
      const message = JSON.parse(new TextDecoder().decode(payload));
      if (add(message)) onMessage(message);
    },
  };
}
