import { api, registerUser } from './helpers';

const valid = {
  bio: 'I have looked after cats for many years.',
  city: 'Tbilisi',
  experienceInYears: 4,
  hourlyRate: 12.5,
};

describe('Sitter profile (e2e)', () => {
  it('has none at first, then creates, reads and updates one with plain numbers', async () => {
    const user = await registerUser('sp-flow');

    await api.get('/sitter-profile/me').set(user.auth).expect(404);

    const created = await api.post('/sitter-profile').set(user.auth).send(valid).expect(201);
    expect(created.body).toMatchObject({ city: 'Tbilisi', experienceInYears: 4, hourlyRate: 12.5 });
    expect(typeof created.body.hourlyRate).toBe('number');

    const me = await api.get('/sitter-profile/me').set(user.auth).expect(200);
    expect(me.body.hourlyRate).toBe(12.5);

    const updated = await api
      .patch('/sitter-profile/me')
      .set(user.auth)
      .send({ bio: '  A better and longer bio. ', experienceInYears: 5 })
      .expect(200);
    expect(updated.body).toMatchObject({
      bio: 'A better and longer bio.',
      experienceInYears: 5,
      hourlyRate: 12.5,
    });
  });

  it('lets you clear the optional rate with null', async () => {
    const user = await registerUser('sp-clear');
    await api.post('/sitter-profile').set(user.auth).send(valid).expect(201);

    const cleared = await api
      .patch('/sitter-profile/me')
      .set(user.auth)
      .send({ hourlyRate: null })
      .expect(200);
    expect(cleared.body.hourlyRate).toBeNull();
  });

  it('allows only one profile per user', async () => {
    const user = await registerUser('sp-dup');
    await api.post('/sitter-profile').set(user.auth).send(valid).expect(201);
    await api.post('/sitter-profile').set(user.auth).send(valid).expect(409);
  });

  it('validates the input', async () => {
    const user = await registerUser('sp-validation');
    const post = (overrides: Record<string, unknown>) =>
      api
        .post('/sitter-profile')
        .set(user.auth)
        .send({ ...valid, ...overrides });

    await post({ bio: 'short' }).expect(400);
    await post({ bio: 123 }).expect(400);
    await post({ city: '   ' }).expect(400);
    await post({ experienceInYears: -1 }).expect(400);
    await post({ experienceInYears: 81 }).expect(400);
    await post({ experienceInYears: 2.5 }).expect(400);
    await post({ hourlyRate: -3 }).expect(400);
    await api.get('/sitter-profile/me').expect(401);
  });
});
