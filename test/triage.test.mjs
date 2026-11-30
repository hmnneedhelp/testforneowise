import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../server.mjs";
import { validateModelOutput } from "../triage.mjs";
import { renderResult, MESSAGES } from "../ui.mjs";

const silentLog = () => {};

describe("POST /api/triage", () => {
  let server;
  let baseUrl;

  before(async () => {
    server = createApp({ log: silentLog });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(() => new Promise((resolve) => server.close(resolve)));

  async function post(body) {
    const response = await fetch(`${baseUrl}/api/triage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  }

  test("корректная заявка → ready с темой и черновиком", async () => {
    const { status, body } = await post({ text: "Когда будет доставка?" });
    assert.equal(status, 200);
    assert.equal(body.status, "ready");
    assert.equal(body.topic, "delivery");
    assert.ok(body.draft.trim().length > 0);
  });

  for (const [name, payload] of [
    ["битый JSON", "{not json"],
    ["нет поля text", {}],
    ["пустая строка", { text: "" }],
    ["только пробелы", { text: "   \n\t" }],
    ["text не строка", { text: 42 }],
    ["тело — массив", [{ text: "привет" }]],
    ["тело — null", "null"],
  ]) {
    test(`некорректный ввод (${name}) → 400 invalid_input`, async () => {
      const { status, body } = await post(payload);
      assert.equal(status, 400);
      assert.deepEqual(body, { status: "invalid_input" });
    });
  }

  for (const marker of ["[timeout]", "[error]", "[bad-json]", "[bad-topic]", "[empty-draft]"]) {
    test(`сбой модели ${marker} → 200 manual_review`, async () => {
      const started = Date.now();
      const { status, body } = await post({ text: `Сколько стоит доставка? ${marker}` });
      assert.equal(status, 200);
      assert.deepEqual(body, { status: "manual_review", topic: null, draft: null });
      // Имитатор при [timeout] ждёт 1200 мс; мы обязаны ответить раньше.
      assert.ok(Date.now() - started < 1000, "ответ должен прийти до окончания задержки модели");
    });
  }

  test("таймаут срабатывает, даже если модель игнорирует AbortSignal", async () => {
    const stubborn = createApp({
      log: silentLog,
      classify: () => new Promise((resolve) => setTimeout(() => resolve('{"topic":"other","draft":"ok"}'), 2000).unref()),
    });
    await new Promise((resolve) => stubborn.listen(0, "127.0.0.1", resolve));
    try {
      const started = Date.now();
      const response = await fetch(`http://127.0.0.1:${stubborn.address().port}/api/triage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: "привет" }),
      });
      assert.deepEqual(await response.json(), { status: "manual_review", topic: null, draft: null });
      assert.ok(Date.now() - started < 1000);
    } finally {
      await new Promise((resolve) => stubborn.close(resolve));
    }
  });
});

describe("validateModelOutput", () => {
  test("принимает корректный ответ", () => {
    assert.deepEqual(validateModelOutput('{"topic":"pricing","draft":" Ответ "}'), {
      topic: "pricing",
      draft: "Ответ",
    });
  });

  for (const raw of [
    undefined,
    "",
    "not json",
    "null",
    "[]",
    '{"topic":"refund","draft":"x"}',
    '{"topic":"other","draft":"   "}',
    '{"topic":"other","draft":123}',
    '{"draft":"x"}',
  ]) {
    test(`отклоняет ${JSON.stringify(raw)}`, () => {
      assert.equal(validateModelOutput(raw), null);
    });
  }
});

describe("renderResult (страница)", () => {
  function fakeElements() {
    return {
      status: { textContent: "" },
      topic: { textContent: "" },
      draft: { value: "" },
      readyBlock: { hidden: true },
    };
  }

  test("при manual_review очищает предыдущий черновик и показывает сообщение", () => {
    const el = fakeElements();
    renderResult(el, { status: "ready", topic: "delivery", draft: "Старый черновик" });
    assert.equal(el.draft.value, "Старый черновик");
    assert.equal(el.readyBlock.hidden, false);

    renderResult(el, { status: "manual_review", topic: null, draft: null });
    assert.equal(el.draft.value, "");
    assert.equal(el.topic.textContent, "");
    assert.equal(el.readyBlock.hidden, true);
    assert.equal(el.status.textContent, MESSAGES.manual_review);
  });

  test("при сетевой ошибке тоже очищает черновик", () => {
    const el = fakeElements();
    renderResult(el, { status: "ready", topic: "other", draft: "Старый черновик" });
    renderResult(el, { status: "error" });
    assert.equal(el.draft.value, "");
    assert.equal(el.readyBlock.hidden, true);
    assert.equal(el.status.textContent, MESSAGES.error);
  });
});
