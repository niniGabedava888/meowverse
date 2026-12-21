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
