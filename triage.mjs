// Бизнес-логика разбора заявки: валидация ввода, вызов модели с таймаутом
// и проверка ответа модели. Без HTTP, чтобы её было легко тестировать.

export const TOPICS = Object.freeze(["delivery", "pricing", "other"]);
export const MODEL_TIMEOUT_MS = 300;

export const MANUAL_REVIEW = Object.freeze({ status: "manual_review", topic: null, draft: null });
export const INVALID_INPUT = Object.freeze({ status: "invalid_input" });

/**
 * Разбирает сырое тело запроса. Возвращает текст заявки или null,
 * если тело не JSON, не объект или поле text не является непустой строкой.
 */
export function parseInput(rawBody) {
  let body;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return null;
  }
  if (body === null || typeof body !== "object" || Array.isArray(body)) return null;
  const { text } = body;
  if (typeof text !== "string" || text.trim() === "") return null;
  return text;
}

/**
 * Проверяет сырой ответ модели. Возвращает { topic, draft } или null,
 * если ответ не JSON, тема вне списка или черновик пустой.
 * HTTP 200 от модели ещё не значит, что ответу можно доверять.
 */
export function validateModelOutput(raw) {
  if (typeof raw !== "string") return null;
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const { topic, draft } = parsed;
  if (!TOPICS.includes(topic)) return null;
  if (typeof draft !== "string" || draft.trim() === "") return null;
  return { topic, draft: draft.trim() };
}

class ModelTimeoutError extends Error {
  constructor(ms) {
    super(`Model did not respond within ${ms} ms`);
    this.name = "ModelTimeoutError";
  }
}

/**
 * Вызывает модель не дольше timeoutMs. По таймауту отменяет запрос через
 * AbortSignal и не ждёт модель, даже если она игнорирует сигнал.
 */
export async function callWithTimeout(classify, text, timeoutMs) {
  const controller = new AbortController();
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new ModelTimeoutError(timeoutMs));
    }, timeoutMs);
  });
  try {
    return await Promise.race([classify(text, { signal: controller.signal }), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Полный разбор заявки. Любой сбой модели превращается в manual_review:
 * менеджер разберёт заявку сам, клиенту ничего не уходит.
 */
export async function triage(text, { classify, timeoutMs = MODEL_TIMEOUT_MS, log = () => {} }) {
  let raw;
  try {
    raw = await callWithTimeout(classify, text, timeoutMs);
  } catch (error) {
    log(error?.name === "ModelTimeoutError" ? "model_timeout" : "model_error", error);
    return { ...MANUAL_REVIEW };
  }
  const result = validateModelOutput(raw);
  if (!result) {
    log("invalid_model_output", raw);
    return { ...MANUAL_REVIEW };
  }
  return { status: "ready", ...result };
}
