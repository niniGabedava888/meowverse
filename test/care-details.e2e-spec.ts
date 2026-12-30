import { api, becomeSitter, createCat, createRequest, registerUser } from './helpers';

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
    expect(Object.keys(res.body).sort()).toEqual(['address', 'cat', 'notes']);
    await careDetails(owner, chosen.id).expect(200);

    await careDetails(other.sitter, other.id).expect(404); // turned down
    await careDetails(other.sitter, chosen.id).expect(404); // someone else's
    await careDetails(stranger, chosen.id).expect(404);
  });
});
