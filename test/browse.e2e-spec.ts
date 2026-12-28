import { api, registerUser } from './helpers';

const day = (offset: number) =>
  new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

// The test database keeps its data between runs, so every test works inside its own made-up city.
let counter = 0;
const uniqueCity = (label: string) => `${label}-${Date.now()}-${counter++}`;

async function createCat(auth: Record<string, string>, extra: Record<string, unknown> = {}) {
  const res = await api
    .post('/cats')
    .set(auth)
    .send({ name: 'Miso', ...extra })
    .expect(201);
  return res.body.id as number;
}

async function createRequest(
  auth: Record<string, string>,
  catId: number,
  overrides: Record<string, unknown> = {}
) {
  const res = await api
    .post('/sitting-requests')
    .set(auth)
    .send({
      catId,
      startDate: day(5),
      endDate: day(8),
      visitsPerDay: 2,
      pricePerDay: 25,
      city: 'Tbilisi',
      address: 'Secret Street 12, flat 4',
      notes: 'Door code is 4821',
      ...overrides,
    })
    .expect(201);
  return res.body.id as number;
}

const browse = (auth: Record<string, string>, query: Record<string, string | number>) =>
  api.get('/sitting-requests/browse').set(auth).query(query);

describe('Browsing requests as a sitter (e2e)', () => {
  it('shows other owners open requests and keeps every private detail out', async () => {
    const owner = await registerUser('br-owner');
    const sitter = await registerUser('br-sitter');
    const city = uniqueCity('Privacy');
    const catId = await createCat(owner.auth, {
      breed: 'Maine Coon',
      temperament: 'Shy',
      medication: 'Heart pill daily',
      vetName: 'Dr Secret',
      vetPhone: '+995 555 00 00 00',
    });
    const requestId = await createRequest(owner.auth, catId, {
      city,
      latitude: 41.123456,
      longitude: 44.654321,
      timeWindows: ['MORNING'],
    });

    const res = await browse(sitter.auth, { city }).expect(200);
    expect(res.body.total).toBe(1);
    const item = res.body.items[0];

    expect(item).toMatchObject({
      id: requestId,
      city,
      startDate: day(5),
      endDate: day(8),
      visitsPerDay: 2,
      pricePerDay: 25,
      timeWindows: ['MORNING'], // public: sitters need to know when visits are wanted
      cat: { name: 'Miso', breed: 'Maine Coon', photoUrl: null },
      owner: { name: 'Test', photoUrl: null },
    });

    // Nothing private, anywhere in the response.
    const everything = JSON.stringify(res.body);
    for (const secret of [
      'Secret Street',
      '41.123456', // coordinates are as private as the address
      '44.654321',
      'Door code',
      'Heart pill',
      'Dr Secret',
      '+995 555 00 00 00',
      owner.email,
      'surname',
      'photoKey',
      'ownerId',
    ]) {
      expect(everything).not.toContain(secret);
    }
    expect(item).not.toHaveProperty('address');
    expect(item).not.toHaveProperty('latitude');
    expect(item).not.toHaveProperty('longitude');
    expect(item).not.toHaveProperty('notes');
    expect(item.owner).not.toHaveProperty('id');
  });

  it('never shows you your own requests', async () => {
    const owner = await registerUser('br-own');
    const city = uniqueCity('Own');
    const requestId = await createRequest(owner.auth, await createCat(owner.auth), { city });

    const res = await browse(owner.auth, { city }).expect(200);
    expect(res.body.total).toBe(0);
    await api.get(`/sitting-requests/browse/${requestId}`).set(owner.auth).expect(404);
  });

  it('hides cancelled requests', async () => {
    const owner = await registerUser('br-cancel');
    const sitter = await registerUser('br-cancel-sitter');
    const city = uniqueCity('Cancel');
    const requestId = await createRequest(owner.auth, await createCat(owner.auth), { city });

    expect((await browse(sitter.auth, { city }).expect(200)).body.total).toBe(1);
    await api.post(`/sitting-requests/${requestId}/cancel`).set(owner.auth).expect(200);

    expect((await browse(sitter.auth, { city }).expect(200)).body.total).toBe(0);
    await api.get(`/sitting-requests/browse/${requestId}`).set(sitter.auth).expect(404);
  });

  it('filters by city (any case, part of the name), dates and price', async () => {
    const owner = await registerUser('br-filter');
    const sitter = await registerUser('br-filter-sitter');
    const base = uniqueCity('Filter');
    const catA = await createCat(owner.auth, { name: 'A' });
    const catB = await createCat(owner.auth, { name: 'B' });
    const catC = await createCat(owner.auth, { name: 'C' });
    await createRequest(owner.auth, catA, {
      city: `${base}-north`,
      startDate: day(3),
      endDate: day(5),
      pricePerDay: 20,
    });
    await createRequest(owner.auth, catB, {
      city: `${base}-south`,
      startDate: day(10),
      endDate: day(14),
      pricePerDay: 40,
    });
    await createRequest(owner.auth, catC, {
      city: `${base}-south`,
      startDate: day(20),
      endDate: day(22),
      pricePerDay: 60,
    });

    const names = async (q: Record<string, string | number>) =>
      (await browse(sitter.auth, { city: base.toUpperCase(), ...q }).expect(200)).body.items.map(
        (i: { cat: { name: string } }) => i.cat.name
      );

    expect(await names({})).toEqual(['A', 'B', 'C']); // soonest first, partial + upper-case city
    expect(await names({ city: `${base}-SOUTH` })).toEqual(['B', 'C']);
    expect(await names({ minPrice: 40 })).toEqual(['B', 'C']);
    expect(await names({ minPrice: 61 })).toEqual([]);

    // Date window: a request matches when it needs a sitter on ANY day of the window.
    expect(await names({ from: day(14), to: day(19) })).toEqual(['B']); // touches B's last day
    expect(await names({ from: day(15), to: day(19) })).toEqual([]); // gap between B and C
    expect(await names({ from: day(22) })).toEqual(['C']); // from only
    expect(await names({ to: day(3) })).toEqual(['A']); // to only
    expect(await names({ from: day(4), to: day(11) })).toEqual(['A', 'B']);
  });

  it('paginates with a total, and keeps a stable order', async () => {
    const owner = await registerUser('br-page');
    const sitter = await registerUser('br-page-sitter');
    const city = uniqueCity('Page');
    for (let i = 0; i < 3; i++) {
      await createRequest(owner.auth, await createCat(owner.auth, { name: `Cat${i}` }), {
        city,
        startDate: day(5 + i),
        endDate: day(5 + i),
      });
    }

    const page1 = (await browse(sitter.auth, { city, limit: 2, page: 1 }).expect(200)).body;
    const page2 = (await browse(sitter.auth, { city, limit: 2, page: 2 }).expect(200)).body;
    const page3 = (await browse(sitter.auth, { city, limit: 2, page: 3 }).expect(200)).body;

    expect(page1).toMatchObject({ total: 3, page: 1, limit: 2, totalPages: 2 });
    expect(page1.items.map((i: any) => i.cat.name)).toEqual(['Cat0', 'Cat1']);
    expect(page2.items.map((i: any) => i.cat.name)).toEqual(['Cat2']);
    expect(page3.items).toEqual([]);
  });

  it('returns a detail view with feeding notes and temperament, but still no private data', async () => {
    const owner = await registerUser('br-detail');
    const sitter = await registerUser('br-detail-sitter');
    const catId = await createCat(owner.auth, {
      temperament: 'Loves cuddles',
      description: 'Grey with white socks',
      feedingInstructions: 'Half a pouch at 8:00',
      medication: 'Heart pill daily',
      vetPhone: '+995 555 00 00 00',
    });
    const id = await createRequest(owner.auth, catId, { city: uniqueCity('Detail') });

    const res = await api.get(`/sitting-requests/browse/${id}`).set(sitter.auth).expect(200);
    expect(res.body.cat).toMatchObject({
      name: 'Miso',
      temperament: 'Loves cuddles',
      description: 'Grey with white socks',
      feedingInstructions: 'Half a pouch at 8:00',
    });
    const everything = JSON.stringify(res.body);
    for (const secret of ['Secret Street', 'Door code', 'Heart pill', '+995 555', owner.email]) {
      expect(everything).not.toContain(secret);
    }

    await api.get('/sitting-requests/browse/999999999').set(sitter.auth).expect(404);
    await api.get('/sitting-requests/browse/abc').set(sitter.auth).expect(400);
  });

  it('rejects bad filters and needs a login', async () => {
    const sitter = await registerUser('br-bad');
    await browse(sitter.auth, { page: 0 }).expect(400);
    await browse(sitter.auth, { limit: 51 }).expect(400);
    await browse(sitter.auth, { from: 'tomorrow' }).expect(400);
    await browse(sitter.auth, { from: '2099-02-31' }).expect(400);
    await browse(sitter.auth, { from: day(10), to: day(5) }).expect(400);
    await browse(sitter.auth, { minPrice: -1 }).expect(400);
    await api.get('/sitting-requests/browse').expect(401);
  });
});
