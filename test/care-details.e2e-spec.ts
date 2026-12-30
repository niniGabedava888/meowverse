import { api, becomeSitter, createCat, createRequest, day, registerUser } from './helpers';

type User = Awaited<ReturnType<typeof registerUser>>;

const careDetails = (user: User, id: number) =>
  api.get(`/applications/${id}/care-details`).set(user.auth);

describe('Care details (e2e)', () => {
  it('opens to the owner and the accepted sitter only, and only after acceptance', async () => {
    const owner = await registerUser('care-owner');
    const requestId = await createRequest(owner.auth, await createCat(owner.auth));
    const apply = async () => {
      const sitter = await registerUser('care-sitter');
      await becomeSitter(sitter.auth);
      const res = await api
        .post(`/sitting-requests/${requestId}/applications`)
        .set(sitter.auth)
        .send({})
        .expect(201);
      return { sitter, id: res.body.id as number, offerId: res.body.currentOffer.id as number };
    };
    // A new request without an address is refused: the sitter would have nowhere to go.
    await api
      .post('/sitting-requests')
      .set(owner.auth)
      .send({
        catId: await createCat(owner.auth, 'Luna'),
        startDate: day(5),
        endDate: day(6),
        visitsPerDay: 1,
        pricePerDay: 20,
        city: 'Tbilisi',
      })
      .expect(400);

    const chosen = await apply();
    const other = await apply();
    const stranger = await registerUser('care-stranger');

    // Still negotiating: nobody gets in this way.
    await careDetails(chosen.sitter, chosen.id).expect(404);
    await careDetails(owner, chosen.id).expect(404);

    await api
      .post(`/applications/${chosen.id}/accept`)
      .set(owner.auth)
      .send({ offerId: chosen.offerId })
      .expect(200);

    const res = await careDetails(chosen.sitter, chosen.id).expect(200);
    expect(res.body).toMatchObject({ address: 'Secret Street 12, flat 4' });
    expect(Object.keys(res.body).sort()).toEqual(['address', 'cat', 'notes', 'owner', 'sitter']);
    await careDetails(owner, chosen.id).expect(200);

    // Phone numbers reach the other side once they are added, and can be removed again.
    const setPhone = (user: User, phone: string | null) =>
      api.patch('/users/me').set(user.auth).send({ phone });
    await setPhone(owner, 'call me').expect(400);
    await setPhone(owner, '+995 555 12-34-56').expect(200);
    const withPhone = await careDetails(chosen.sitter, chosen.id).expect(200);
    expect(withPhone.body.owner).toEqual({ name: 'Test', phone: '+995 555 12-34-56' });
    expect(withPhone.body.sitter).toEqual({ name: 'Test', phone: null });
    await setPhone(owner, null).expect(200);

    // Once matched the owner can still fix how to get in, but not the deal.
    const patch = (body: object) =>
      api.patch(`/sitting-requests/${requestId}`).set(owner.auth).send(body);
    await patch({ address: 'New Street 5', notes: 'Ring twice' }).expect(200);
    await patch({ pricePerDay: 40 }).expect(409);
    await patch({ notes: 'x', city: 'Batumi' }).expect(409);
    await patch({ address: null }).expect(400);
    await patch({ address: '   ' }).expect(400);
    const updated = await careDetails(chosen.sitter, chosen.id).expect(200);
    expect(updated.body).toMatchObject({ address: 'New Street 5', notes: 'Ring twice' });

    await careDetails(other.sitter, other.id).expect(404); // turned down
    await careDetails(other.sitter, chosen.id).expect(404); // someone else's
    await careDetails(stranger, chosen.id).expect(404);
  });
});
