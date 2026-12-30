import { api, becomeSitter, createCat, createRequest, registerUser } from './helpers';

type User = Awaited<ReturnType<typeof registerUser>>;

const inbox = async (user: User) =>
  (await api.get('/notifications').set(user.auth).expect(200)).body as {
    unread: number;
    items: { id: number; type: string; applicationId: number; read: boolean }[];
  };
const types = async (user: User) => (await inbox(user)).items.map((n) => n.type);

async function scenario(label: string) {
  const owner = await registerUser(`${label}-owner`);
  const requestId = await createRequest(owner.auth, await createCat(owner.auth));
  const newApplication = async () => {
    const sitter = await registerUser(`${label}-sitter`);
    await becomeSitter(sitter.auth);
    const res = await api
      .post(`/sitting-requests/${requestId}/applications`)
      .set(sitter.auth)
      .send({})
      .expect(201);
    return { sitter, id: res.body.id as number, offerId: res.body.currentOffer.id as number };
  };
  return { owner, requestId, newApplication };
}

describe('Notifications (e2e)', () => {
  it('tells the other side about applications, counter-offers and acceptance', async () => {
    const { owner, newApplication } = await scenario('nt-flow');
    const first = await newApplication();
    const second = await newApplication();

    expect((await inbox(owner)).unread).toBe(2);
    expect((await inbox(first.sitter)).unread).toBe(0); // nobody is told about their own action

    const countered = await api
      .post(`/applications/${first.id}/offers`)
      .set(owner.auth)
      .send({ pricePerDay: 30, visitsPerDay: 2 })
      .expect(201);
    expect(await types(first.sitter)).toEqual(['COUNTER_OFFER']);

    await api
      .post(`/applications/${first.id}/accept`)
      .set(first.sitter.auth)
      .send({ offerId: countered.body.currentOffer.id })
      .expect(200);
    expect((await types(owner))[0]).toBe('APPLICATION_ACCEPTED');
    expect(await types(second.sitter)).toEqual(['APPLICATION_REJECTED']);
  });

  it('covers declining, withdrawing and cancelling a request', async () => {
    const { owner, requestId, newApplication } = await scenario('nt-end');
    const declined = await newApplication();
    const withdrawn = await newApplication();
    const cancelled = await newApplication();

    await api.post(`/applications/${declined.id}/reject`).set(owner.auth).expect(200);
    await api.post(`/applications/${withdrawn.id}/withdraw`).set(withdrawn.sitter.auth).expect(200);
    await api.post(`/sitting-requests/${requestId}/cancel`).set(owner.auth).expect(200);

    expect(await types(declined.sitter)).toEqual(['APPLICATION_REJECTED']);
    expect(await types(cancelled.sitter)).toEqual(['APPLICATION_REJECTED']);
    expect(await types(withdrawn.sitter)).toEqual([]);
    expect((await types(owner))[0]).toBe('APPLICATION_WITHDRAWN');
  });

  it('marks read only your own', async () => {
    const { owner, newApplication } = await scenario('nt-read');
    const { sitter, id } = await newApplication();
    await newApplication();
    const [newest] = (await inbox(owner)).items;

    await api.post(`/notifications/${newest.id}/read`).set(sitter.auth).expect(204);
    expect((await inbox(owner)).unread).toBe(2); // a stranger changes nothing

    await api.post(`/notifications/${newest.id}/read`).set(owner.auth).expect(204);
    expect((await inbox(owner)).unread).toBe(1);

    await api.post(`/applications/${id}/notifications/read`).set(owner.auth).expect(204);
    expect((await inbox(owner)).unread).toBe(0);
  });
});
