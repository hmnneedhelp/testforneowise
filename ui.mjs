// Отрисовка результата разбора. Работает с любыми объектами, у которых
// есть textContent / value / hidden, поэтому тестируется без браузера.

export const TOPIC_LABELS = Object.freeze({
  delivery: "Доставка",
  pricing: "Цены и стоимость",
  other: "Другое",
});

export const MESSAGES = Object.freeze({
  manual_review:
    "AI не смог надёжно разобрать заявку. Определите тему и подготовьте ответ вручную — клиенту ничего не отправлено.",
  invalid_input: "Введите текст заявки.",
  error: "Не удалось связаться с сервером. Разберите заявку вручную или попробуйте ещё раз.",
});

/**
 * @param {{ status: HTMLElement, topic: HTMLElement, draft: HTMLTextAreaElement, readyBlock: HTMLElement }} el
 * @param {{ status: string, topic?: string|null, draft?: string|null }} payload
 */
export function renderResult(el, payload) {
  // Сначала всегда очищаем прошлый результат, чтобы старый черновик
  // не остался на экране и не был отправлен клиенту по ошибке.
  el.topic.textContent = "";
  el.draft.value = "";
  el.readyBlock.hidden = true;
  el.status.textContent = "";

  if (payload?.status === "ready") {
    el.topic.textContent = TOPIC_LABELS[payload.topic] ?? payload.topic;
    el.draft.value = payload.draft;
    el.readyBlock.hidden = false;
    return;
  }
  el.status.textContent = MESSAGES[payload?.status] ?? MESSAGES.error;
}
