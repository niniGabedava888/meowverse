import { api, createCat, day, registerUser } from './helpers';

const validBody = (catId: number, overrides: Record<string, unknown> = {}) => ({
  catId,
  startDate: day(5),
  endDate: day(8),
  visitsPerDay: 2,
  pricePerDay: 25,
  city: 'Tbilisi',
  address: 'Chavchavadze Ave 1',
  ...overrides,
});

describe('Sitting requests: location, time windows, editing, concurrency (e2e)', () => {
  describe('location and time windows', () => {
    it('stores coordinates and time windows, and returns them as plain numbers and names', async () => {
      const owner = await registerUser('sr-loc');
      const catId = await createCat(owner.auth);

      const res = await api
        .post('/sitting-requests')
        .set(owner.auth)
        .send(
          validBody(catId, {
            latitude: 41.715138,
            longitude: 44.827096,
            timeWindows: ['MORNING', 'EVENING'],
          })
        )
        .expect(201);

      expect(res.body).toMatchObject({
        latitude: 41.715138,
        longitude: 44.827096,
        timeWindows: ['MORNING', 'EVENING'],
      });
    });

    it('defaults to "flexible" (no windows) and no coordinates when they are left out', async () => {
      const owner = await registerUser('sr-loc-default');
      const catId = await createCat(owner.auth);

      const res = await api
        .post('/sitting-requests')
        .set(owner.auth)
        .send(validBody(catId))
        .expect(201);
      expect(res.body).toMatchObject({ latitude: null, longitude: null, timeWindows: [] });
    });

    it('rejects half a coordinate, impossible coordinates, strings and unknown windows', async () => {
      const owner = await registerUser('sr-loc-bad');
      const catId = await createCat(owner.auth);
      const post = (overrides: Record<string, unknown>) =>
        api.post('/sitting-requests').set(owner.auth).send(validBody(catId, overrides));

      await post({ latitude: 41.7 }).expect(400); // longitude missing
      await post({ longitude: 44.8 }).expect(400); // latitude missing
      await post({ latitude: 91, longitude: 44.8 }).expect(400);
      await post({ latitude: 41.7, longitude: 181 }).expect(400);
      await post({ latitude: '41.7', longitude: '44.8' }).expect(400); // strings are not numbers
      await post({ latitude: 41.7, longitude: 44.8123456789 }).expect(400); // more than 6 decimals
      await post({ timeWindows: ['NIGHT'] }).expect(400);
      await post({ timeWindows: ['MORNING', 'MORNING'] }).expect(400); // duplicates
      await post({ timeWindows: 'MORNING' }).expect(400); // not an array
    });
  });

  describe('editing (PATCH)', () => {
    it('changes only the fields that were sent', async () => {
      const owner = await registerUser('sr-edit');
      const catId = await createCat(owner.auth);
      const { body: created } = await api
        .post('/sitting-requests')
        .set(owner.auth)
        .send(validBody(catId, { notes: 'Shy at first' }))
        .expect(201);

      const res = await api
        .patch(`/sitting-requests/${created.id}`)
        .set(owner.auth)
        .send({ pricePerDay: 30, timeWindows: ['MORNING'], latitude: 41.7, longitude: 44.8 })
        .expect(200);

      expect(res.body).toMatchObject({
        id: created.id,
        pricePerDay: 30,
        timeWindows: ['MORNING'],
        latitude: 41.7,
        longitude: 44.8,
        // untouched:
        city: 'Tbilisi',
        notes: 'Shy at first',
        startDate: day(5),
        endDate: day(8),
        visitsPerDay: 2,
        status: 'OPEN',
      });
    });

    it('checks a changed date against the dates that stayed the same', async () => {
      const owner = await registerUser('sr-edit-dates');
      const catId = await createCat(owner.auth);
      const { body: created } = await api
        .post('/sitting-requests')
        .set(owner.auth)
        .send(validBody(catId)) // day 5 .. day 8
        .expect(201);
      const patch = (body: Record<string, unknown>) =>
        api.patch(`/sitting-requests/${created.id}`).set(owner.auth).send(body);

      await patch({ endDate: day(3) }).expect(400); // ends before the unchanged start (day 5)
      await patch({ startDate: day(9) }).expect(400); // starts after the unchanged end (day 8)
      await patch({ startDate: day(-10) }).expect(400); // in the past
      await patch({ endDate: day(80) }).expect(400); // longer than 60 days
      const ok = await patch({ startDate: day(6), endDate: day(10) }).expect(200);
      expect(ok.body).toMatchObject({ startDate: day(6), endDate: day(10) });
    });

    it('does not count a request as overlapping with itself, but refuses a real collision', async () => {
      const owner = await registerUser('sr-edit-overlap');
      const catId = await createCat(owner.auth);
      const { body: first } = await api
        .post('/sitting-requests')
        .set(owner.auth)
        .send(validBody(catId, { startDate: day(5), endDate: day(8) }))
        .expect(201);
      await api
        .post('/sitting-requests')
        .set(owner.auth)
        .send(validBody(catId, { startDate: day(20), endDate: day(22) }))
        .expect(201);

      // Growing into its own old days is fine...
      await api
        .patch(`/sitting-requests/${first.id}`)
        .set(owner.auth)
        .send({ endDate: day(9) })
        .expect(200);
      // ...running into the other request is not.
      await api
        .patch(`/sitting-requests/${first.id}`)
        .set(owner.auth)
        .send({ endDate: day(21) })
        .expect(409);
    });

    it('keeps the cat fixed: catId in the body is ignored', async () => {
      const owner = await registerUser('sr-edit-cat');
      const miso = await createCat(owner.auth, 'Miso');
      const luna = await createCat(owner.auth, 'Luna');
      const { body: created } = await api
        .post('/sitting-requests')
        .set(owner.auth)
        .send(validBody(miso))
        .expect(201);

      const res = await api
        .patch(`/sitting-requests/${created.id}`)
        .set(owner.auth)
        .send({ catId: luna, city: 'Batumi' })
        .expect(200);
      expect(res.body).toMatchObject({ catId: miso, city: 'Batumi', cat: { name: 'Miso' } });
    });

    it('lets an ongoing request be edited even though its start date is already behind us', async () => {
      const owner = await registerUser('sr-edit-ongoing');
      const catId = await createCat(owner.auth);
      // Yesterday is allowed on create (timezone slack), so this request is "ongoing".
      const { body: created } = await api
        .post('/sitting-requests')
        .set(owner.auth)
        .send(validBody(catId, { startDate: day(-1), endDate: day(3) }))
        .expect(201);

      await api
        .patch(`/sitting-requests/${created.id}`)
        .set(owner.auth)
        .send({ notes: 'Updated' })
        .expect(200);
      // ...but a start date the owner types now must be in the future.
      await api
        .patch(`/sitting-requests/${created.id}`)
        .set(owner.auth)
        .send({ startDate: day(-5) })
        .expect(400);
    });

    it('refuses to empty required fields, and half a coordinate', async () => {
      const owner = await registerUser('sr-edit-null');
      const catId = await createCat(owner.auth);
      const { body: created } = await api
        .post('/sitting-requests')
        .set(owner.auth)
        .send(validBody(catId))
        .expect(201);
      const patch = (body: Record<string, unknown>) =>
        api.patch(`/sitting-requests/${created.id}`).set(owner.auth).send(body);

      await patch({ city: null }).expect(400);
      await patch({ startDate: null }).expect(400);
      await patch({ timeWindows: null }).expect(400);
      await patch({ latitude: 41.7 }).expect(400);
      const cleared = await patch({ address: null, notes: null }).expect(200); // these CAN be emptied
      expect(cleared.body.address).toBeNull();
    });

    it('only for the owner, and only while the request is open', async () => {
      const owner = await registerUser('sr-edit-auth');
      const stranger = await registerUser('sr-edit-stranger');
      const catId = await createCat(owner.auth);
      const { body: created } = await api
        .post('/sitting-requests')
        .set(owner.auth)
        .send(validBody(catId))
        .expect(201);

      await api
        .patch(`/sitting-requests/${created.id}`)
        .set(stranger.auth)
        .send({ city: 'X' })
        .expect(404);
      await api
        .patch('/sitting-requests/999999999')
        .set(owner.auth)
        .send({ city: 'X' })
        .expect(404);
      await api.patch(`/sitting-requests/${created.id}`).send({ city: 'X' }).expect(401);

      await api.post(`/sitting-requests/${created.id}/cancel`).set(owner.auth).expect(200);
      await api
        .patch(`/sitting-requests/${created.id}`)
        .set(owner.auth)
        .send({ city: 'X' })
        .expect(409);
    });
  });

  describe('concurrency', () => {
    it('lets exactly one of several simultaneous requests for the same cat and dates through', async () => {
      const owner = await registerUser('sr-race');

      // One race is only a coin flip for a broken implementation (the requests may happen to run
      // one after another), so repeat it on fresh cats. A correct implementation passes every round.
      for (let round = 0; round < 6; round++) {
        const catId = await createCat(owner.auth, `Racer-${round}`);

        const responses = await Promise.all(
          Array.from({ length: 10 }, () =>
            api.post('/sitting-requests').set(owner.auth).send(validBody(catId))
          )
        );

        const statuses = responses.map((r) => r.status).sort();
        expect(statuses).toEqual([201, ...Array(9).fill(409)]);
      }

      const mine = await api.get('/sitting-requests/mine').set(owner.auth).expect(200);
      expect(mine.body).toHaveLength(6); // one per cat, never more
    });

    it('does not let simultaneous edits push two requests into each other', async () => {
      const owner = await registerUser('sr-race-edit');
      const catId = await createCat(owner.auth);
      const make = async (start: number, end: number) =>
        (
          await api
            .post('/sitting-requests')
            .set(owner.auth)
            .send(validBody(catId, { startDate: day(start), endDate: day(end) }))
            .expect(201)
        ).body.id as number;
      const a = await make(5, 7);
      const b = await make(10, 12);

      // Each edit is fine on its own (A: 5..9, B: 8..12 both avoid the other's CURRENT dates) but
      // together they overlap on days 8 and 9. Whichever commits first wins; the other is refused.
      const [ra, rb] = await Promise.all([
        api
          .patch(`/sitting-requests/${a}`)
          .set(owner.auth)
          .send({ endDate: day(9) }),
        api
          .patch(`/sitting-requests/${b}`)
          .set(owner.auth)
          .send({ startDate: day(8) }),
      ]);
      expect([ra.status, rb.status].sort()).toEqual([200, 409]);
    });
  });
});
