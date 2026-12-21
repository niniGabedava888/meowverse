import { api, registerUser } from './helpers';

describe('Refresh tokens (e2e)', () => {
  it('register and login return the same user shape plus a refresh token', async () => {
    const { email, refreshToken } = await registerUser('shape');
    expect(refreshToken).toEqual(expect.any(String));

    const login = await api
      .post('/auth/login')
      .send({ email, password: 'password123' })
      .expect(201);
    expect(login.body.refreshToken).toEqual(expect.any(String));
    expect(login.body.refreshToken).not.toBe(refreshToken);
  });

  it('rotates: the new pair works and the old refresh token stops working', async () => {
    const { refreshToken, email } = await registerUser('rotate');

    const refreshed = await api.post('/auth/refresh').send({ refreshToken }).expect(200);
    expect(refreshed.body.refreshToken).not.toBe(refreshToken);
    expect(refreshed.body.user.email).toBe(email);

    const me = await api
      .get('/users/me')
      .set('Authorization', `Bearer ${refreshed.body.accessToken}`)
      .expect(200);
    expect(me.body.email).toBe(email);

    await api.post('/auth/refresh').send({ refreshToken }).expect(401);
  });

  it('inside the grace window a reused token is rejected without killing the new session', async () => {
    const { refreshToken } = await registerUser('race');
    const first = await api.post('/auth/refresh').send({ refreshToken }).expect(200);

    // Same token again, immediately: looks like two tabs racing, so only this request fails.
    await api.post('/auth/refresh').send({ refreshToken }).expect(401);
    await api.post('/auth/refresh').send({ refreshToken: first.body.refreshToken }).expect(200);
  });

  it('rejects unknown refresh tokens and malformed bodies', async () => {
    await api.post('/auth/refresh').send({ refreshToken: 'definitely-not-real' }).expect(401);
    await api.post('/auth/refresh').send({}).expect(400);
    await api.post('/auth/refresh').send({ refreshToken: 123 }).expect(400);
  });

  it('logout revokes the refresh token and is idempotent', async () => {
    const { refreshToken } = await registerUser('logout');

    await api.post('/auth/logout').send({ refreshToken }).expect(204);
    await api.post('/auth/refresh').send({ refreshToken }).expect(401);
    await api.post('/auth/logout').send({ refreshToken }).expect(204);
    await api.post('/auth/logout').send({ refreshToken: 'unknown' }).expect(204);
  });
});

describe('Input validation (e2e)', () => {
  it('returns 400, not 500, when strings are not strings', async () => {
    const { auth } = await registerUser('validation');

    await api
      .post('/sitter-profile')
      .set(auth)
      .send({ bio: 123, city: 'Tbilisi', experienceInYears: 2 })
      .expect(400);
    await api
      .post('/auth/register')
      .send({ email: 123, name: 'A', surname: 'B', password: 'password123' })
      .expect(400);
    await api.post('/auth/login').send({ email: 123, password: 'password123' }).expect(400);
  });

  it('treats emails case-insensitively and trims them', async () => {
    const { email } = await registerUser('case');
    await api
      .post('/auth/login')
      .send({ email: `  ${email.toUpperCase()} `, password: 'password123' })
      .expect(201);
  });
});
