import { api, becomeSitter, createCat, createRequest, day, registerUser } from './helpers';

type User = Awaited<ReturnType<typeof registerUser>>;

/** An owner with one open request, and a helper that makes ready-to-apply sitters. */
async function scenario(label: string, requestOverrides: Record<string, unknown> = {}) {
  const owner = await registerUser(`${label}-owner`);
  const catId = await createCat(owner.auth);
  const requestId = await createRequest(owner.auth, catId, requestOverrides);
  const newSitter = async (name = 'sitter') => {
    const sitter = await registerUser(`${label}-${name}`);
    await becomeSitter(sitter.auth);
    return sitter;
  };
  return { owner, catId, requestId, newSitter };
}

const apply = (sitter: User, requestId: number, body: Record<string, unknown> = {}) =>
  api.post(`/sitting-requests/${requestId}/applications`).set(sitter.auth).send(body);
const counter = (user: User, id: number, body: Record<string, unknown>) =>
  api.post(`/applications/${id}/offers`).set(user.auth).send(body);
const accept = (user: User, id: number, offerId: number) =>
  api.post(`/applications/${id}/accept`).set(user.auth).send({ offerId });
const detail = (user: User, id: number) => api.get(`/applications/${id}`).set(user.auth);

describe('Applications (e2e)', () => {
  describe('applying', () => {
    it('uses the request terms by default and shows up for both sides without private data', async () => {
      const { owner, requestId, newSitter } = await scenario('ap-default');
      const sitter = await newSitter();

      const res = await apply(sitter, requestId, { message: 'I love cats' }).expect(201);
      expect(res.body).toMatchObject({
        status: 'PENDING',
        requestId,
        viewerRole: 'SITTER',
        turn: 'OWNER', // the sitter has spoken, the owner is next
        acceptedOfferId: null,
        currentOffer: { by: 'SITTER', pricePerDay: 25, visitsPerDay: 2, message: 'I love cats' },
        request: {
          id: requestId,
          city: 'Tbilisi',
          startDate: day(5),
          endDate: day(8),
          askingPricePerDay: 25,
          askingVisitsPerDay: 2,
          cat: { name: 'Miso' },
        },
        sitter: { name: 'Test', city: 'Tbilisi', experienceInYears: 3 },
        owner: { name: 'Test' },
      });
      expect(res.body.offers).toHaveLength(1);

      const inbox = await api
        .get(`/sitting-requests/${requestId}/applications`)
        .set(owner.auth)
        .expect(200);
      expect(inbox.body).toHaveLength(1);
      expect(inbox.body[0]).toMatchObject({ id: res.body.id, viewerRole: 'OWNER', turn: 'OWNER' });

      const mine = await api.get('/applications/mine').set(sitter.auth).expect(200);
      expect(mine.body.map((a: { id: number }) => a.id)).toContain(res.body.id);

      // Address, coordinates, notes, emails and storage keys never appear.
      const everything = JSON.stringify([res.body, inbox.body, mine.body]);
      for (const secret of ['Secret Street', 'Door code', owner.email, sitter.email, 'photoKey']) {
        expect(everything).not.toContain(secret);
      }
    });

    it('lets the sitter propose different terms in the very first offer', async () => {
      const { requestId, newSitter } = await scenario('ap-terms');
      const sitter = await newSitter();

      const res = await apply(sitter, requestId, { pricePerDay: 32.5, visitsPerDay: 3 }).expect(
        201
      );
      expect(res.body.currentOffer).toMatchObject({ pricePerDay: 32.5, visitsPerDay: 3 });
      // The owner's asking terms stay visible next to it, so the gap is clear.
      expect(res.body.request).toMatchObject({ askingPricePerDay: 25, askingVisitsPerDay: 2 });
    });

    it('needs a sitter profile, refuses your own request, and allows one application per sitter ever', async () => {
      const { owner, requestId, newSitter } = await scenario('ap-rules');
      const plain = await registerUser('ap-rules-plain'); // no sitter profile
      await apply(plain, requestId).expect(403);

      // The owner may also be a sitter, but not for their own request. It looks like a missing one.
      await becomeSitter(owner.auth);
      await apply(owner, requestId).expect(404);
      await apply(await newSitter(), 999_999_999).expect(404);

      const sitter = await newSitter('main');
      const first = await apply(sitter, requestId).expect(201);
      await apply(sitter, requestId).expect(409);

      // No second chance after withdrawing either: one application per sitter per request.
      await api.post(`/applications/${first.body.id}/withdraw`).set(sitter.auth).expect(200);
      await apply(sitter, requestId).expect(409);
    });

    it('is not possible on a cancelled request, and validates the offer', async () => {
      const { owner, requestId, newSitter } = await scenario('ap-closed');
      const sitter = await newSitter();

      await apply(sitter, requestId, { pricePerDay: 0 }).expect(400);
      await apply(sitter, requestId, { pricePerDay: 12.345 }).expect(400);
      await apply(sitter, requestId, { pricePerDay: 10001 }).expect(400);
      await apply(sitter, requestId, { visitsPerDay: 5 }).expect(400);
      await apply(sitter, requestId, { message: 123 }).expect(400);

      await api.post(`/sitting-requests/${requestId}/cancel`).set(owner.auth).expect(200);
      await apply(sitter, requestId).expect(409);
    });

    it('is invisible to everyone who is not one of the two parties', async () => {
      const { owner, requestId, newSitter } = await scenario('ap-privacy');
      const sitter = await newSitter();
      const other = await newSitter('other');
      const { body } = await apply(sitter, requestId).expect(201);

      await detail(other, body.id).expect(404);
      await detail(await registerUser('ap-privacy-nobody'), body.id).expect(404);
      await api.get(`/sitting-requests/${requestId}/applications`).set(other.auth).expect(404);
      // Even the sitter cannot read the owner's inbox: that is the owner's view of the request.
      await api.get(`/sitting-requests/${requestId}/applications`).set(sitter.auth).expect(404);
      await detail(owner, body.id).expect(200);
      await api.get('/applications/mine').set(other.auth).expect(200).expect([]);
      await api.get('/applications/mine').expect(401);
    });
  });

  describe('negotiating', () => {
    it("alternates offers, keeps the history, and lets the sitter accept the owner's counter", async () => {
      const { owner, requestId, newSitter } = await scenario('ng-flow');
      const sitter = await newSitter();
      const { body: created } = await apply(sitter, requestId, { pricePerDay: 40 }).expect(201);
      const id = created.id;
      const offer1 = created.currentOffer.id;

      // Not your turn: the sitter just spoke.
      await counter(sitter, id, { pricePerDay: 35, visitsPerDay: 2 }).expect(409);
      await accept(sitter, id, offer1).expect(409); // and you cannot accept your own offer

      const countered = await counter(owner, id, {
        pricePerDay: 30,
        visitsPerDay: 3,
        message: 'Can we meet in the middle?',
      }).expect(201);
      expect(countered.body).toMatchObject({
        status: 'PENDING',
        turn: 'SITTER',
        currentOffer: { by: 'OWNER', pricePerDay: 30, visitsPerDay: 3 },
      });
      const offer2 = countered.body.currentOffer.id;

      // The owner just spoke, so another counter from them is out of turn...
      await counter(owner, id, { pricePerDay: 28, visitsPerDay: 3 }).expect(409);
      // ...and the sitter cannot accept an offer that is no longer the latest.
      await accept(sitter, id, offer1).expect(409);

      const accepted = await accept(sitter, id, offer2).expect(200);
      expect(accepted.body).toMatchObject({
        status: 'ACCEPTED',
        turn: null,
        acceptedOfferId: offer2,
        request: { status: 'MATCHED' },
      });
      expect(accepted.body.offers.map((o: { by: string }) => o.by)).toEqual(['SITTER', 'OWNER']);
      expect(accepted.body.offers.map((o: { pricePerDay: number }) => o.pricePerDay)).toEqual([
        40, 30,
      ]);

      const request = await api.get(`/sitting-requests/${requestId}`).set(owner.auth).expect(200);
      expect(request.body.status).toBe('MATCHED');
    });

    it("lets the owner accept the sitter's offer directly, and rejects every other applicant", async () => {
      const { owner, requestId, newSitter } = await scenario('ng-accept');
      const [winner, loser] = [await newSitter('winner'), await newSitter('loser')];
      const { body: a } = await apply(winner, requestId).expect(201);
      const { body: b } = await apply(loser, requestId).expect(201);

      await accept(owner, a.id, a.currentOffer.id).expect(200);

      expect((await detail(loser, b.id).expect(200)).body.status).toBe('REJECTED');
      const inbox = await api.get(`/sitting-requests/${requestId}/applications`).set(owner.auth);
      expect(inbox.body.map((x: { status: string }) => x.status).sort()).toEqual([
        'ACCEPTED',
        'REJECTED',
      ]);

      // The negotiation is over: nothing more can happen to either application.
      await counter(owner, a.id, { pricePerDay: 20, visitsPerDay: 2 }).expect(409);
      await accept(owner, a.id, a.currentOffer.id).expect(409);
      await api.post(`/applications/${a.id}/reject`).set(owner.auth).expect(409);
      await api.post(`/applications/${a.id}/withdraw`).set(winner.auth).expect(409);
      await counter(owner, b.id, { pricePerDay: 20, visitsPerDay: 2 }).expect(409);
      // And a latecomer cannot apply to a matched request.
      await apply(await newSitter('late'), requestId).expect(409);
    });

    it('lets the owner reject and the sitter withdraw, and nobody else do either', async () => {
      const { owner, requestId, newSitter } = await scenario('ng-end');
      const [s1, s2, stranger] = [
        await newSitter('s1'),
        await newSitter('s2'),
        await newSitter('x'),
      ];
      const { body: a } = await apply(s1, requestId).expect(201);
      const { body: b } = await apply(s2, requestId).expect(201);

      await api.post(`/applications/${a.id}/reject`).set(s1.auth).expect(403); // a sitter cannot reject
      await api.post(`/applications/${a.id}/withdraw`).set(owner.auth).expect(403); // nor an owner withdraw
      await api.post(`/applications/${a.id}/reject`).set(stranger.auth).expect(404);
      await api.post(`/applications/${a.id}/withdraw`).set(stranger.auth).expect(404);

      expect(
        (await api.post(`/applications/${a.id}/reject`).set(owner.auth).expect(200)).body.status
      ).toBe('REJECTED');
      expect(
        (await api.post(`/applications/${b.id}/withdraw`).set(s2.auth).expect(200)).body.status
      ).toBe('WITHDRAWN');

      // Ended applications stay ended, and the request is still open for others.
      await counter(s1, a.id, { pricePerDay: 20, visitsPerDay: 2 }).expect(409);
      await api.post(`/applications/${a.id}/reject`).set(owner.auth).expect(409);
      const request = await api.get(`/sitting-requests/${requestId}`).set(owner.auth);
      expect(request.body.status).toBe('OPEN');
    });

    it('validates counter-offers and the accept body', async () => {
      const { owner, requestId, newSitter } = await scenario('ng-validate');
      const sitter = await newSitter();
      const { body } = await apply(sitter, requestId).expect(201);

      await counter(owner, body.id, { visitsPerDay: 2 }).expect(400); // price missing
      await counter(owner, body.id, { pricePerDay: 20 }).expect(400); // visits missing
      await counter(owner, body.id, { pricePerDay: 0, visitsPerDay: 2 }).expect(400);
      await counter(owner, body.id, { pricePerDay: 20, visitsPerDay: 9 }).expect(400);
      await api.post(`/applications/${body.id}/accept`).set(owner.auth).send({}).expect(400);
      await api
        .post(`/applications/${body.id}/accept`)
        .set(owner.auth)
        .send({ offerId: 'x' })
        .expect(400);
      await accept(owner, body.id, 999_999_999).expect(409); // not the latest offer
      await counter(owner, 999_999_999, { pricePerDay: 20, visitsPerDay: 2 }).expect(404);
    });
  });

  describe('effects on the request', () => {
    it('cancelling a request rejects its pending applications', async () => {
      const { owner, requestId, newSitter } = await scenario('fx-cancel');
      const sitter = await newSitter();
      const { body } = await apply(sitter, requestId).expect(201);

      await api.post(`/sitting-requests/${requestId}/cancel`).set(owner.auth).expect(200);

      const after = await detail(sitter, body.id).expect(200);
      expect(after.body).toMatchObject({ status: 'REJECTED', request: { status: 'CANCELLED' } });
    });

    it('tells the owner how many applicants are waiting', async () => {
      const { owner, requestId, newSitter } = await scenario('fx-count');
      const pending = async () =>
        (await api.get(`/sitting-requests/${requestId}`).set(owner.auth).expect(200)).body
          .pendingApplications;

      expect(await pending()).toBe(0);
      const { body: a } = await apply(await newSitter('a'), requestId).expect(201);
      await apply(await newSitter('b'), requestId).expect(201);
      expect(await pending()).toBe(2);

      const mine = await api.get('/sitting-requests/mine').set(owner.auth).expect(200);
      expect(mine.body.find((r: { id: number }) => r.id === requestId).pendingApplications).toBe(2);

      await api.post(`/applications/${a.id}/reject`).set(owner.auth).expect(200);
      expect(await pending()).toBe(1); // only the ones still waiting count
    });

    it('freezes dates, price and visits while someone is negotiating, but not the rest', async () => {
      const { owner, requestId, newSitter } = await scenario('fx-freeze');
      const sitter = await newSitter();
      const { body } = await apply(sitter, requestId).expect(201);
      const patch = (b: Record<string, unknown>) =>
        api.patch(`/sitting-requests/${requestId}`).set(owner.auth).send(b);

      await patch({ pricePerDay: 30 }).expect(409);
      await patch({ visitsPerDay: 3 }).expect(409);
      await patch({ endDate: day(9) }).expect(409);
      await patch({ startDate: day(6) }).expect(409);

      await patch({ notes: 'New door code' }).expect(200);
      await patch({ timeWindows: ['MORNING'] }).expect(200);
      await patch({ pricePerDay: 25, endDate: day(8) }).expect(200); // same values: nothing changes

      // Once the owner turns the applicant down, nobody is relying on the terms any more.
      await api.post(`/applications/${body.id}/reject`).set(owner.auth).expect(200);
      await patch({ pricePerDay: 30, endDate: day(9) }).expect(200);
    });

    it('tells a sitter which requests they already applied to, in the list and the detail', async () => {
      const city = `Applied-${Date.now()}`;
      const { requestId, newSitter } = await scenario('fx-browse', { city });
      const sitter = await newSitter();
      const other = await newSitter('other');
      const { body } = await apply(sitter, requestId).expect(201);

      const list = await api.get('/sitting-requests/browse').set(sitter.auth).query({ city });
      expect(list.body.items[0].myApplication).toEqual({ id: body.id, status: 'PENDING' });
      const one = await api
        .get(`/sitting-requests/browse/${requestId}`)
        .set(sitter.auth)
        .expect(200);
      expect(one.body.myApplication).toEqual({ id: body.id, status: 'PENDING' });

      // Someone who has not applied sees null, and never anyone else's application.
      const others = await api.get('/sitting-requests/browse').set(other.auth).query({ city });
      expect(others.body.items[0].myApplication).toBeNull();
      expect(JSON.stringify(others.body)).not.toContain('"status":"PENDING"');
    });

    it('still lets an owner delete a cat once its cancelled request had applications', async () => {
      const { owner, catId, requestId, newSitter } = await scenario('fx-cat');
      const sitter = await newSitter();
      await apply(sitter, requestId).expect(201);
      await api.delete(`/cats/${catId}`).set(owner.auth).expect(409); // active request

      await api.post(`/sitting-requests/${requestId}/cancel`).set(owner.auth).expect(200);
      await api.delete(`/cats/${catId}`).set(owner.auth).expect(200); // applications go with it
    });
  });

  // A single race is a coin flip for a broken implementation, so each one is repeated on fresh
  // data. A correct implementation passes every round.
  describe('races', () => {
    const ROUNDS = 6;

    it('accepting two different applicants at the same moment: exactly one wins', async () => {
      for (let round = 0; round < ROUNDS; round++) {
        const { owner, requestId, newSitter } = await scenario(`rc-two-${round}`);
        const [s1, s2] = [await newSitter('a'), await newSitter('b')];
        const { body: a } = await apply(s1, requestId).expect(201);
        const { body: b } = await apply(s2, requestId).expect(201);

        const results = await Promise.all([
          accept(owner, a.id, a.currentOffer.id),
          accept(owner, b.id, b.currentOffer.id),
        ]);
        expect(results.map((r) => r.status).sort()).toEqual([200, 409]);

        const inbox = await api.get(`/sitting-requests/${requestId}/applications`).set(owner.auth);
        expect(inbox.body.map((x: { status: string }) => x.status).sort()).toEqual([
          'ACCEPTED',
          'REJECTED',
        ]);
      }
    });

    it('the same person sending several counter-offers at once: only one is recorded', async () => {
      for (let round = 0; round < ROUNDS; round++) {
        const { owner, requestId, newSitter } = await scenario(`rc-counter-${round}`);
        const { body } = await apply(await newSitter(), requestId).expect(201);

        const results = await Promise.all(
          Array.from({ length: 8 }, (_, i) =>
            counter(owner, body.id, { pricePerDay: 10 + i, visitsPerDay: 2 })
          )
        );
        expect(results.map((r) => r.status).sort()).toEqual([201, ...Array(7).fill(409)]);
        expect((await detail(owner, body.id)).body.offers).toHaveLength(2);
      }
    });

    it('accept and withdraw at the same moment: one wins and the data stays consistent', async () => {
      for (let round = 0; round < ROUNDS; round++) {
        const { owner, requestId, newSitter } = await scenario(`rc-aw-${round}`);
        const sitter = await newSitter();
        const { body } = await apply(sitter, requestId).expect(201);

        const [acc, wd] = await Promise.all([
          accept(owner, body.id, body.currentOffer.id),
          api.post(`/applications/${body.id}/withdraw`).set(sitter.auth),
        ]);
        expect([acc.status, wd.status].sort()).toEqual([200, 409]);

        const app = (await detail(owner, body.id)).body;
        // Either "accepted and matched" or "withdrawn and still open", never a mix of the two.
        expect([app.status, app.request.status]).toEqual(
          acc.status === 200 ? ['ACCEPTED', 'MATCHED'] : ['WITHDRAWN', 'OPEN']
        );
      }
    });

    it('accept and cancel at the same moment: never "matched" and "cancelled" together', async () => {
      for (let round = 0; round < ROUNDS; round++) {
        const { owner, requestId, newSitter } = await scenario(`rc-ac-${round}`);
        const { body } = await apply(await newSitter(), requestId).expect(201);

        const [acc, cancel] = await Promise.all([
          accept(owner, body.id, body.currentOffer.id),
          api.post(`/sitting-requests/${requestId}/cancel`).set(owner.auth),
        ]);
        expect([acc.status, cancel.status].sort()).toEqual([200, 409]);

        const app = (await detail(owner, body.id)).body;
        expect([app.status, app.request.status]).toEqual(
          acc.status === 200 ? ['ACCEPTED', 'MATCHED'] : ['REJECTED', 'CANCELLED']
        );
      }
    });

    it('the same sitter applying several times at once: one application', async () => {
      for (let round = 0; round < ROUNDS; round++) {
        const { requestId, newSitter } = await scenario(`rc-apply-${round}`);
        const sitter = await newSitter();

        const results = await Promise.all(
          Array.from({ length: 6 }, () => apply(sitter, requestId))
        );
        expect(results.map((r) => r.status).sort()).toEqual([201, ...Array(5).fill(409)]);
        expect((await api.get('/applications/mine').set(sitter.auth)).body).toHaveLength(1);
      }
    });

    it('an edit and an application at the same moment: an application never lands on changed terms', async () => {
      for (let round = 0; round < ROUNDS; round++) {
        const { owner, requestId, newSitter } = await scenario(`rc-edit-${round}`);
        const sitter = await newSitter();

        const [edit, app] = await Promise.all([
          api.patch(`/sitting-requests/${requestId}`).set(owner.auth).send({ pricePerDay: 40 }),
          apply(sitter, requestId),
        ]);
        expect(app.status).toBe(201); // applying is always possible on an open request
        // If the application got in first, the price is frozen and the edit is refused. If the
        // edit got in first, the application was made against the new price. Never "both ok but
        // the application is for the old price".
        const request = (await api.get(`/sitting-requests/${requestId}`).set(owner.auth)).body;
        if (edit.status === 200) {
          expect(request.pricePerDay).toBe(40);
          expect(app.body.request.askingPricePerDay).toBe(40);
          expect(app.body.currentOffer.pricePerDay).toBe(40);
        } else {
          expect(edit.status).toBe(409);
          expect(request.pricePerDay).toBe(25);
          expect(app.body.currentOffer.pricePerDay).toBe(25);
        }
      }
    });
  });
});
