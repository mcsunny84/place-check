'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { lookup } = require('../lib/hospital/places');

function deps(place) {
  return {
    env: { GOOGLE_PLACES_API_KEY: 'k' }, now: () => 0, inflight: new Map(),
    cache: { get: () => null, set: () => {} },
    budget: { reserve: () => true, settle: () => {} },
    fetch: async (url) => {
      if (url.includes('searchText')) return { status: 200, json: async () => ({ places: [place] }) };
      return { status: 200, json: async () => ({ displayName: { text: 'Gana Dental Clinic' } }) };
    },
  };
}

test('보강(11-28): 구글 지도 전화·주소를 숫자·도로명 덩어리로 돌려준다', async () => {
  const r = await lookup({ name: '가나치과', address: '서울 강서구 마곡동', dept: '치과' }, deps({
    id: 'p1', displayName: { text: '가나치과' }, types: ['dentist'], rating: 4.5, userRatingCount: 10,
    formattedAddress: '대한민국 서울특별시 강서구 공항대로 247 3층', nationalPhoneNumber: '02-2600-1234',
  }));
  assert.equal(r.found, true);
  assert.equal(r.phone, '0226001234');
  assert.equal(r.road, '공항대로247');
});

test('보강(11-28): 예전 보관분처럼 전화·주소가 없으면 null', async () => {
  const r = await lookup({ name: '가나치과', address: '서울 강서구', dept: '치과' }, deps({ id: 'p1', displayName: { text: '가나치과' }, types: ['dentist'] }));
  assert.equal(r.phone, null);
  assert.equal(r.road, null);
});
