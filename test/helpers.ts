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

type Auth = Record<string, string>;

/** Gives a user an (active) sitter profile, which is what "being a sitter" means. */
export async function becomeSitter(auth: Auth, city = 'Tbilisi') {
  await api
    .post('/sitter-profile')
    .set(auth)
    .send({ bio: 'I have looked after cats for many years.', city, experienceInYears: 3 })
    .expect(201);
}

/** An open request for `catId`: days 5..8 from now, 2 visits a day, 25 GEL a day unless overridden. */
export async function createRequest(
  auth: Auth,
  catId: number,
  overrides: Record<string, unknown> = {}
) {
  const res = await api
    .post('/sitting-requests')
    .set(auth)
    .send({
      catId,
      startDate: day(5),
      endDate: day(8),
      visitsPerDay: 2,
      pricePerDay: 25,
      city: 'Tbilisi',
      address: 'Secret Street 12, flat 4',
      notes: 'Door code is 4821',
      ...overrides,
    })
    .expect(201);
  return res.body.id as number;
}
