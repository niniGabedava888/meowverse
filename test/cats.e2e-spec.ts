import { api, registerUser } from './helpers';

const careDetails = {
  feedingInstructions: 'Half a can of wet food at 8am and 6pm.',
  medication: 'Thyroid pill every morning, hidden in a treat.',
  vetName: 'Dr. Beridze',
  vetPhone: '+995 555 12 34 56',
  temperament: 'Shy at first, loves chin scratches.',
};

describe('Cats (e2e)', () => {
  it('creates a cat with care details and reads it back', async () => {
    const owner = await registerUser('owner');

    const created = await api
      .post('/cats')
      .set(owner.auth)
      .send({ name: ' Luna ', breed: 'Persian', sex: 'FEMALE', ...careDetails })
      .expect(201);
    expect(created.body).toMatchObject({ name: 'Luna', ...careDetails, photoUrl: null });
    expect(created.body).not.toHaveProperty('photoKey');

    const fetched = await api.get(`/cats/${created.body.id}`).set(owner.auth).expect(200);
    expect(fetched.body).toMatchObject({ id: created.body.id, name: 'Luna', ...careDetails });

    const list = await api.get('/cats/my-cats').set(owner.auth).expect(200);
    expect(list.body).toHaveLength(1);
  });

  it('validates input', async () => {
    const owner = await registerUser('validate');

    await api.post('/cats').set(owner.auth).send({}).expect(400);
    await api.post('/cats').set(owner.auth).send({ name: 123 }).expect(400);
    await api.post('/cats').set(owner.auth).send({ name: 'Luna', vetPhone: 'call me' }).expect(400);
  });

  it("keeps one owner's cats invisible and immutable to everyone else", async () => {
    const owner = await registerUser('owner2');
    const stranger = await registerUser('stranger');
    const { body: cat } = await api
      .post('/cats')
      .set(owner.auth)
      .send({ name: 'Mochi' })
      .expect(201);

    await api.get(`/cats/${cat.id}`).set(stranger.auth).expect(404);
    await api.patch(`/cats/${cat.id}`).set(stranger.auth).send({ name: 'Hacked' }).expect(404);
    await api.delete(`/cats/${cat.id}`).set(stranger.auth).expect(404);
    expect((await api.get('/cats/my-cats').set(stranger.auth).expect(200)).body).toEqual([]);
  });

  it('updates care details and deletes a cat', async () => {
    const owner = await registerUser('owner3');
    const { body: cat } = await api
      .post('/cats')
      .set(owner.auth)
      .send({ name: 'Tiger' })
      .expect(201);

    const updated = await api
      .patch(`/cats/${cat.id}`)
      .set(owner.auth)
      .send({ medication: 'None', temperament: 'Friendly' })
      .expect(200);
    expect(updated.body).toMatchObject({
      name: 'Tiger',
      medication: 'None',
      temperament: 'Friendly',
    });

    await api.delete(`/cats/${cat.id}`).set(owner.auth).expect(200);
    await api.get(`/cats/${cat.id}`).set(owner.auth).expect(404);
  });

  it('attaches photos only through keys issued to the owner', async () => {
    const owner = await registerUser('photo-owner');
    const other = await registerUser('photo-other');

    const presign = (user: typeof owner, purpose = 'CAT_PHOTO') =>
      api.post('/uploads/presign').set(user.auth).send({ purpose, contentType: 'image/jpeg' });

    const { body: issued } = await presign(owner).expect(201);
    expect(issued.uploadUrl).toContain(issued.key);
    expect(issued.key).toMatch(new RegExp(`^cat-photos/${owner.id}/.+\\.jpg$`));

    // Wrong content type is refused at presign time.
    await api
      .post('/uploads/presign')
      .set(owner.auth)
      .send({ purpose: 'CAT_PHOTO', contentType: 'application/pdf' })
      .expect(400);

    // Someone else's key, a made-up key, and an avatar key are all rejected.
    await api.post('/cats').set(other.auth).send({ name: 'X', photoKey: issued.key }).expect(400);
    await api
      .post('/cats')
      .set(owner.auth)
      .send({ name: 'X', photoKey: 'cat-photos/1/x.jpg' })
      .expect(400);
    const { body: avatar } = await presign(owner, 'AVATAR').expect(201);
    await api.post('/cats').set(owner.auth).send({ name: 'X', photoKey: avatar.key }).expect(400);

    const created = await api
      .post('/cats')
      .set(owner.auth)
      .send({ name: 'Snap', photoKey: issued.key })
      .expect(201);
    expect(created.body.photoUrl).toContain(issued.key);
    expect(created.body).not.toHaveProperty('photoKey');

    // Removing the photo clears the URL.
    const cleared = await api
      .patch(`/cats/${created.body.id}`)
      .set(owner.auth)
      .send({ photoKey: null })
      .expect(200);
    expect(cleared.body.photoUrl).toBeNull();
  });
});
