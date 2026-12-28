import request from 'supertest';

export const api = request('http://127.0.0.1:3100');

let counter = 0;

/** Registers a throwaway user (unique email per run, since the DB persists between runs). */
export async function registerUser(label = 'user') {
  const email = `e2e-${label}-${Date.now()}-${counter++}@test.local`;
  const res = await api
    .post('/auth/register')
    .send({ email, name: 'Test', surname: 'User', password: 'password123' })
    .expect(201);

  const { accessToken, refreshToken, user } = res.body as {
    accessToken: string;
    refreshToken: string;
    user: { id: number };
  };
  return { email, id: user.id, refreshToken, auth: { Authorization: `Bearer ${accessToken}` } };
}

/** `YYYY-MM-DD` for today plus `offset` days (UTC, like the API). */
export const day = (offset: number) =>
  new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

export async function createCat(auth: Record<string, string>, name = 'Miso') {
  const res = await api.post('/cats').set(auth).send({ name }).expect(201);
  return res.body.id as number;
}
