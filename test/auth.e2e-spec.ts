import { api, registerUser } from './helpers';

describe('Auth & users (e2e)', () => {
  it('registers, logs in and returns the current user', async () => {
    const { email, auth } = await registerUser('auth');

    const login = await api
      .post('/auth/login')
      .send({ email, password: 'password123' })
      .expect(201);
    expect(login.body.accessToken).toEqual(expect.any(String));
    expect(login.body.refreshToken).toEqual(expect.any(String));
    expect(Object.keys(login.body.user).sort()).toEqual(
      ['createdAt', 'email', 'id', 'name', 'surname'].sort()
    );
    expect(login.body.user).not.toHaveProperty('passwordHash');
    expect(login.body.user).not.toHaveProperty('profilePhotoKey');

    const me = await api.get('/users/me').set(auth).expect(200);
    expect(me.body).toMatchObject({ email, name: 'Test', surname: 'User', profilePhotoUrl: null });
    expect(me.body).not.toHaveProperty('profilePhotoKey');
  });

  it('rejects duplicate emails and bad credentials', async () => {
    const { email } = await registerUser('dup');

    await api
      .post('/auth/register')
      .send({ email, name: 'A', surname: 'B', password: 'password123' })
      .expect(409);
    await api.post('/auth/login').send({ email, password: 'wrong-password' }).expect(401);
  });

  it('rejects an invalid token', async () => {
    await api.get('/users/me').set('Authorization', 'Bearer nope').expect(401);
  });

  it('updates the profile and only accepts avatar keys issued to the same user', async () => {
    const alice = await registerUser('alice');
    const bob = await registerUser('bob');

    const updated = await api
      .patch('/users/me')
      .set(alice.auth)
      .send({ name: '  Alice ' })
      .expect(200);
    expect(updated.body.name).toBe('Alice');

    const presign = await api
      .post('/uploads/presign')
      .set(alice.auth)
      .send({ purpose: 'AVATAR', contentType: 'image/png' })
      .expect(201);
    expect(presign.body.key).toMatch(new RegExp(`^avatars/${alice.id}/.+\\.png$`));

    // Bob can't claim a key that was issued to Alice.
    await api
      .patch('/users/me')
      .set(bob.auth)
      .send({ profilePhotoKey: presign.body.key })
      .expect(400);

    const withAvatar = await api
      .patch('/users/me')
      .set(alice.auth)
      .send({ profilePhotoKey: presign.body.key })
      .expect(200);
    expect(withAvatar.body.profilePhotoUrl).toContain(presign.body.key);
  });
});
