import assert from 'node:assert/strict';
import test from 'node:test';
import { createService } from './index.mjs';

test('local service validates requests, parses UI actions, and supports OpenRouter fallback', async (t) => {
  let callCount = 0;
  const server = createService({
    apiKey: 'test-only',
    model: 'test-model',
    openrouterKey: 'or-test-only',
    openrouterModel: 'openrouter/free',
    fetchGemini: async (url, request) => {
      callCount++;
      if (callCount === 1) {
        assert.match(url, /^https:\/\/generativelanguage\.googleapis\.com\//);
        assert.equal(request.headers['x-goog-api-key'], 'test-only');
        const payload = JSON.parse(request.body);
        assert.match(payload.systemInstruction.parts[0].text, /Marathi/);
        return Response.json({
          candidates: [{
            content: {
              parts: [
                { thought: true, text: 'private reasoning' },
                { text: '{"reply":"Take the Aqua Line.","action":{"type":"plan_route","from":"Vanaz","to":"Swargate"}}' },
              ],
            },
          }],
        });
      }
      if (url.includes('generativelanguage.googleapis.com')) {
        return new Response('rate limited', { status: 429 });
      }
      assert.equal(url, 'https://openrouter.ai/api/v1/chat/completions');
      assert.equal(request.headers.Authorization, 'Bearer or-test-only');
      return Response.json({
        choices: [{ message: { content: '{"reply":"Opening surroundings now.","action":{"type":"open_surroundings"}}' } }],
      });
    },
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());

  const base = 'http://127.0.0.1:' + server.address().port;
  const request = (payload, headers = {}) => fetch(base + '/assist', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(payload),
  });

  assert.equal((await request({ image: 'bm90LWEtanBlZw==' })).status, 400);
  assert.equal((await request({ question: 'Hi' }, { Origin: 'https://example.com' })).status, 415);

  const result = await request({ question: 'Which line?', locale: 'mr-IN' });
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), {
    text: 'Take the Aqua Line.',
    action: { type: 'plan_route', from: 'Vanaz', to: 'Swargate' },
  });

  const fallbackResult = await request({ question: 'Look around me', locale: 'en-IN' });
  assert.equal(fallbackResult.status, 200);
  assert.deepEqual(await fallbackResult.json(), {
    text: 'Opening surroundings now.',
    action: { type: 'open_surroundings' },
  });

  const health = await fetch(base + '/health');
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { ready: true });

  const home = await fetch(base + '/');
  assert.equal(home.status, 200);
  assert.match(home.headers.get('content-type') ?? '', /^text\/html/);
  assert.match(await home.text(), /RayTrace/);
});

test('service returns resilient non-error guidance when all providers fail', async (t) => {
  const server = createService({
    apiKey: '',
    openrouterKey: '',
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());

  const base = 'http://127.0.0.1:' + server.address().port;
  const res = await fetch(base + '/assist', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question: 'Where am I right now?' }),
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.action.type, 'enable_location');
  assert.match(body.text, /Processing/i);
});
