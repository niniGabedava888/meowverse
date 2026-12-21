import { api, registerUser } from './helpers';

/** `YYYY-MM-DD` for today plus `offset` days (UTC, like the API). */
const day = (offset: number) =>
  new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

async function createCat(auth: Record<string, string>, name = 'Miso') {
  const res = await api.post('/cats').set(auth).send({ name }).expect(201);
  return res.body.id as number;
}

const validBody = (catId: number, overrides: Record<string, unknown> = {}) => ({
  catId,
  startDate: day(5),
  endDate: day(8),
  visitsPerDay: 2,
  pricePerDay: 25,
  city: 'Tbilisi',
  address: 'Chavchavadze Ave 1',
  notes: 'Shy at first',
  ...overrides,
});

describe('Sitting requests (e2e)', () => {
  it('creates a request for your own cat and returns plain dates, a number price and the cat', async () => {
    const owner = await registerUser('sr-create');
    const catId = await createCat(owner.auth);

    const res = await api
      .post('/sitting-requests')
      .set(owner.auth)
      .send(validBody(catId))
      .expect(201);

    expect(res.body).toMatchObject({
      ownerId: owner.id,
      catId,
      startDate: day(5),
      endDate: day(8),
      visitsPerDay: 2,
      pricePerDay: 25,
      city: 'Tbilisi',
      status: 'OPEN',
      cat: { id: catId, name: 'Miso', photoUrl: null },
    });
    expect(res.body.cat).not.toHaveProperty('photoKey');
  });

  it("refuses someone else's cat and a cat that does not exist the same way", async () => {
    const owner = await registerUser('sr-owner');
    const stranger = await registerUser('sr-stranger');
    const catId = await createCat(owner.auth);

    await api.post('/sitting-requests').set(stranger.auth).send(validBody(catId)).expect(404);
    await api.post('/sitting-requests').set(owner.auth).send(validBody(999_999_999)).expect(404);
  });

  it('rejects impossible dates and out-of-range numbers', async () => {
    const owner = await registerUser('sr-validation');
    const catId = await createCat(owner.auth);
    const post = (overrides: Record<string, unknown>) =>
      api.post('/sitting-requests').set(owner.auth).send(validBody(catId, overrides));

    await post({ startDate: day(-10), endDate: day(-8) }).expect(400); // in the past
    await post({ startDate: day(8), endDate: day(5) }).expect(400); // ends before it starts
    await post({ startDate: day(5), endDate: day(70) }).expect(400); // longer than 60 days
    await post({ startDate: '2099-02-31', endDate: '2099-03-02' }).expect(400); // not a real day
    await post({ startDate: 'tomorrow' }).expect(400);
    await post({ visitsPerDay: 0 }).expect(400);
    await post({ visitsPerDay: 5 }).expect(400);
    await post({ pricePerDay: 0 }).expect(400);
    await post({ pricePerDay: 12.345 }).expect(400);
    await post({ city: '   ' }).expect(400);
    await post({ city: 123 }).expect(400);
  });

  it('refuses overlapping dates for the same cat, but allows touching-free ranges and other cats', async () => {
    const owner = await registerUser('sr-overlap');
    const miso = await createCat(owner.auth, 'Miso');
    const luna = await createCat(owner.auth, 'Luna');

    await api.post('/sitting-requests').set(owner.auth).send(validBody(miso)).expect(201); // days 5..8

    await api
      .post('/sitting-requests')
      .set(owner.auth)
      .send(validBody(miso, { startDate: day(8), endDate: day(10) }))
      .expect(409); // shares day 8
    await api
      .post('/sitting-requests')
      .set(owner.auth)
      .send(validBody(miso, { startDate: day(6), endDate: day(7) }))
      .expect(409); // inside
    await api
      .post('/sitting-requests')
      .set(owner.auth)
      .send(validBody(miso, { startDate: day(3), endDate: day(12) }))
      .expect(409); // around
    await api
      .post('/sitting-requests')
      .set(owner.auth)
      .send(validBody(miso, { startDate: day(9), endDate: day(10) }))
      .expect(201); // next day is fine
    await api.post('/sitting-requests').set(owner.auth).send(validBody(luna)).expect(201); // other cat, same days
  });

  it('lists only my requests and returns one by id', async () => {
    const alice = await registerUser('sr-alice');
    const bob = await registerUser('sr-bob');
    const aliceCat = await createCat(alice.auth);
    const bobCat = await createCat(bob.auth);

    const mine = await api
      .post('/sitting-requests')
      .set(alice.auth)
      .send(validBody(aliceCat))
      .expect(201);
    await api.post('/sitting-requests').set(bob.auth).send(validBody(bobCat)).expect(201);

    const list = await api.get('/sitting-requests/mine').set(alice.auth).expect(200);
    expect(list.body).toHaveLength(1);
    expect(list.body[0].id).toBe(mine.body.id);

    await api.get(`/sitting-requests/${mine.body.id}`).set(alice.auth).expect(200);
    await api.get(`/sitting-requests/${mine.body.id}`).set(bob.auth).expect(404);
    await api.get('/sitting-requests/abc').set(alice.auth).expect(400);
    await api.get('/sitting-requests/mine').expect(401);
  });

  it('cancels an open request once, and only for its owner', async () => {
    const owner = await registerUser('sr-cancel');
    const other = await registerUser('sr-cancel-other');
    const catId = await createCat(owner.auth);
    const { body } = await api
      .post('/sitting-requests')
      .set(owner.auth)
      .send(validBody(catId))
      .expect(201);

    await api.post(`/sitting-requests/${body.id}/cancel`).set(other.auth).expect(404);

    const cancelled = await api
      .post(`/sitting-requests/${body.id}/cancel`)
      .set(owner.auth)
      .expect(200);
    expect(cancelled.body.status).toBe('CANCELLED');
    await api.post(`/sitting-requests/${body.id}/cancel`).set(owner.auth).expect(409);

    // The dates are free again.
    await api.post('/sitting-requests').set(owner.auth).send(validBody(catId)).expect(201);
  });

  it('does not let you delete a cat with an active request, but does once it is cancelled', async () => {
    const owner = await registerUser('sr-delete');
    const catId = await createCat(owner.auth);
    const { body } = await api
      .post('/sitting-requests')
      .set(owner.auth)
      .send(validBody(catId))
      .expect(201);

    await api.delete(`/cats/${catId}`).set(owner.auth).expect(409);

    await api.post(`/sitting-requests/${body.id}/cancel`).set(owner.auth).expect(200);
    await api.delete(`/cats/${catId}`).set(owner.auth).expect(200);
    await api.get('/sitting-requests/mine').set(owner.auth).expect(200).expect([]);
  });
});
