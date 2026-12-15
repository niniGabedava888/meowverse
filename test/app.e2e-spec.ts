import request from 'supertest';

const api = request('http://127.0.0.1:3100');

describe('App (e2e)', () => {
  it('GET /health is public and checks the database', async () => {
    await api.get('/health').expect(200).expect({ status: 'ok' });
  });

  it('rejects unauthenticated access to protected routes', async () => {
    await api.get('/users/me').expect(401);
  });

  it('rejects unauthenticated upload presign requests', async () => {
    await api.post('/uploads/presign').expect(401);
  });

  it('validates the register payload', async () => {
    await api.post('/auth/register').send({ email: 'not-an-email' }).expect(400);
  });
});
