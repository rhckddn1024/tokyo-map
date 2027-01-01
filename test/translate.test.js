import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readAnswer, translatePhoto } from '../server/translate.js';

const answer = { kind: '라멘집 메뉴판', summary: '면 추가는 직원에게 말하면 돼요.', items: [{ ja: '替え玉', ko: '면 추가', price: '150엔', note: '' }, { ja: '', ko: '' }], unclear: '' };
const env = ai => ({ LOGIN_LIMIT: { limit: async () => ({ success: true }) }, AI: ai });
const photo = () => new Request('https://x/api/translate', { method: 'POST', body: new Uint8Array([0xff, 0xd8, 0xff, 1, 2]) });

test('앞뒤에 말이 붙거나 끊긴 답도 읽는다', () => {
  assert.equal(readAnswer(`네.\n\`\`\`json\n${JSON.stringify(answer)}\n\`\`\``).items.length, 1);
  const cut = JSON.stringify({ ...answer, items: [answer.items[0], answer.items[0]] });
  assert.equal(readAnswer(cut.slice(0, cut.lastIndexOf('替え玉') + 2)).items[0].ko, '면 추가');
  assert.equal(readAnswer('못 읽었어요'), null);
});

test('사진을 보내고 답을 정리해서 준다', async () => {
  let sent;
  const response = await translatePhoto(photo(), env({ run: async (model, input) => { sent = input; return { choices: [{ message: { content: JSON.stringify(answer) } }] }; } }), { id: 'a' });
  assert.deepEqual((await response.json()).items, [{ ja: '替え玉', ko: '면 추가', price: '150엔', note: '' }]);
  assert.match(sent.messages[1].content[1].image_url.url, /^data:image\/jpeg;base64,\/9j/);
});

test('하루 한도를 넘으면 알려 준다', async () => {
  await assert.rejects(translatePhoto(photo(), env({ run: async () => { throw new Error('4006: you have used up your daily free allocation of 10,000 neurons'); } }), { id: 'a' }), error => error.status === 429 && error.body.error === 'quota');
  await assert.rejects(translatePhoto(new Request('https://x', { method: 'POST', body: 'abc' }), env({}), { id: 'a' }), error => error.status === 400);
});
