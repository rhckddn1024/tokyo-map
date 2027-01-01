import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { test } from 'node:test';
import { alike, findPlace, postId, readList, readMaps, readShare, unzip } from '../app/links.js';

test('구글 지도 주소에서 이름과 위치를 읽는다', () => {
  assert.deepEqual(readMaps('https://www.google.com/maps/place/%EC%9D%B4%EC%B9%98%EB%9E%80+%EC%8B%9C%EB%B6%80%EC%95%BC%EC%A0%90/@35.661,139.701,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x1!8m2!3d35.6612!4d139.7009'), { name: '이치란 시부야점', at: [35.6612, 139.7009], sure: true });
  assert.deepEqual(readMaps('https://maps.google.com/?q=35.69,139.70'), { name: '', at: [35.69, 139.7], sure: true });
  assert.equal(readMaps('https://www.google.com/maps/search/?api=1&query=%E4%B8%80%E8%98%AD').name, '一蘭');
  assert.equal(readMaps(`https://consent.google.com/m?continue=${encodeURIComponent('https://www.google.com/maps/place/Ichiran/@35.6,139.7,17z')}`).name, 'Ichiran');
  assert.equal(readMaps('https://evil.com/maps/place/x/@35,139,1z'), null);
});

test('유튜브와 인스타그램 주소는 모양이 달라도 같은 게시물로 본다', () => {
  for (const url of ['https://youtu.be/aa1ZIT7GTFI?si=x', 'https://www.youtube.com/watch?v=aa1ZIT7GTFI&t=3', 'https://m.youtube.com/shorts/aa1ZIT7GTFI']) assert.equal(postId(url).id, 'aa1ZIT7GTFI');
  for (const url of ['https://www.instagram.com/p/DheYWFUj4sD/', 'https://www.instagram.com/reel/DheYWFUj4sD/?igsh=1', 'https://instagram.com/eateat.mag/p/DheYWFUj4sD/']) assert.equal(postId(url).id, 'DheYWFUj4sD');
  assert.equal(postId('https://youtube.com.evil.com/watch?v=1'), null);
  assert.deepEqual(readShare('이치란 시부야점\nhttps://maps.app.goo.gl/abc'), { link: 'https://maps.app.goo.gl/abc', title: '이치란 시부야점' });
});

test('이름과 위치로 앱에 있는 곳을 찾는다', () => {
  const places = [{ k: '우동 신', j: 'うどん 慎', g: [35.6857, 139.6967] }, { k: '이치란 시부야점', j: '一蘭 渋谷店', g: [35.6612, 139.7009] }];
  assert.equal(findPlace(places, { name: 'うどん慎', at: [35.6858, 139.6968], sure: true }).k, '우동 신');
  assert.equal(findPlace(places, { name: '우동신', at: null }).k, '우동 신');
  assert.equal(findPlace(places, { name: '스타벅스', at: [35.6857, 139.6967], sure: true }), null);
  assert.equal(findPlace(places, { name: '우동 신', at: [35.70, 139.75], sure: true }), null);
  assert.ok(alike('이치란', '이치란 시부야점') > 0.6);
});

test('테이크아웃 파일을 읽고, 압축을 푼다', async () => {
  const csv = 'Title,Note,URL,Comment\r\n"우동 신, 본점",,https://www.google.com/maps/place/x/data=!4m2!3m1!1s0x1,\r\n,,,\r\n';
  assert.deepEqual(readList('도쿄.csv', csv).map(item => item.name), ['우동 신, 본점']);
  const json = JSON.stringify({ features: [{ geometry: { coordinates: [139.7, 35.69] }, properties: { location: { name: '도초지' } } }] });
  assert.deepEqual(readList('Saved Places.json', json)[0], { name: '도초지', at: [35.69, 139.7], sure: true });
  assert.deepEqual(readList('a.kml', '<Placemark><name>A &amp; B</name><Point><coordinates>139.7,35.69,0</coordinates></Point></Placemark>')[0].at, [35.69, 139.7]);

  const [name, body] = [Buffer.from('Takeout/저장됨/도쿄.csv'), deflateRawSync(Buffer.from(csv))];
  const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50); local.writeUInt16LE(8, 8); local.writeUInt16LE(name.length, 26);
  const entry = Buffer.alloc(46); entry.writeUInt32LE(0x02014b50); entry.writeUInt16LE(8, 10); entry.writeUInt32LE(body.length, 20); entry.writeUInt16LE(name.length, 28);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50); end.writeUInt16LE(1, 10); end.writeUInt32LE(30 + name.length + body.length, 16);
  const zip = Buffer.concat([local, name, body, entry, name, end]);
  const [file] = await unzip(zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.length));
  assert.equal(file.name, 'Takeout/저장됨/도쿄.csv');
  assert.equal(file.text, csv);
});
