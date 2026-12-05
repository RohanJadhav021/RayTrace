import assert from 'node:assert/strict';
import test from 'node:test';
import { createService } from './index.mjs';

test('local service validates requests and returns only generated text', async (t) => {
  const server = createService({
    apiKey: 'test-only',
    model: 'test-model',
    fetchGemini: async (url, request) => {
      assert.match(url, /^https:\/\/generativelanguage.googleapis.com\//);
      assert.equal(request.headers['x-goog-api-key'], 'test-only');
      const payload = JSON.parse(request.body);
      assert.match(payload.systemInstruction.parts[0].text, /Marathi/);
      return Response.json({ candidates: [{ content: { parts: [
        { thought: true, text: 'private reasoning' }, { text: 'Take the Aqua Line.' },
      ] } }] });
    },
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const base = 'http://127.0.0.1:' + server.address().port;
  const request = (payload, headers = {}) => fetch(base + '/assist', {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(payload),
  });
  assert.equal((await request({ image: 'bm90LWEtanBlZw==' })).status, 400);
  assert.equal((await request({ question: 'Hi' }, { Origin: 'https://example.com' })).status, 415);
  const result = await request({ question: 'Which line?', locale: 'mr-IN' });
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), { text: 'Take the Aqua Line.' });

  const health = await fetch(base + '/health');
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { ready: true });

  const home = await fetch(base + '/');
  assert.equal(home.status, 200);
  assert.match(home.headers.get('content-type') ?? '', /^text\/html/);
  assert.match(await home.text(), /RayTrace/);
});
